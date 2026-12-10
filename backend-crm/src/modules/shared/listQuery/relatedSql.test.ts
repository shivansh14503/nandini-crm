import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '../../../generated/prisma/client.js';
import type { ConditionGroup } from '../../conditions/core/conditions.js';
import { compileConditionTree, conditionTreeProblems } from './conditionSql.js';
import { booleanField, col, numberField, optionsField, textField, type CriteriaContext, type SqlFilterField } from './criteriaSql.js';
import { linkIdSql, linkPlan, parentPath, pathAndAncestors, relatedFilterField, relatedKey, splitRelatedKey, type RelatedLink, type RelatedSource } from './relatedSql.js';

/** RPT-06 (Jira CRM-399) and CRM-406: related records' fields as conditions, groupings, totals and sort keys of another module's query. */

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
// Quotations point to an opportunity; contacts to an organization; activities to a record of any module.
const quotations: RelatedSource = {
    ...source,
    from: Prisma.raw('[dbo].[Quotation] AS [q]'),
    alias: 'q',
    scope: Prisma.sql`${col('q', 'isDeleted')} = 0`,
    fields: new Map([optionsField('status', { scalar: col('q', 'status') })].map((f) => [f.key, f])),
    amountExpr: (key) => (key === 'builtin.grandTotal' ? col('q', 'grandTotal') : null),
    sortExpr: (sortBy) => (sortBy === 'subject' ? col('q', 'subject') : null),
    linkId: (link) => (link.idKey === 'opportunityId' ? col('q', 'opportunityId') : null),
};
const contacts: RelatedSource = {
    ...source,
    from: Prisma.raw('[dbo].[Contact] AS [c]'),
    alias: 'c',
    scope: Prisma.sql`${col('c', 'isDeleted')} = 0`,
    fields: new Map([textField('mobile', { scalar: col('c', 'mobile') })].map((f) => [f.key, f])),
    linkId: (link) => (link.idKey === 'organizationId' ? col('c', 'organizationId') : null),
};
const activities: RelatedSource = {
    ...source,
    from: Prisma.raw('[dbo].[Activity] AS [a]'),
    alias: 'a',
    scope: Prisma.sql`${col('a', 'isDeleted')} = 0`,
    fields: new Map([optionsField('status', { scalar: col('a', 'status') })].map((f) => [f.key, f])),
    linkId: (link) => (link.idKey === 'relatedId' ? col('a', 'relatedId') : null),
    column: (name) => (name === 'relatedModule' ? col('a', 'relatedModule') : null),
};
const organizations: RelatedSource = { ...source, linkId: () => null };
const ORG = 'organizationName';
const QUOTES = 'quotations:opportunityId';
const ORG_CONTACTS = 'organizationName>contacts:organizationName';
const ACTIVITIES = 'activities:relatedTo';
const links: RelatedLink[] = [
    { key: ORG, parent: null, label: 'Organization', many: false, link: { key: 'organizationName', idKey: 'organizationId' }, source: organizations },
    { key: QUOTES, parent: null, label: 'Quotations', many: true, link: { key: 'opportunityId', idKey: 'opportunityId' }, source: quotations },
    { key: ACTIVITIES, parent: null, label: 'Activities', many: true, link: { key: 'relatedTo', idKey: 'relatedId', moduleKey: 'relatedModule', module: 'opportunities' }, source: activities },
    { key: ORG_CONTACTS, parent: ORG, label: 'Organization › Contacts', many: true, link: { key: 'organizationName', idKey: 'organizationId' }, source: contacts },
];
const opportunity = { alias: 'o', columns: new Set(['id', 'organizationId', 'customDataJson']), customDataColumn: 'customDataJson' };

const fieldsOf = (plan: ReturnType<typeof linkPlan>) => {
    const fields = new Map<string, SqlFilterField>([textField('opportunityName', { scalar: col('o', 'opportunityName') })].map((f) => [f.key, f]));
    for (const link of plan.links.values()) for (const [key, field] of link.source.fields) fields.set(relatedKey(link.key, key), relatedFilterField(relatedKey(link.key, key), plan, link.key, field));
    return fields;
};
const all = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'all', conditions });
const flat = (sql: Prisma.Sql | null) => sql?.sql.replace(/\s+/g, ' ').trim() ?? '';
const SCOPE = '([o].[isDeleted] = 0 AND ([o].[assignedTo] IN (?) OR [o].[createdBy] IN (?)))';

