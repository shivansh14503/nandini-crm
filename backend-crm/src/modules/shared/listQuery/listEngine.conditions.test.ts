import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { ConditionRule } from '../../conditions/core/conditions.js';
import { formConfigService } from '../../form-configs/formConfig.service.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { dateField, optionsField } from './criteriaSql.js';
import { createListQueries } from './listEngine.js';
import type { ModuleTableShape } from './listQuery.js';

/** Which records a condition keeps, for callers that count or list them another way: `conditionIds`, and the rows of given `ids`. */

const SHAPE: ModuleTableShape = { alias: 'o', columns: new Set(['id', 'status', 'createdAt', 'assignedTo', 'createdBy']), dayColumns: new Set(), bitColumns: new Set(), customDataColumn: 'customDataJson', customValueEntity: null };
const queries = createListQueries<{ id: string }>({
    permissionModule: 'opportunities',
    table: '[dbo].[Opportunity]',
    shape: SHAPE,
    pills: [],
    defaultGroupBy: 'status',
    searchSql: () => null,
    extendFields: (fields) => {
        fields.set('status', optionsField('status', { scalar: Prisma.raw('[o].[status]') }));
        fields.set('createdAt', dateField('createdAt', Prisma.raw('[o].[createdAt]'), 'timestamp'));
    },
    rowsByIds: async (ids) => ids.map((id) => ({ id })),
});
const user: AuthUser = { id: 7, username: 'palak', role: 'Own' };
const open: ConditionRule = { field: 'status', op: 'in', values: ['Open'] };
const december: ConditionRule = { field: 'createdAt', op: 'between', value: '2026-12-01', value2: '2026-12-31' };

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
const stub = (name: string, fake: unknown) => {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
};
let asked: { text: string; values: unknown[] }[] = [];

beforeEach(() => {
    asked = [];
    setSnapshotForTests([{ name: 'Own', adminPanel: false, permissions: { opportunities: { view: 'own' } } }]);
    mock.method(formConfigService, 'getAllConfigs', async () => ({ fieldsByModule: {}, categories: [] }));
    stub('user', { findMany: async () => [] });
    stub('country', { findMany: async () => [] });
    stub('$queryRaw', async (sql: Prisma.Sql) => {
        asked.push({ text: sql.sql.replace(/\s+/g, ' '), values: [...sql.values] });
        return /COUNT\(\*\)/.test(sql.sql) ? [{ total: 2 }] : [{ id: 'a' }, { id: 'b' }];
    });
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

describe('the ids a condition keeps', () => {
    it('are of live records the user lists that meet the conditions and every test on top', async () => {
        assert.deepEqual(await queries.conditionIds({ conditions: { match: 'all', conditions: [open] }, narrow: [december] }, user), ['a', 'b']);
        const [{ text, values }] = asked;
        assert.match(text, /^SELECT \[o\]\.\[id\] AS \[id\] FROM \[dbo\]\.\[Opportunity\] AS \[o\] WHERE \[o\]\.\[isDeleted\] = 0 AND \(\[o\]\.\[assignedTo\] IN \(\?\) OR \[o\]\.\[createdBy\] IN \(\?\)\) AND \(.*\[o\]\.\[status\].*\) AND \(.*\[o\]\.\[createdAt\] >= \? AND \[o\]\.\[createdAt\] < \?\)+$/);
        assert.deepEqual(values.slice(0, 3), ['palak', 'palak', '["Open"]']);
        assert.equal(values.length, 5);
    });

    it('are none under a test that can’t run, as in a report', async () => {
        await queries.conditionIds({ conditions: { match: 'all', conditions: [{ field: 'gone', op: 'in', values: ['x'] }] } }, user);
        await queries.conditionIds({ conditions: null, narrow: [{ ...december, field: 'status' }] }, user);
        for (const { text } of asked) assert.match(text, /1 = 0/);
    });

    it('can be asked about some records only', async () => {
        await queries.conditionIds({ conditions: { match: 'all', conditions: [open] }, ids: ['a', 'c'] }, user);
        assert.match(asked[0].text, /\[o\]\.\[id\] COLLATE DATABASE_DEFAULT IN \(SELECT .+ FROM OPENJSON\(\?\)/);
        assert.ok(asked[0].values.includes('["a","c"]'));
    });
});

describe('a report’s rows for given records', () => {
    it('are those the user lists, and nothing else', async () => {
        const { data } = await queries.fullPage({ conditions: null, ids: ['a', 'b'], sortOrder: 'asc', page: 1, limit: 2 }, user);
        assert.deepEqual(data.map(({ id }) => id), ['a', 'b']);
        for (const { text, values } of asked) {
            assert.match(text, /\[o\]\.\[createdBy\] IN \(\?\)/);
            assert.ok(values.includes('["a","b"]'), text);
        }
    });
});
