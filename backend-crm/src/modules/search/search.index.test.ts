import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import { SERIES_MODULES } from '../document-series/documentSeries.format.js';
import { INDEX_CANDIDATE_CAP, INDEX_DRIVER_LIMIT, searchGrams, searchService } from './search.service.js';

/**
 * Global search's trigram index (code review P1, CRM-522): search narrows a text query to the records SearchGram says
 * may hold it, so every column a text query reads must be indexed by the triggers of migration 20270319090000, or a
 * record matching on it would silently go missing.
 */

const MIGRATION = readFileSync(new URL('../../../prisma/migrations/20270319090000_search_grams/migration.sql', import.meta.url), 'utf8');
const SCHEMA = readFileSync(new URL('../../../prisma/schema.prisma', import.meta.url), 'utf8');

/** The columns each `<Table>_searchGrams` trigger cuts into pieces. */
function triggerColumns(): Map<string, string[]> {
    const tables = new Map<string, string[]>();
    for (const [, table, body] of MIGRATION.matchAll(/TRIGGER \[dbo\]\.\[(\w+)_searchGrams\]([\s\S]*?)END;'\);/g)) {
        const values = /CROSS APPLY \(VALUES ((?:\(\[i\]\.\[\w+\]\)(?:, )?)+)\) AS \[v\]/.exec(body)?.[1] ?? '';
        const direct = /\[dbo\]\.\[searchGrams\]\(\[i\]\.\[(\w+)\]\)/.exec(body)?.[1];
        const columns = [...values.matchAll(/\[i\]\.\[(\w+)\]/g)].map((m) => m[1]);
        tables.set(table, direct ? [...columns, direct] : columns);
    }
    return tables;
}

/** The columns the backfill indexes for each table (`FROM [dbo].[Table] AS [alias] CROSS APPLY …`). */
function backfillColumns(): Map<string, string[]> {
    const tables = new Map<string, string[]>();
    const backfill = MIGRATION.slice(MIGRATION.indexOf('DELETE FROM [dbo].[SearchGram];'));
    for (const [, table, alias, rest] of backfill.matchAll(/FROM \[dbo\]\.\[(\w+)\] AS \[(\w+)\]([\s\S]*?)(?:;|\nWHERE)/g)) {
        const columns = [...rest.matchAll(new RegExp(`\\(\\[${alias}\\]\\.\\[(\\w+)\\]\\)`, 'g'))].map((m) => m[1]);
        tables.set(table, columns);
    }
    return tables;
}

const TRIGGERS = triggerColumns();

/** Relations a search clause reads through, by the table that holds them. */
const RELATION_TABLES: Record<string, string> = { emailAddress: 'EntityEmail', corporateEmails: 'EntityEmail', subOpportunities: 'SubOpportunity' };

/** `contains` clauses on the search text, as `Table.column`. */
function textColumns(where: unknown, table: string, text: string[], into = new Set<string>()): Set<string> {
    if (Array.isArray(where)) {
        for (const item of where) textColumns(item, table, text, into);
        return into;
    }
    if (!where || typeof where !== 'object') return into;
    for (const [key, value] of Object.entries(where)) {
        if (key === 'AND' || key === 'OR' || key === 'NOT' || key === 'some' || key === 'every') {
            textColumns(value, table, text, into);
        } else if (RELATION_TABLES[key]) {
            textColumns(value, RELATION_TABLES[key], text, into);
        } else if (value && typeof value === 'object' && 'contains' in value && text.includes(String(value.contains))) {
            into.add(`${table}.${key}`);
        }
    }
    return into;
}

const MODELS: Record<string, string> = {
    lead: 'Lead',
    opportunity: 'Opportunity',
    quotation: 'Quotation',
    organization: 'Organization',
    contact: 'Contact',
    ticket: 'Ticket',
    contract: 'Contract',
    product: 'Product',
};

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown) {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

/** Each record table's `where`, and the SearchGram reads. */
let wheres: [table: string, where: Record<string, unknown>][] = [];
let indexReads: Prisma.Sql[] = [];
/** How many records hold the rarest piece, and the candidates the index returns. */
let rarestCount = 1;
let candidates: string[] = ['cand-1'];

beforeEach(() => {
    wheres = [];
    indexReads = [];
    rarestCount = 1;
    candidates = ['cand-1'];
    mock.method(cacheService, 'getOrSetGuarded', async (_key: string, _ttl: number, fetcher: () => Promise<unknown>) => fetcher());
    stub('documentSeries', { findMany: async () => SERIES_MODULES.map((module) => ({ module })) });
    stub('$queryRaw', async (sql: Prisma.Sql) => {
        indexReads.push(sql);
        if (sql.sql.includes('COUNT(*)')) return [{ gram: 'acm', n: rarestCount }];
        return candidates.map((recordId) => ({ recordId }));
    });
    for (const [model, table] of Object.entries(MODELS)) {
        stub(model, {
            findMany: async (args: { where: Record<string, unknown> }) => {
                wheres.push([table, args.where]);
                return [];
            },
        });
    }
});

afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
});