describe('related keys', () => {
    it('name a path and the far module’s own key', () => {
        assert.equal(relatedKey('organizationName', 'billingCity'), 'rel.organizationName.billingCity');
        assert.deepEqual(splitRelatedKey('rel.organizationName.billingCity'), { link: 'organizationName', key: 'billingCity' });
        // A far module's key may hold dots itself (an admin-created field's column, a record column, a built-in total).
        assert.deepEqual(splitRelatedKey('rel.contact.customFields.region'), { link: 'contact', key: 'customFields.region' });
        assert.deepEqual(splitRelatedKey('rel.contact.record.number'), { link: 'contact', key: 'record.number' });
        assert.deepEqual(splitRelatedKey(`rel.${QUOTES}.builtin.grandTotal`), { link: QUOTES, key: 'builtin.grandTotal' });
        assert.deepEqual(splitRelatedKey(`rel.${ORG_CONTACTS}.mobile`), { link: ORG_CONTACTS, key: 'mobile' });
    });

    it('are nothing else', () => {
        for (const key of ['billingCity', 'customFields.rel', 'rel.', 'rel.organizationName', 'rel.organizationName.', 'rel..billingCity']) assert.equal(splitRelatedKey(key), null, key);
    });

    it('a path hangs from the path without its last link', () => {
        assert.equal(parentPath(ORG), null);
        assert.equal(parentPath(ORG_CONTACTS), ORG);
        assert.deepEqual(pathAndAncestors('a>b:c>d'), ['a', 'a>b:c', 'a>b:c>d']);
    });
});

describe('linkIdSql', () => {
    it('reads the linked id from the column, or from a custom Record link value', () => {
        assert.equal(flat(linkIdSql(opportunity, { key: 'organizationName', idKey: 'organizationId' })), '[o].[organizationId]');
        const custom = linkIdSql(opportunity, { key: 'reseller', idKey: 'id', inValue: true })!;
        assert.match(flat(custom), /^JSON_VALUE\(CASE WHEN ISJSON\(.*\[o\]\.\[customDataJson\].*\) = 1 THEN .* END, '\$\.id'\)$/);
        assert.ok(custom.values.includes('reseller'));
    });

    it('is null when the table has no such column', () => {
        assert.equal(linkIdSql({ ...opportunity, columns: new Set(['id']) }, { key: 'organizationName', idKey: 'organizationId' }), null);
    });
});

