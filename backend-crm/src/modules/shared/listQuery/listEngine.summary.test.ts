import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { formConfigService } from '../../form-configs/formConfig.service.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { createListQueries } from './listEngine.js';
import type { ModuleTableShape } from './listQuery.js';

const SHAPE: ModuleTableShape = {
    alias: 'o',
    columns: new Set(['id', 'assignedTo', 'createdBy', 'createdAt', 'isDeleted', 'status']),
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

const user: AuthUser = { id: 7, username: 'palak', role: 'Own' };
/** The pill counts query, and the row it answers with. */
let pillsSql = '';
let pillRow: Record<string, unknown> = {};

function queries(pills: readonly string[]) {
    return createListQueries<{ id: string }>({
        permissionModule: 'organizations',
        table: '[dbo].[Organization]',
        shape: SHAPE,
        pills,
        pillSql: (pill) => {
            if (pill === 'active') return Prisma.sql`[o].[status] = 'Active'`;
            if (pill === 'late') return Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[Timer] AS [s] WHERE [s].[id] = [o].[id])`;
            return null;
        },
        defaultGroupBy: 'status',
        searchSql: () => null,
        rowsByIds: async (ids) => ids.map((id) => ({ id })),
    });
}

beforeEach(() => {
    pillsSql = '';
    pillRow = {};
    setSnapshotForTests([{ name: 'Own', adminPanel: false, permissions: { organizations: { view: 'own' } } }]);
    mock.method(formConfigService, 'getAllConfigs', async () => ({ fieldsByModule: {} }));
    stub('user', { findMany: async () => [] });
    stub('country', { findMany: async () => [] });
    stub('$queryRaw', async (sql: Prisma.Sql) => {
        if (!sql.sql.includes('AS [total]')) return [{ value: 'Active', count: 2, amount: 0 }];
        pillsSql = sql.sql.replace(/\s+/g, ' ').trim();
        return [pillRow];
    });
});

afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests([]);
});

describe('list summary pill counts', () => {
    it('sums flags worked out per record, so a pill may be a subquery (CRM-692)', async () => {
        pillRow = { total: 3, p0: 2, p1: 1, p2: 0 };
        const summary = await queries(['active', 'late', 'gone']).summary({}, user);
        // Only plain columns are summed: SQL Server refuses a subquery inside SUM.
        assert.ok(pillsSql.startsWith('SELECT COUNT(*) AS [total], SUM([f].[p0]) AS [p0], SUM([f].[p1]) AS [p1], SUM([f].[p2]) AS [p2] FROM (SELECT 1 AS [live], '), pillsSql);
        assert.match(pillsSql, /CASE WHEN EXISTS \(SELECT 1 FROM \[dbo\]\.\[Timer\].*?\) THEN 1 ELSE 0 END AS \[p1\]/);
        // A pill without a condition counts nothing.
        assert.match(pillsSql, /CASE WHEN 1 = 0 THEN 1 ELSE 0 END AS \[p2\]/);
        assert.equal(summary.total, 3);
        assert.deepEqual(summary.pills, { active: 2, late: 1, gone: 0 });
    });

    it('counts an empty list and a list without pills', async () => {
        pillRow = { total: 0, p0: null };
        assert.deepEqual((await queries(['active']).summary({}, user)).pills, { active: 0 });
        pillRow = { total: 4 };
        const none = await queries([]).summary({}, user);
        assert.equal(none.total, 4);
        assert.deepEqual(none.pills, {});
        assert.doesNotMatch(pillsSql, /SUM\(/);
    });
});
