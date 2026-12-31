import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import { SERIES_MODULES } from '../document-series/numbering/numbering.js';
import { settingsService } from '../settings/settings.service.js';
import { GLOBAL_SEARCH_CATEGORIES, SEARCH_MODULES } from './search.catalog.js';
import { INDEX_CANDIDATE_CAP, INDEX_DRIVER_LIMIT, searchGrams, searchService } from './search.service.js';
import { defaultGlobalSearchSettings, type GlobalSearchSettings } from './search.settings.js';

/**
 * Global search's trigram index (code review P1, CRM-522): search narrows a text query to the records SearchGram says
 * may hold it, so every column a text query reads must be indexed by the `<Table>_searchGrams` triggers, or a record
 * matching on it would silently go missing. Admin › Global Search (CRM-574) switches fields on and off, so every field
 * of search.catalog.ts is checked, whatever is switched on.
 */

/** The migrations that (re)define the triggers, in order: a later one's trigger replaces an earlier one's. */
const MIGRATIONS = ['20270319090000_search_grams', '20270324090000_search_grams_more_fields', '20270325090000_remove_leftover_columns'].map((name) => ({
    name,
    sql: readFileSync(new URL(`../../../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8'),
}));
const SCHEMA = readFileSync(new URL('../../../prisma/schema.prisma', import.meta.url), 'utf8');

/** The columns each `<Table>_searchGrams` trigger of one migration cuts into pieces. */
function triggerColumns(migration: string): Map<string, string[]> {
    const tables = new Map<string, string[]>();
    for (const [, table, body] of migration.matchAll(/TRIGGER \[dbo\]\.\[(\w+)_searchGrams\]([\s\S]*?)END;'\);/g)) {
        const values = /CROSS APPLY \(VALUES ((?:\(\[i\]\.\[\w+\]\)(?:, )?)+)\) AS \[v\]/.exec(body)?.[1] ?? '';
        const direct = /\[dbo\]\.\[searchGrams\]\(\[i\]\.\[(\w+)\]\)/.exec(body)?.[1];
        const columns = [...values.matchAll(/\[i\]\.\[(\w+)\]/g)].map((m) => m[1]);
        tables.set(table, direct ? [...columns, direct] : columns);
    }
    return tables;
}

/** The columns one migration's backfill indexes for each table (`FROM [dbo].[Table] AS [alias] CROSS APPLY …`). */
function backfillColumns(migration: string): Map<string, string[]> {
    const tables = new Map<string, string[]>();
    const backfill = migration.slice(migration.indexOf('-- Index every existing record'));
    for (const [, table, alias, rest] of backfill.matchAll(/FROM \[dbo\]\.\[(\w+)\] AS \[(\w+)\]([\s\S]*?)(?:;|\nWHERE)/g)) {
        const columns = [...rest.matchAll(new RegExp(`\\(\\[${alias}\\]\\.\\[(\\w+)\\]\\)`, 'g'))].map((m) => m[1]);
        tables.set(table, columns);
    }
    return tables;
}

/** The triggers in force after every migration ran. */
const TRIGGERS = new Map(MIGRATIONS.flatMap(({ sql }) => [...triggerColumns(sql)]));

/** Every module and every built-in field of the catalog switched on. */
function everythingOn(): GlobalSearchSettings {
    const settings = defaultGlobalSearchSettings();
    for (const module of GLOBAL_SEARCH_CATEGORIES) settings[module].fields = settings[module].fields.map((f) => ({ ...f, enabled: true }));
    return settings;
}

/** Relations a search clause reads through, by the table that holds them. */
const RELATION_TABLES: Record<string, string> = { emailAddress: 'EntityEmail', subOpportunities: 'SubOpportunity' };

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
    mock.method(settingsService, 'read', async () => everythingOn());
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

describe('search index migrations', () => {
    for (const { name, sql } of MIGRATIONS) {
        it(`${name} indexes the same columns in its triggers as in its backfill, and re-indexes when any of them changes`, () => {
            const triggers = triggerColumns(sql);
            assert.ok(triggers.size > 0);
            assert.deepEqual(backfillColumns(sql), triggers);
            for (const [table, columns] of triggers) {
                const guard = new RegExp(`TRIGGER \\[dbo\\]\\.\\[${table}_searchGrams\\][\\s\\S]*?NOT \\(([^\\n]*)\\) RETURN;`).exec(sql)?.[1] ?? '';
                for (const column of columns) assert.ok(guard.includes(`UPDATE([${column}])`), `${table}.${column} missing from its UPDATE() guard`);
            }
        });
    }

    it('keeps every column an earlier migration indexed when a later one redefines a trigger (unless the column is gone)', () => {
        const [first] = MIGRATIONS;
        for (const [table, columns] of triggerColumns(first.sql)) {
            const model = new RegExp(`\\nmodel ${table} \\{([\\s\\S]*?)\\n\\}`).exec(SCHEMA)?.[1] ?? '';
            for (const column of columns) {
                if (!new RegExp(`\\n\\s+${column}\\s`).test(model)) continue;
                assert.ok(TRIGGERS.get(table)?.includes(column), `${table}.${column} is no longer indexed`);
            }
        }
    });

    it('indexes only columns that still exist', () => {
        for (const [table, columns] of TRIGGERS) {
            const model = new RegExp(`\\nmodel ${table} \\{([\\s\\S]*?)\\n\\}`).exec(SCHEMA)?.[1] ?? '';
            for (const column of columns) assert.match(model, new RegExp(`\\n\\s+${column}\\s`), `${table}.${column} is indexed but no longer exists`);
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

describe('search index compression (CRM-758)', () => {
    const COMPRESSION = '20270510090000_search_gram_compression';
    const MIGRATIONS_DIR = new URL('../../../prisma/migrations/', import.meta.url);
    /** Every migration from the compression one on, with the statements that build or rebuild an index of the table. */
    const since = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name >= COMPRESSION)
        .map((entry) => ({
            name: entry.name,
            builds:
                readFileSync(new URL(`${entry.name}/migration.sql`, MIGRATIONS_DIR), 'utf8').match(
                    /(?:CREATE\s+(?:UNIQUE\s+)?(?:(?:NON)?CLUSTERED\s+)?INDEX\s+\[\w+\]\s+ON\s+\[dbo\]\.\[SearchGram\]|ALTER\s+INDEX\s+\[\w+\]\s+ON\s+\[dbo\]\.\[SearchGram\]\s+REBUILD|CONSTRAINT\s+\[SearchGram_pkey\]\s+PRIMARY\s+KEY)[^;]*;/g,
                ) ?? [],
        }));

    it('page-compresses every index of the table', () => {
        const model = /\nmodel SearchGram \{([\s\S]*?)\n\}/.exec(SCHEMA)?.[1] ?? '';
        const indexes = [
            'SearchGram_pkey',
            ...[...model.matchAll(/@@index\(\[([^\]]+)\]\)/g)].map((match) => `SearchGram_${match[1].split(',').map((column) => column.trim()).join('_')}_idx`),
        ];
        assert.ok(indexes.length >= 2, 'the primary key and the (entity, gram) index');
        const builds = since.flatMap((migration) => migration.builds);
        for (const index of indexes) {
            assert.ok(
                builds.some((statement) => statement.includes(`[${index}]`) && /DATA_COMPRESSION\s*=\s*PAGE/.test(statement)),
                `${index} is not page-compressed by any migration`,
            );
        }
    });

    it('stays compressed: a later migration that builds an index of the table says DATA_COMPRESSION = PAGE', () => {
        for (const { name, builds } of since) {
            for (const statement of builds) {
                // A rebuild that names no compression keeps the one the index has.
                if (/^ALTER\s+INDEX/.test(statement) && !/DATA_COMPRESSION/.test(statement)) continue;
                assert.match(statement, /DATA_COMPRESSION\s*=\s*PAGE/, `${name}: ${statement.slice(0, 90)}`);
            }
        }
    });
});

describe('global search through the index', () => {
    it('indexes every column a text search reads, in every module, with every field switched on', async () => {
        // A single token of 5+ characters also searches the identifier columns (GST Number, PAN, CIN, TAN, MSME).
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

    it('searches a text column for every free-text field of the catalog', async () => {
        await searchService.searchAll({ q: 'acmeco', ids: 'true' });
        const searched = new Set(wheres.flatMap(([table, where]) => [...textColumns(where, table, ['acmeco', 'ACMECO'])]));
        for (const module of GLOBAL_SEARCH_CATEGORIES) {
            const { entity, fields } = SEARCH_MODULES[module];
            for (const field of fields.filter((f) => f.kind === 'text')) {
                assert.ok(searched.has(`${entity}.${field.key}`), `${module}.${field.key} is a text field but no text column was searched`);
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