describe('linkPlan', () => {
    it('leaves out a path whose link column is gone, and every path that hangs from it', () => {
        const plan = linkPlan({ ...opportunity, columns: new Set(['id', 'customDataJson']) }, links, [ORG_CONTACTS]);
        assert.deepEqual([...plan.links.keys()], [QUOTES, ACTIVITIES]);
        assert.deepEqual(plan.shown, []);
        const noModuleColumn = linkPlan(opportunity, [{ ...links[2], source: { ...activities, column: () => null } }]);
        assert.equal(noModuleColumn.links.size, 0);
    });

    it('without shown paths joins nothing', () => {
        const plan = linkPlan(opportunity, links);
        assert.equal(flat(plan.joins()), '');
        assert.deepEqual(plan.ids(), []);
        assert.equal(plan.value(ORG, col('o', 'billingCity')), null);
    });

    it('joins a shown path as a table of its own, with the values asked of it', () => {
        const plan = linkPlan(opportunity, links, [ORG]);
        const city = plan.value(ORG, source.groupExpr({ fieldKey: 'billingCity' }, 330)!);
        assert.equal(flat(city), '[j0].[v0]');
        assert.equal(
            flat(plan.joins()),
            `LEFT JOIN (SELECT [o].[id] AS [id], ISNULL(CAST([o].[billingCity] AS NVARCHAR(400)), '') AS [v0] FROM [dbo].[Organization] AS [o] WHERE (${SCOPE.slice(1, -1)})) AS [j0] ON [j0].[id] = [o].[organizationId]`,
        );
        assert.deepEqual(plan.ids().map(flat), ['[j0].[id]']);
    });

    it('joins the many records that point here by the id they hold', () => {
        const plan = linkPlan(opportunity, links, [QUOTES]);
        assert.equal(flat(plan.value(QUOTES, quotations.amountExpr('builtin.grandTotal')!)), '[j0].[v0]');
        assert.equal(flat(plan.joins()), 'LEFT JOIN (SELECT [q].[id] AS [id], [q].[opportunityId] AS [k], [q].[grandTotal] AS [v0] FROM [dbo].[Quotation] AS [q] WHERE ([q].[isDeleted] = 0)) AS [j0] ON [j0].[k] = [o].[id]');
    });

    it('a link that may point to several modules joins only the records pointing to this one', () => {
        const plan = linkPlan(opportunity, links, [ACTIVITIES]);
        const joins = plan.joins();
        assert.match(flat(joins), /WHERE \(\[a\]\.\[isDeleted\] = 0\) AND \[a\]\.\[relatedModule\] = \?\) AS \[j0\] ON \[j0\]\.\[k\] = \[o\]\.\[id\]$/);
        assert.deepEqual(joins.values, ['opportunities']);
    });

    it('a shown path brings the paths it hangs from, each joined to its parent’s table', () => {
        const plan = linkPlan(opportunity, links, [ORG_CONTACTS]);
        assert.deepEqual(plan.shown, [ORG, ORG_CONTACTS]);
        assert.equal(
            flat(plan.joins()),
            `LEFT JOIN (SELECT [o].[id] AS [id] FROM [dbo].[Organization] AS [o] WHERE ${SCOPE}) AS [j0] ON [j0].[id] = [o].[organizationId] ` +
                'LEFT JOIN (SELECT [c].[id] AS [id], [c].[organizationId] AS [k] FROM [dbo].[Contact] AS [c] WHERE ([c].[isDeleted] = 0)) AS [j1] ON [j1].[k] = [j0].[id]',
        );
    });

    it('a record a parent points to is met by the id the parent’s table hands out', () => {
        // Quotations › Organization: the quotation's own organization.
        const quoted: RelatedSource = { ...quotations, linkId: (link) => col('q', link.idKey) };
        const nested: RelatedLink[] = [{ ...links[1], source: quoted }, { key: `${QUOTES}>organizationName`, parent: QUOTES, label: 'Quotations › Organization', many: false, link: { key: 'organizationName', idKey: 'organizationId' }, source: organizations }];
        const plan = linkPlan(opportunity, nested, [`${QUOTES}>organizationName`]);
        assert.match(flat(plan.joins()), /\[q\]\.\[organizationId\] AS \[v0\] FROM \[dbo\]\.\[Quotation\] AS \[q\] .* AS \[j0\] ON \[j0\]\.\[k\] = \[o\]\.\[id\] LEFT JOIN .* AS \[j1\] ON \[j1\]\.\[id\] = \[j0\]\.\[v0\]$/);
    });

    it('compares an id read from JSON in the database’s collation', () => {
        const custom: RelatedLink = { key: 'reseller', parent: null, label: 'Reseller', many: false, link: { key: 'reseller', idKey: 'id', inValue: true }, source: organizations };
        const plan = linkPlan(opportunity, [custom], ['reseller']);
        assert.match(flat(plan.joins()), /ON \[j0\]\.\[id\] COLLATE DATABASE_DEFAULT = JSON_VALUE\(.*\) COLLATE DATABASE_DEFAULT$/);
        const unshown = linkPlan(opportunity, [custom]);
        assert.match(flat(unshown.test('reseller', Prisma.sql`1 = 1`)), /WHERE \[x0\]\.\[id\] COLLATE DATABASE_DEFAULT = JSON_VALUE\(.*\) COLLATE DATABASE_DEFAULT AND \[x0\]\.\[v0\] = 1\)$/);
    });
});

