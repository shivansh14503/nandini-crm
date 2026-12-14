import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { recentViewsService } from '../../../services/recentViews.service.js';
import { formConfigService } from '../../form-configs/formConfig.service.js';
import { settingsService } from '../../settings/settings.service.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import type { AuthUser } from '../../../types/user.types.js';
import { createListQueries, labelRankSql } from './listEngine.js';
import type { ModuleTableShape } from './listQuery.js';

const SHAPE: ModuleTableShape = {
    alias: 'o',
    columns: new Set(['id', 'organizationName', 'assignedTo', 'createdBy', 'createdAt', 'isDeleted', 'status']),
    dayColumns: new Set(),
    bitColumns: new Set(),
    customDataColumn: 'customFieldsJson',
} as unknown as ModuleTableShape;

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown) {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

/** SQL text of each `$queryRaw`, and the ids it answers with. */
let sqls: Prisma.Sql[] = [];
let visible: string[] = [];
let rowsAsked: string[][] = [];

function queries(module: 'organizations' | 'quotations' = 'organizations') {
    return createListQueries<{ id: string }>({
        permissionModule: module,
        table: '[dbo].[Organization]',
        shape: SHAPE,
        pills: ['active'],
        pillSql: (pill) => (pill === 'active' ? Prisma.sql`[o].[status] = 'Active'` : null),
        defaultGroupBy: 'status',
        searchSql: (search) => Prisma.sql`[o].[organizationName] LIKE ${`%${search}%`}`,
        searchRankSql: (search) => labelRankSql(Prisma.raw('[o].[organizationName]'), search),
        rowsByIds: async (ids) => (rowsAsked.push(ids), ids.map((id) => ({ id }))),
    });
}

const user: AuthUser = { id: 7, username: 'palak', role: 'Own' };
let settings = { showRecent: true, resultLimit: 5 };
let recent: string[] = [];

beforeEach(() => {
    sqls = [];
    visible = [];
    rowsAsked = [];
    recent = [];
    settings = { showRecent: true, resultLimit: 5 };
    setSnapshotForTests([{ name: 'Own', adminPanel: false, permissions: { organizations: { view: 'own', create: 'all' } } }]);
    mock.method(settingsService, 'read', async () => settings);
    mock.method(formConfigService, 'getAllConfigs', async () => ({ fieldsByModule: {} }));
    mock.method(recentViewsService, 'list', async () => recent);
    stub('user', { findMany: async () => [] });
    stub('country', { findMany: async () => [] });
    stub('$queryRaw', async (sql: Prisma.Sql) => {
        sqls.push(sql);
        if (/COUNT\(\*\)/.test(sql.sql)) return [{ total: visible.length }];
        return visible.map((id) => ({ id }));
    });
});

afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests([]);
});

describe('record picker recently viewed (CRM-496)', () => {
    it('returns the visible recent records, most recent first, at most the admin limit', async () => {
        recent = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'];
        // The database keeps r2 out (deleted, hidden or filtered); order of its answer doesn't matter.
        visible = ['r7', 'r1', 'r3', 'r4', 'r5', 'r6'];
        settings = { showRecent: true, resultLimit: 3 };
        const result = await queries().lookupRecent({}, user);
        assert.deepEqual(result.data.map((r) => r.id), ['r1', 'r3', 'r4']);
        assert.equal(result.total, 6);
        assert.deepEqual(rowsAsked, [['r1', 'r3', 'r4']]);
    });

    it('asks only for live records the user may open that the picker filters keep', async () => {
        recent = ['r1'];
        visible = ['r1'];
        await queries().lookupRecent({ pill: 'active', criteria: null }, user);
        const sql = sqls[0].sql;
        assert.match(sql, /\[o\]\.\[isDeleted\] = 0/);
        // View Own: only the user's own records.
        assert.match(sql, /\[o\]\.\[assignedTo\] IN \(\?\) OR \[o\]\.\[createdBy\] IN/);
        assert.match(sql, /\[o\]\.\[status\] = 'Active'/);
        assert.match(sql, /OPENJSON/);
    });

    it('shows nothing while the admin turns Recently viewed off, or for a user with no views', async () => {
        recent = ['r1'];
        visible = ['r1'];
        settings = { showRecent: false, resultLimit: 5 };
        assert.deepEqual(await queries().lookupRecent({}, user), { data: [], total: 0 });
        settings = { showRecent: true, resultLimit: 5 };
        recent = [];
        assert.deepEqual(await queries().lookupRecent({}, user), { data: [], total: 0 });
        assert.equal(sqls.length, 0);
    });

    it('is off for modules without recent views', async () => {
        assert.equal(queries('quotations').hasRecentViews, false);
        assert.equal(queries().hasRecentViews, true);
        assert.deepEqual(await queries('quotations').lookupRecent({}, user), { data: [], total: 0 });
    });

    it('records a pick only for a record the user may open', async () => {
        const recorded: string[] = [];
        mock.method(recentViewsService, 'record', async (_u: number, _m: string, id: string) => void recorded.push(id));
        visible = [];
        assert.deepEqual(await queries().picked({ id: 'hidden' }, user), { recorded: false });
        visible = ['mine'];
        assert.deepEqual(await queries().picked({ id: 'mine' }, user), { recorded: true });
        assert.deepEqual(recorded, ['mine']);
    });
});

describe('record picker search (CRM-496)', () => {
    it('reads the asked limit with the best label matches first, then recent views', async () => {
        recent = ['r9'];
        visible = ['a', 'b'];
        const page = await queries().query({ search: 'acme', limit: 5 }, user, 'view');
        assert.equal(page.limit, 5);
        assert.equal(page.total, 2);
        const window = sqls.find((s) => /ORDER BY/.test(s.sql))!;
        assert.match(window.sql, /ORDER BY \(CASE WHEN \[o\]\.\[organizationName\] = \? THEN 0 WHEN \[o\]\.\[organizationName\] LIKE \? THEN 1 ELSE 2 END\), CASE WHEN \[o\]\.\[id\]/);
        assert.match(window.sql, /FETCH NEXT \? ROWS ONLY/);
        assert.ok(window.values.includes('acme%'));
    });

    it('keeps the list order for the list itself and for a column sort', async () => {
        visible = ['a'];
        await queries().query({ search: 'acme' }, user, 'list');
        await queries().query({ search: 'acme', sortBy: 'organizationName' }, user, 'view');
        for (const s of sqls.filter((x) => /ORDER BY/.test(x.sql))) assert.doesNotMatch(s.sql, /THEN 0 WHEN/);
    });

    it('ranks the exact label, then a prefix, then any match', () => {
        const sql = labelRankSql(Prisma.raw('[x].[name]'), '  50% [off] ');
        assert.deepEqual(sql.values, ['50% [off]', '50[%] [[]off]%']);
    });
});