describe('searchGrams', () => {
    it('cuts the text into distinct lowercased three-letter pieces', () => {
        assert.deepEqual(searchGrams('Acme'), ['acm', 'cme']);
        assert.deepEqual(searchGrams('aaaa'), ['aaa']);
        assert.deepEqual(searchGrams("O'Neil & co"), ["o'n", "'ne", 'nei', 'eil', 'il ', 'l &', ' & ', '& c', ' co']);
    });

    it('leaves out text the index cannot serve', () => {
        assert.equal(searchGrams('ab'), null, 'shorter than a piece');
        assert.equal(searchGrams('Straße'), null, 'outside printable ASCII');
        assert.equal(searchGrams('नंदिनी'), null);
        for (const wildcard of ['abc%def', 'a_bc', 'ab[c]']) assert.equal(searchGrams(wildcard), null, wildcard);
    });
});

describe('search index migration', () => {
    it('indexes the same columns in its triggers as in its backfill, and re-indexes when any of them changes', () => {
        assert.deepEqual(backfillColumns(), TRIGGERS);
        for (const [table, columns] of TRIGGERS) {
            const guard = new RegExp(`TRIGGER \\[dbo\\]\\.\\[${table}_searchGrams\\][\\s\\S]*?NOT \\(([^\\n]*)\\) RETURN;`).exec(MIGRATION)?.[1] ?? '';
            for (const column of columns) assert.ok(guard.includes(`UPDATE([${column}])`), `${table}.${column} missing from its UPDATE() guard`);
        }
    });

    it('indexes only columns that fit dbo.searchGrams (NVARCHAR(400))', () => {
        for (const [table, columns] of TRIGGERS) {
            const model = new RegExp(`\\nmodel ${table} \\{([\\s\\S]*?)\\n\\}`).exec(SCHEMA)?.[1] ?? '';
            for (const column of columns) {
                const size = new RegExp(`\\n\\s+${column}\\s+String\\??[^\\n]*@db\\.NVarChar\\((\\d+)\\)`).exec(model)?.[1];
                assert.ok(size && Number(size) <= 400, `${table}.${column} must be NVARCHAR(400) or shorter to be indexed whole`);
            }
        }
    });
});

describe('global search through the index', () => {
    it('indexes every column a text search reads, in every module', async () => {
        // A single token of 5+ characters also searches the identifier columns (GST Number, PAN, CIN).
        await searchService.searchAll({ q: 'acmeco', ids: 'true', totals: 'true' });
        assert.deepEqual(new Set(wheres.map(([table]) => table)), new Set(Object.values(MODELS)));
        for (const [table, where] of wheres) {
            assert.deepEqual(where.id, { in: ['cand-1'] }, `${table} is narrowed to the index's candidates`);
            for (const column of textColumns(where, table, ['acmeco', 'ACMECO'])) {
                const [holder, name] = column.split('.');
                assert.ok(TRIGGERS.get(holder)?.includes(name), `${column} is searched but not indexed`);
            }
        }
    });

    it('returns nothing without reading the table when no record holds every piece', async () => {
        candidates = [];
        const response = await searchService.searchAll({ q: 'zzqx', ids: 'true', totals: 'true' });
        assert.equal(wheres.length, 0);
        assert.ok(Object.values(response.totals ?? {}).every((n) => n === 0));
    });

    it('reads as before when the text is too common for the index to help', async () => {
        rarestCount = INDEX_DRIVER_LIMIT + 1;
        await searchService.searchAll({ q: 'lead', ids: 'true' });
        assert.equal(wheres.length, 8);
        assert.ok(wheres.every(([, where]) => !('id' in where)));
        assert.ok(indexReads.every((sql) => sql.sql.includes('COUNT(*)')), 'no candidate read once the counts rule it out');
    });

    it('reads as before when more than the cap of records hold every piece', async () => {
        candidates = Array.from({ length: INDEX_CANDIDATE_CAP + 1 }, (_, i) => `c${i}`);
        await searchService.searchAll({ q: 'lead 99', ids: 'true' });
        assert.equal(wheres.length, 8);
        assert.ok(wheres.every(([, where]) => !('id' in where)));
    });

    it('skips the index for numbers, codes and text it cannot serve', async () => {
        for (const q of ['9876543210', '27AAACR', 'Straße', 'ab']) {
            indexReads = [];
            wheres = [];
            await searchService.searchAll({ q, ids: 'true' });
            assert.equal(indexReads.length, 0, q);
            assert.ok(wheres.every(([, where]) => !('id' in where)), q);
        }
    });
});