describe('relatedFilterField', () => {
    const fields = fieldsOf(linkPlan(opportunity, links));
    const text = (tree: ConditionGroup, among = fields) => flat(compileConditionTree(tree, among, ctx));

    it('a path the rows don’t list is tested inside EXISTS, so it never multiplies the rows', () => {
        const sql = text(all({ field: 'rel.organizationName.billingCity', op: 'contains', value: 'Pune' }));
        assert.match(sql, /^\(EXISTS \(SELECT 1 FROM \(SELECT \[o\]\.\[id\] AS \[id\], CASE WHEN \[o\]\.\[billingCity\] LIKE \? .*THEN 1 ELSE 0 END AS \[v0\] FROM \[dbo\]\.\[Organization\] AS \[o\] WHERE .*\) AS \[x\d+\] WHERE \[x\d+\]\.\[id\] = \[o\]\.\[organizationId\] AND \[x\d+\]\.\[v0\] = 1\)\)$/);
    });

    it('keeps only related records the reader may view', () => {
        const compiled = compileConditionTree(all({ field: 'rel.organizationName.customerType', op: 'in', values: ['Partner'] }), fields, ctx)!;
        assert.deepEqual(compiled.values.slice(-2), ['asha', 'asha']);
    });

    it('some record of a many path passes: "has a quotation that is Sent"', () => {
        const sql = text(all({ field: `rel.${QUOTES}.status`, op: 'in', values: ['Sent'] }));
        assert.match(sql, /^\(EXISTS \(SELECT 1 FROM \(SELECT \[q\]\.\[id\] AS \[id\], \[q\]\.\[opportunityId\] AS \[k\], CASE WHEN .* END AS \[v0\] FROM \[dbo\]\.\[Quotation\] AS \[q\] WHERE \(\[q\]\.\[isDeleted\] = 0\)\) AS \[x\d+\] WHERE \[x\d+\]\.\[k\] = \[o\]\.\[id\] AND \[x\d+\]\.\[v0\] = 1\)\)$/);
    });

    it('a path several links away is one chain of tables inside EXISTS', () => {
        const sql = text(all({ field: `rel.${ORG_CONTACTS}.mobile`, op: 'contains', value: '98' }));
        assert.match(sql, /^\(EXISTS \(SELECT 1 FROM \(SELECT \[o\]\.\[id\] AS \[id\] FROM \[dbo\]\.\[Organization\] AS \[o\] WHERE .*\) AS \[(x\d+)\] INNER JOIN \(SELECT \[c\]\.\[id\] AS \[id\], \[c\]\.\[organizationId\] AS \[k\], CASE WHEN .* END AS \[v0\] FROM \[dbo\]\.\[Contact\] AS \[c\] WHERE .*\) AS \[(x\d+)\] ON \[\2\]\.\[k\] = \[\1\]\.\[id\] WHERE \[\1\]\.\[id\] = \[o\]\.\[organizationId\] AND \[\2\]\.\[v0\] = 1\)\)$/);
    });

    it('a path the rows list is tested on the row’s own record', () => {
        const plan = linkPlan(opportunity, links, [QUOTES]);
        const shown = fieldsOf(plan);
        assert.equal(text(all({ field: `rel.${QUOTES}.status`, op: 'in', values: ['Sent'] }), shown), '(ISNULL([j0].[v0], 0) = 1)');
        // A path hanging from a shown one starts its EXISTS at that table.
        const deeper = linkPlan(opportunity, links, [ORG]);
        assert.match(text(all({ field: `rel.${ORG_CONTACTS}.mobile`, op: 'contains', value: '98' }), fieldsOf(deeper)), /AS \[x\d+\] WHERE \[x\d+\]\.\[k\] = \[j0\]\.\[id\] AND \[x\d+\]\.\[v0\] = 1\)\)$/);
        assert.match(flat(plan.joins()), /CASE WHEN .* THEN 1 ELSE 0 END AS \[v0\] FROM \[dbo\]\.\[Quotation\]/);
    });

    it('a negation also keeps rows with no related record', () => {
        const cases: ConditionGroup['conditions'] = [
            { field: 'rel.organizationName.customerType', op: 'not_in', values: ['Partner'] },
            { field: 'rel.organizationName.billingCity', op: 'not_contains', value: 'Pune' },
            { field: 'rel.organizationName.billingCity', op: 'not_equals', value: 'Pune' },
            { field: 'rel.organizationName.billingCity', op: 'empty' },
        ];
        for (const rule of cases) {
            const sql = text(all(rule));
            assert.ok(sql.startsWith('((CASE WHEN EXISTS (SELECT 1 FROM '), sql);
            assert.ok(sql.endsWith('THEN 1 ELSE 0 END = 0))'), sql);
        }
        const shown = fieldsOf(linkPlan(opportunity, links, [QUOTES]));
        assert.equal(text(all({ field: `rel.${QUOTES}.status`, op: 'not_in', values: ['Sent'] }), shown), '((CASE WHEN ISNULL([j0].[v0], 0) = 1 THEN 1 ELSE 0 END = 0))');
    });

    it('keeps the kind and the limits of the far field', () => {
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
        assert.match(sql, /^\(\[o\]\.\[opportunityName\] LIKE \?\) OR \(\(EXISTS \(SELECT .*\) AND \(EXISTS \(SELECT .*\)\)$/);
    });

    it('a field of a path the query does not follow matches nothing', () => {
        assert.equal(text(all({ field: 'rel.contact.mobile', op: 'contains', value: '98' })), '(1 = 0)');
    });
});
