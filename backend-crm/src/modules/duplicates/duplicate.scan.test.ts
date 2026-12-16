import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { gstRegistrationSql, isGstRegistrationType } from '../shared/registrationType.js';
import { defaultRulesFor, type DuplicateRule, type DupModule } from './core/rules.js';
import { buildHydrateQuery, buildScanQuery, hydrateRuleMembers, scanPlan, scanRuleGroups, SCAN_UNSUPPORTED, type ScanPlan } from './duplicate.engine.js';

/**
 * DAT-02 PR 1: the duplicate finder's group scan (`scanRuleGroups`) and member read (`hydrateRuleMembers`). The SQL is
 * checked as text and parameters (no live database in tests); a fake `$queryRawUnsafe` records what is sent.
 */

const rule = (module: DupModule, id: string): DuplicateRule => {
    const found = defaultRulesFor(module).find((r) => r.id === id);
    assert.ok(found, id);
    return found;
};

const supported = (plan: ScanPlan) => {
    assert.equal(plan.supported, true, plan.supported ? '' : plan.reason);
    return plan as Extract<ScanPlan, { supported: true }>;
};

function fakeDb(answer: (sql: string, params: unknown[]) => unknown[] = () => []) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const db = {
        async $queryRawUnsafe(sql: string, ...params: unknown[]) {
            calls.push({ sql, params });
            return answer(sql, params);
        },
    } as unknown as TransactionClient;
    return { db, calls };
}

const scanSql = (module: DupModule, id: string, opts: Partial<Parameters<typeof buildScanQuery>[1]> = {}) =>
    buildScanQuery(supported(scanPlan(module, rule(module, id))), { after: '', take: 25, ...opts });

/** Every `[identifier]` in a statement. */
const identifiers = (sql: string) => [...sql.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);

describe('duplicate finder scan: validation and paging', () => {
    for (const limit of [Number.NaN, 0, 201, 2.5]) {
        it(`refuses limit ${limit} with 400 VALIDATION_ERROR before any query`, async () => {
            const { db, calls } = fakeDb();
            await assert.rejects(scanRuleGroups(db, 'leads', rule('leads', 'leads.mobile'), { limit }), (err: unknown) => {
                assert.ok(err instanceof HttpError);
                assert.equal(err.statusCode, 400);
                assert.equal(err.code, 'VALIDATION_ERROR');
                return true;
            });
            assert.equal(calls.length, 0);
        });
    }

    it('reads take + 1 rows: a full last page has no cursor, a longer read has one at the last row returned', async () => {
        const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ k: `+9198110000${String(i).padStart(2, '0')}`, n: 2 }));
        const exact = fakeDb(() => rows(3));
        const last = await scanRuleGroups(exact.db, 'leads', rule('leads', 'leads.mobile'), { limit: 3 });
        assert.equal(last.groups.length, 3);
        assert.equal(last.nextCursor, null);
        assert.match(exact.calls[0].sql, /SELECT TOP \(4\)/);

        const more = fakeDb(() => rows(4));
        const page = await scanRuleGroups(more.db, 'leads', rule('leads', 'leads.mobile'), { limit: 3, cursor: '+91' });
        assert.deepEqual(page.groups.map((g) => g.key), rows(3).map((r) => r.k));
        assert.equal(page.nextCursor, rows(3)[2].k);
        assert.equal(more.calls[0].params[0], '+91');
    });

    it('groups products on an HSN code or manufacturer rule (CRM-456)', () => {
        const productRule = (field: string): DuplicateRule => ({ ...rule('products', 'products.name'), id: 'r_abcdefghij', builtIn: false, field, targets: [{ module: 'products', fields: [field], scope: 'live' }] });
        for (const field of ['hsnCode', 'manufacturer']) {
            const plan = supported(scanPlan('products', productRule(field)));
            assert.match(plan.sources[0], new RegExp(`LTRIM\\(RTRIM\\(o\\.\\[${field}\\]\\)\\) AS \\[k\\] FROM \\[dbo\\]\\.\\[Product\\]`));
            assert.match(plan.sources[0], /CAST\(NULL AS NVARCHAR\(50\)\) AS \[assignedTo\]/);
        }
    });

    it('answers NOT_SUPPORTED for similar names and for the unique legal name', async () => {
        const fuzzy: DuplicateRule = { ...rule('contacts', 'contacts.mobile'), id: 'r_similar001', field: 'name', method: 'fuzzyName', targets: [{ module: 'contacts', fields: ['name'], scope: 'live' }] };
        assert.deepEqual(scanPlan('contacts', fuzzy), { supported: false, reason: SCAN_UNSUPPORTED.fuzzyName });
        assert.deepEqual(scanPlan('organizations', rule('organizations', 'organizations.legalName')), { supported: false, reason: SCAN_UNSUPPORTED.uniqueName });
        const { db, calls } = fakeDb();
        await assert.rejects(scanRuleGroups(db, 'contacts', fuzzy), (err: unknown) => err instanceof HttpError && err.code === 'NOT_SUPPORTED');
        assert.equal(calls.length, 0);
    });
});

