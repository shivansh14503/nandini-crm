import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '../../../generated/prisma/client.js';
import type { ConditionGroup } from '../../conditions/core/conditions.js';
import { childKey, childTotalSql, splitChildKey, type ChildTotal } from './childSql.js';
import { compileConditionTree } from './conditionSql.js';
import { col, numberField, optionsField, type CriteriaContext, type SqlFilterField } from './criteriaSql.js';
import { linkIdSql, type RelatedSource } from './relatedSql.js';

/** RPT-08 (Jira CRM-401): totals of the records that link to a record, as one value per record of another module's query. */

const ctx: CriteriaContext = { today: '2026-12-10', timeZone: 'Asia/Kolkata' };

// Opportunities as the child records of organizations. Their alias is the organizations' too (`o`), on purpose.
const OPPORTUNITY = { alias: 'o', columns: new Set(['id', 'organizationId', 'salesStage', 'amount', 'customDataJson']), customDataColumn: 'customDataJson' };
const opportunities: RelatedSource = {
    from: Prisma.raw('[dbo].[Opportunity] AS [o]'),
    alias: 'o',
    scope: Prisma.sql`${col('o', 'isDeleted')} = 0 AND ${col('o', 'assignedTo')} IN (${'asha'})`,
    fields: new Map<string, SqlFilterField>([optionsField('salesStage', { scalar: col('o', 'salesStage') })].map((f) => [f.key, f])),
    labels: new Map([['salesStage', 'Sales Stage']]),
    groupExpr: () => null,
    sortExpr: () => null,
    amountExpr: (key) => (key === 'amount' ? col('o', 'amount') : null),
    linkId: (link) => linkIdSql(OPPORTUNITY, link),
    column: (name) => (OPPORTUNITY.columns.has(name) ? col('o', name) : null),
};
const ACTIVITY = { alias: 'a', columns: new Set(['id', 'relatedId', 'relatedModule', 'customDataJson']), customDataColumn: 'customDataJson' };
const activities: RelatedSource = {
    ...opportunities,
    from: Prisma.raw('[dbo].[Activity] AS [a]'),
    alias: 'a',
    scope: Prisma.sql`${col('a', 'isDeleted')} = 0`,
    fields: new Map(),
    linkId: (link) => linkIdSql(ACTIVITY, link),
    column: (name) => (ACTIVITY.columns.has(name) ? col('a', name) : null),
};

const total = (over: Partial<ChildTotal> = {}): ChildTotal => ({
    id: 'open',
    label: 'Open opportunities',
    fn: 'count',
    conditions: null,
    link: { key: 'organizationName', idKey: 'organizationId' },
    source: opportunities,
    ...over,
});
const OUTER = col('o', 'id');
const flat = (sql: Prisma.Sql | null) => sql?.sql.replace(/\s+/g, ' ') ?? '';
const open: ConditionGroup = { match: 'all', conditions: [{ field: 'salesStage', op: 'not_in', values: ['Closed Won', 'Closed Lost'] }] };

describe('child keys', () => {
    it('name a total of the report', () => {
        assert.equal(childKey('t1'), 'child.t1');
        assert.equal(splitChildKey('child.t1'), 't1');
    });

    it('are nothing else', () => {
        for (const key of ['t1', 'child.', 'rel.organizationName.billingCity', 'customFields.child']) assert.equal(splitChildKey(key), null, key);
    });
});

describe('childTotalSql', () => {
    it('counts the child records the reader may view, the outer id outside the derived table', () => {
        assert.equal(
            flat(childTotalSql(total(), OUTER, ctx)),
            '(SELECT COUNT(*) FROM (SELECT [o].[organizationId] AS [k], 1 AS [v] FROM [dbo].[Opportunity] AS [o] WHERE ([o].[isDeleted] = 0 AND [o].[assignedTo] IN (?))) AS [ch] WHERE [ch].[k] = [o].[id])',
        );
    });

    it('keeps only the child records the total’s own conditions keep', () => {
        const sql = childTotalSql(total({ conditions: open }), OUTER, ctx)!;
        const kept = flat(compileConditionTree(open, opportunities.fields, ctx));
        assert.ok(flat(sql).includes(`IN (?)) AND (${kept})) AS [ch] WHERE [ch].[k] = [o].[id])`), flat(sql));
        assert.ok(sql.values.includes('asha'));
    });

    it('adds up a number field: a sum of none is 0, an average, lowest or highest of none is empty', () => {
        const sum = flat(childTotalSql(total({ fn: 'sum', fieldKey: 'amount' }), OUTER, ctx));
        assert.ok(sum.startsWith('(SELECT ISNULL(SUM([ch].[v]), 0) FROM (SELECT [o].[organizationId] AS [k], TRY_CONVERT(DECIMAL(19, 4),'), sum);
        assert.match(sum, /\[o\]\.\[amount\]/);
        for (const fn of ['avg', 'min', 'max'] as const) {
            const sql = flat(childTotalSql(total({ fn, fieldKey: 'amount' }), OUTER, ctx));
            assert.ok(sql.startsWith(`(SELECT ${fn.toUpperCase()}([ch].[v]) FROM (`), sql);
        }
    });

    it('reads a link that can point to several modules only where it points to this one', () => {
        const sql = childTotalSql(total({ source: activities, link: { key: 'relatedTo', idKey: 'relatedId', moduleKey: 'relatedModule', module: 'organizations' } }), OUTER, ctx)!;
        assert.equal(
            flat(sql),
            '(SELECT COUNT(*) FROM (SELECT [a].[relatedId] AS [k], 1 AS [v] FROM [dbo].[Activity] AS [a] WHERE ([a].[isDeleted] = 0) AND [a].[relatedModule] = ?) AS [ch] WHERE [ch].[k] = [o].[id])',
        );
        assert.deepEqual(sql.values, ['organizations']);
    });

    it('compares an id kept inside a custom Record link value in the database’s collation', () => {
        const sql = flat(childTotalSql(total({ link: { key: 'reseller', idKey: 'id', inValue: true } }), OUTER, ctx));
        assert.match(sql, /SELECT JSON_VALUE\(.*'\$\.id'\) AS \[k\]/);
        assert.ok(sql.endsWith('AS [ch] WHERE [ch].[k] COLLATE DATABASE_DEFAULT = [o].[id] COLLATE DATABASE_DEFAULT)'), sql);
    });

    it('is nothing when the child can’t be read as asked', () => {
        assert.equal(childTotalSql(total({ link: { key: 'gone', idKey: 'goneId' } }), OUTER, ctx), null);
        assert.equal(childTotalSql(total({ fn: 'sum', fieldKey: 'gone' }), OUTER, ctx), null);
        assert.equal(childTotalSql(total({ fn: 'sum' }), OUTER, ctx), null);
        assert.equal(childTotalSql(total({ link: { key: 'relatedTo', idKey: 'organizationId', moduleKey: 'relatedModule', module: 'organizations' } }), OUTER, ctx), null);
    });

    it('tests as a number field of the outer module', () => {
        const value = childTotalSql(total(), OUTER, ctx)!;
        const fields = new Map([[childKey('open'), numberField(childKey('open'), value)]]);
        const none = flat(compileConditionTree({ match: 'all', conditions: [{ field: 'child.open', op: 'equals', value: '0' }] }, fields, ctx));
        assert.match(none, /^\(TRY_CONVERT\(DECIMAL\(19, 4\), .*\(SELECT COUNT\(\*\) FROM .* AS \[ch\] WHERE \[ch\]\.\[k\] = \[o\]\.\[id\]\).* = \?\)$/);
    });
});
