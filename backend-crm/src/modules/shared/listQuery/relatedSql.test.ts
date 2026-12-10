import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '../../../generated/prisma/client.js';
import type { ConditionGroup } from '../../conditions/core/conditions.js';
import { compileConditionTree, conditionTreeProblems } from './conditionSql.js';
import { booleanField, col, numberField, optionsField, textField, type CriteriaContext, type SqlFilterField } from './criteriaSql.js';
import { bindLink, linkedScalar, relatedFilterField, relatedKey, splitRelatedKey, type RelatedLink, type RelatedSource } from './relatedSql.js';

/** RPT-06 (Jira CRM-399): a linked record's fields as conditions, groupings and sort keys of another module's query. */

const ctx: CriteriaContext = { today: '2026-11-28', timeZone: 'Asia/Kolkata' };

// Organizations as the far side of a link. Their alias is the opportunities' too (`o`), on purpose.
const organizationFields = [
    textField('billingCity', { scalar: col('o', 'billingCity') }),
    optionsField('customerType', { scalar: col('o', 'customerType') }),
    numberField('employees', col('o', 'employees')),
    booleanField('activeAmc', Prisma.sql`ISNULL(${col('o', 'activeAmc')}, 0) = 1`),
];
const source: RelatedSource = {
    from: Prisma.raw('[dbo].[Organization] AS [o]'),
    alias: 'o',
    scope: Prisma.sql`${col('o', 'isDeleted')} = 0 AND (${col('o', 'assignedTo')} IN (${'asha'}) OR ${col('o', 'createdBy')} IN (${'asha'}))`,
    fields: new Map(organizationFields.map((f) => [f.key, f])),
    labels: new Map([['billingCity', 'Billing City']]),
    groupExpr: ({ fieldKey }) => (fieldKey === 'billingCity' ? Prisma.sql`ISNULL(CAST(${col('o', 'billingCity')} AS NVARCHAR(400)), '')` : null),
    sortExpr: (sortBy) => (sortBy === 'billingCity' ? col('o', 'billingCity') : null),
    amountExpr: () => null,
    linkId: () => null,
    column: () => null,
};
const link: RelatedLink = { key: 'organizationName', label: 'Organization', idKey: 'organizationId', source };
const opportunity = { alias: 'o', columns: new Set(['id', 'organizationId', 'customDataJson']), customDataColumn: 'customDataJson' };
const bound = bindLink(opportunity, link)!;

const fields = new Map<string, SqlFilterField>([textField('opportunityName', { scalar: col('o', 'opportunityName') })].map((f) => [f.key, f]));
for (const [key, field] of source.fields) fields.set(relatedKey(link.key, key), relatedFilterField(relatedKey(link.key, key), bound, field));

const all = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'all', conditions });
const flat = (sql: Prisma.Sql | null) => sql?.sql.replace(/\s+/g, ' ') ?? '';
const text = (tree: ConditionGroup) => flat(compileConditionTree(tree, fields, ctx));
const SEMI_JOIN = '[o].[organizationId] IN (SELECT [o].[id] FROM [dbo].[Organization] AS [o] WHERE ([o].[isDeleted] = 0 AND ([o].[assignedTo] IN (?) OR [o].[createdBy] IN (?))) AND (';

describe('related keys', () => {
    it('name a link and the linked module’s own key', () => {
        assert.equal(relatedKey('organizationName', 'billingCity'), 'rel.organizationName.billingCity');
        assert.deepEqual(splitRelatedKey('rel.organizationName.billingCity'), { link: 'organizationName', key: 'billingCity' });
        // A linked module's key may hold dots itself (an admin-created field's column, a record column).
        assert.deepEqual(splitRelatedKey('rel.contact.customFields.region'), { link: 'contact', key: 'customFields.region' });
        assert.deepEqual(splitRelatedKey('rel.contact.record.number'), { link: 'contact', key: 'record.number' });
    });

    it('are nothing else', () => {
        for (const key of ['billingCity', 'customFields.rel', 'rel.', 'rel.organizationName', 'rel.organizationName.', 'rel..billingCity']) assert.equal(splitRelatedKey(key), null, key);
    });
});

describe('bindLink', () => {
    it('reads the linked id from the column, or from a custom Record link value', () => {
        assert.equal(flat(bound.id), '[o].[organizationId]');
        const custom = bindLink(opportunity, { ...link, key: 'reseller', idKey: 'id', inValue: true })!;
        assert.match(flat(custom.id), /^JSON_VALUE\(CASE WHEN ISJSON\(.*\[o\]\.\[customDataJson\].*\) = 1 THEN .* END, '\$\.id'\)$/);
        assert.ok(custom.id.values.includes('reseller'));
    });

    it('is null when the table has no such column', () => {
        assert.equal(bindLink({ ...opportunity, columns: new Set(['id']) }, link), null);
    });
});