describe('duplicate finder scan: SQL per method', () => {
    it('email groups on the stored address (no LOWER), joined to live owners', () => {
        const { sql } = scanSql('contacts', 'contacts.email');
        assert.equal(sql.includes('LOWER('), false);
        assert.match(sql, /e\.\[email\] AS \[k\] FROM \[dbo\]\.\[EntityEmail\] e JOIN \[dbo\]\.\[Contact\] o ON o\.\[id\] = e\.\[contactId\]/);
        assert.match(sql, /o\.\[isDeleted\] = 0/);
        assert.equal(/isOptedOut/.test(sql), false);
    });

    it("leads leave out Converted leads (the rules' open scope); contacts don't have one", () => {
        assert.match(scanSql('leads', 'leads.mobile').sql, /o\.\[status\] <> N'Converted'/);
        assert.match(scanSql('leads', 'leads.email').sql, /o\.\[status\] <> N'Converted'/);
        assert.match(scanSql('leads', 'leads.gstNumber').sql, /o\.\[status\] <> N'Converted'/);
        assert.equal(scanSql('contacts', 'contacts.mobile').sql.includes('status'), false);
    });

    it("groups an organization's GST Number only under a GST registration type, with the predicate subjectValues uses", () => {
        const { sql } = scanSql('organizations', 'organizations.gstNumber');
        assert.ok(sql.includes(gstRegistrationSql('o.[registrationType]')));
        // The SQL lists every value the JS predicate accepts.
        for (const type of ['registered', 'composition scheme', 'sez', 'special economic zone']) {
            assert.equal(isGstRegistrationType(type), true);
            assert.ok(sql.includes(`N'${type}'`));
        }
        assert.ok(sql.includes(`LIKE N'%(sez)%'`));
        assert.equal(isGstRegistrationType('Special Economic Zone (SEZ)'), true);
        assert.equal(isGstRegistrationType('Composition Scheme'), true);
        assert.equal(isGstRegistrationType('Unregistered'), false);
        assert.equal(scanSql('organizations', 'organizations.pan').sql.includes('registrationType'), false);
    });

    it('phone rules group over every same-module target column (UNION ALL), always counting distinct records', () => {
        const leads = scanSql('leads', 'leads.mobile').sql;
        assert.ok(leads.includes('LTRIM(RTRIM(o.[mobile])) AS [k] FROM [dbo].[Lead]'));
        assert.ok(leads.includes('LTRIM(RTRIM(o.[otherPhone])) AS [k] FROM [dbo].[Lead]'));
        assert.ok(leads.includes('UNION ALL'));
        // Contacts are a target of leads.mobile too, but a scan stays within its module.
        assert.equal(leads.includes('[Contact]'), false);
        const contacts = scanSql('contacts', 'contacts.mobile').sql;
        assert.ok(contacts.includes('o.[mobile]') && contacts.includes('o.[officePhone]'));
        assert.equal(/phone3|phone4|phone5/.test(contacts), false);
        for (const sql of [leads, contacts, scanSql('organizations', 'organizations.name').sql]) {
            assert.equal(sql.includes('COUNT(*)'), false);
            assert.ok(sql.includes('COUNT(DISTINCT src.[id])'));
            assert.equal(sql.includes('STRING_AGG'), false);
        }
        // The group key is trimmed in the GROUP BY as well (it is the trimmed column).
        assert.match(leads, /GROUP BY src\.\[k\]/);
    });

    it('a lead holding one number in both columns is one record: members are read DISTINCT and kept once', async () => {
        const plan = supported(scanPlan('leads', rule('leads', 'leads.mobile')));
        assert.match(buildHydrateQuery(plan, ['+919811234567'], null).sql, /SELECT DISTINCT src\.\[k\], src\.\[id\]/);
        // Even if the database answered a record twice, it is listed once.
        const { db } = fakeDb(() => [
            { k: '+919811234567', id: 'l1', assignedTo: 'asha', createdBy: 'asha' },
            { k: '+919811234567', id: 'l1', assignedTo: 'asha', createdBy: 'asha' },
        ]);
        const members = await hydrateRuleMembers(db, 'leads', rule('leads', 'leads.mobile'), ['+919811234567'], null);
        assert.deepEqual(members.get('+919811234567')?.map((m) => m.id), ['l1']);
    });

    it('reads live records only, so merged (deleted) records never group', () => {
        for (const plan of [scanPlan('contacts', rule('contacts', 'contacts.mobile')), scanPlan('contacts', rule('contacts', 'contacts.email')), scanPlan('organizations', rule('organizations', 'organizations.name'))]) {
            const { sources } = supported(plan);
            for (const source of sources) assert.match(source, /WHERE o\.\[isDeleted\] = 0 AND /);
        }
    });

    it('company names group on the stored keys: UNION of nameKey and tradeNameKey', () => {
        const { sql } = scanSql('organizations', 'organizations.name');
        assert.ok(sql.includes('o.[nameKey] AS [k]'));
        assert.ok(sql.includes('o.[tradeNameKey] AS [k]'));
        assert.match(sql, /\nUNION\n/);
        assert.equal(sql.includes('UNION ALL'), false);
    });

    it("the own view's HAVING counts members owned or created by the owners, two or more", () => {
        const { sql, params } = scanSql('leads', 'leads.mobile', { scope: { kind: 'filter', owners: ['asha', 'ravi'] } });
        const predicate = '(src.[assignedTo] IN (@P2, @P3) OR src.[createdBy] IN (@P2, @P3))';
        assert.ok(sql.includes(`HAVING COUNT(DISTINCT CASE WHEN ${predicate} THEN src.[id] END) >= 2`));
        assert.ok(sql.includes(`COUNT(DISTINCT CASE WHEN ${predicate} THEN src.[id] END) AS [n]`));
        assert.equal(/WHERE[^\n]*assignedTo/.test(sql.split('SELECT TOP')[1]), false, 'not in WHERE');
        assert.deepEqual(params, ['', 'asha', 'ravi']);
    });

    it("the admin view counts the members the admin can open as v, and lists every group", () => {
        const { sql, params } = scanSql('leads', 'leads.mobile', { scope: { kind: 'count', owners: ['asha'] } });
        assert.ok(sql.includes('THEN src.[id] END) AS [v]'));
        assert.ok(sql.includes('HAVING COUNT(DISTINCT src.[id]) > 1'));
        assert.deepEqual(params, ['', 'asha']);
    });

    it('an empty owner list (no access) returns no groups without querying', async () => {
        const { db, calls } = fakeDb();
        assert.deepEqual(await scanRuleGroups(db, 'leads', rule('leads', 'leads.mobile'), { owners: [] }), { groups: [], nextCursor: null });
        assert.equal(calls.length, 0);
    });

    it('leaves out values an admin ignored for the rule (NOT IN on the dismissals), parameters after the owners', () => {
        const { sql, params } = scanSql('contacts', 'contacts.mobile', { scope: { kind: 'filter', owners: ['asha'] }, dismissed: { module: 'contacts', ruleId: 'contacts.mobile' } });
        assert.ok(
            sql.includes(
                "AND src.[k] NOT IN (SELECT d.[valueKey] FROM [dbo].[DuplicateDismissal] d WHERE d.[kind] = N'value' AND d.[module] = @P3 AND d.[ruleId] = @P4 AND d.[valueKey] IS NOT NULL)",
            ),
        );
        assert.deepEqual(params, ['', 'asha', 'contacts', 'contacts.mobile']);
    });

    it('takes identifiers only from the fixed maps: unknown target columns are skipped', () => {
        const evil: DuplicateRule = {
            ...rule('leads', 'leads.mobile'),
            id: 'r_evilrule01',
            targets: [{ module: 'leads', fields: ['mobile', 'x]; DROP TABLE [Lead]; --'], scope: 'open' }],
        };
        const { sql } = buildScanQuery(supported(scanPlan('leads', evil)), { after: "'; DROP TABLE x; --", take: 5 });
        assert.equal(sql.includes('DROP'), false);
        const allowed = new Set(['dbo', 'Lead', 'id', 'assignedTo', 'createdBy', 'createdAt', 'mobile', 'isDeleted', 'status', 'k', 'n', 'v']);
        for (const name of identifiers(sql)) assert.ok(allowed.has(name), name);
        // Only unknown columns: nothing to group.
        assert.equal(scanPlan('leads', { ...evil, targets: [{ module: 'leads', fields: ['x]'], scope: 'open' }] }).supported, false);
    });

    it('reads members oldest first per key, at most 51, only the accessible ones in the own view', () => {
        const plan = supported(scanPlan('contacts', rule('contacts', 'contacts.mobile')));
        const { sql, params } = buildHydrateQuery(plan, ['+919811111111', '+919822222222'], ['asha']);
        assert.ok(sql.includes('ROW_NUMBER() OVER (PARTITION BY d.[k] ORDER BY d.[createdAt], d.[id])'));
        assert.ok(sql.includes('WHERE x.[rn] <= 51'));
        assert.ok(sql.includes('src.[k] IN (@P1, @P2) AND (src.[assignedTo] IN (@P3) OR src.[createdBy] IN (@P3))'));
        assert.deepEqual(params, ['+919811111111', '+919822222222', 'asha']);
        assert.equal(buildHydrateQuery(plan, ['+919811111111'], null).sql.includes('src.[assignedTo] IN'), false);
    });
});