describe('relatedFilterField', () => {
    it('tests the linked record inside a subquery, the outer id outside it', () => {
        const sql = text(all({ field: 'rel.organizationName.billingCity', op: 'contains', value: 'Pune' }));
        assert.ok(sql.startsWith(`(${SEMI_JOIN}`), sql);
        assert.match(sql, /\[o\]\.\[billingCity\] LIKE \?/);
    });

    it('keeps only linked records the reader may view', () => {
        const compiled = compileConditionTree(all({ field: 'rel.organizationName.customerType', op: 'in', values: ['Partner'] }), fields, ctx)!;
        assert.deepEqual(compiled.values.slice(0, 2), ['asha', 'asha']);
    });

    it('a negation also keeps records that link to nothing', () => {
        const cases: ConditionGroup['conditions'] = [
            { field: 'rel.organizationName.customerType', op: 'not_in', values: ['Partner'] },
            { field: 'rel.organizationName.billingCity', op: 'not_contains', value: 'Pune' },
            { field: 'rel.organizationName.billingCity', op: 'not_equals', value: 'Pune' },
            { field: 'rel.organizationName.billingCity', op: 'empty' },
        ];
        for (const rule of cases) {
            const sql = text(all(rule));
            assert.ok(sql.startsWith(`((CASE WHEN ${SEMI_JOIN}`), sql);
            assert.ok(sql.endsWith('THEN 1 ELSE 0 END = 0))'), sql);
            // The subquery holds the positive test, not a negation of its own.
            assert.doesNotMatch(sql.slice(SEMI_JOIN.length + 12, -24), /CASE WHEN/, sql);
        }
    });

    it('"is empty" is the opposite of "is not empty"', () => {
        const filled = text(all({ field: 'rel.organizationName.billingCity', op: 'not_empty' }));
        const empty = text(all({ field: 'rel.organizationName.billingCity', op: 'empty' }));
        assert.equal(empty, `((CASE WHEN ${filled.slice(1, -1)} THEN 1 ELSE 0 END = 0))`);
    });

    it('keeps the kind and the limits of the linked field', () => {
        assert.equal(fields.get('rel.organizationName.employees')!.kind, 'number');
        // A number field can't test "contains": the related field can't either, and a save is told so.
        assert.equal(fields.get('rel.organizationName.employees')!.match({ op: 'contains', value: '5' }, ctx), null);
        const problems = conditionTreeProblems(all({ field: 'rel.organizationName.billingCity', op: 'contains' }), fields, ctx, new Map([['rel.organizationName.billingCity', 'Organization › Billing City']]));
        assert.equal(problems.length, 1);
        assert.match(problems[0].message, /Organization › Billing City/);
    });

    it('mixes with the module’s own fields in one tree', () => {
        const sql = text({
            match: 'any',
            conditions: [
                { field: 'opportunityName', op: 'contains', value: 'AMC' },
                all({ field: 'rel.organizationName.billingCity', op: 'equals', value: 'Pune' }, { field: 'rel.organizationName.activeAmc', op: 'is', value: 'yes' }),
            ],
        });
        assert.match(sql, /^\(\[o\]\.\[opportunityName\] LIKE \?\) OR \(\(.* IN \(SELECT .*\) AND \(.* IN \(SELECT .*\)\)$/);
    });

    it('a field of a link the query does not follow matches nothing', () => {
        assert.equal(text(all({ field: 'rel.contact.mobile', op: 'contains', value: '98' })), '(1 = 0)');
    });
});

describe('linkedScalar', () => {
    it('reads the value through a derived table, so the outer id is never the inner alias', () => {
        const sql = flat(linkedScalar(bound, source.groupExpr({ fieldKey: 'billingCity' }, 330)!));
        assert.equal(
            sql,
            "(SELECT [rel].[v] FROM (SELECT [o].[id] AS [id], ISNULL(CAST([o].[billingCity] AS NVARCHAR(400)), '') AS [v] FROM [dbo].[Organization] AS [o] WHERE ([o].[isDeleted] = 0 AND ([o].[assignedTo] IN (?) OR [o].[createdBy] IN (?)))) AS [rel] WHERE [rel].[id] = [o].[organizationId])",
        );
    });

    it('compares an id read from JSON in the database’s collation', () => {
        const custom = bindLink(opportunity, { ...link, key: 'reseller', idKey: 'id', inValue: true })!;
        assert.match(flat(linkedScalar(custom, col('o', 'billingCity'))), /WHERE \[rel\]\.\[id\] COLLATE DATABASE_DEFAULT = JSON_VALUE\(.*\) COLLATE DATABASE_DEFAULT\)$/);
        const where = flat(relatedFilterField('x', custom, source.fields.get('billingCity')!).match({ op: 'equals', value: 'Pune' }, ctx));
        assert.match(where, /^JSON_VALUE\(.*\) COLLATE DATABASE_DEFAULT IN \(SELECT \[o\]\.\[id\] COLLATE DATABASE_DEFAULT FROM /);
    });
});
