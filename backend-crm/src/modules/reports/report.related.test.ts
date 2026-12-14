import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exportColumnCatalog, formatExportCell, LINKED_RECORDS, readColumnValue, type ExportCellContext } from '../exports/exportColumns.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { columnType, reportCatalog, sortKeyOf } from './report.catalog.js';
import { chartSummary } from './report.chart.js';
import { reportDefinitionSchema } from './report.definition.js';
import { LINKED_IDS } from '../shared/listQuery/relatedSql.js';
import { pathsShown, pathsUsed, reportHops, reportLinkGraph, resolvePaths } from './report.paths.js';
import { attachLinkedRecords, relatedColumn, reportLinks } from './report.related.js';
import { summaryColumns } from './report.run.js';
import { unknownDefinitionKeys } from './report.service.js';

/** RPT-06 (Jira CRM-399) and CRM-406: the links a module's reports follow, the paths they make, and the related records' fields as report fields. */

const field = (module: string, fieldKey: string, label: string, extra: Partial<FormFieldDefinitionDto> = {}): FormFieldDefinitionDto =>
    ({
        id: `${module}.${fieldKey}`,
        module,
        fieldKey,
        label,
        fieldType: 'text',
        tabKey: 'overview',
        tabLabel: null,
        sectionKey: 's',
        sectionLabel: '',
        sortOrder: 0,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        recordLink: null,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        ...extra,
    }) as FormFieldDefinitionDto;

const ORGANIZATION = { idKey: 'organizationId', module: 'organizations' } as const;

const configs = {
    categories: [{ key: 'customer_type', options: [{ value: 'P', label: 'Partner', sortOrder: 10 }] }],
    fieldsByModule: {
        opportunities: [
            field('opportunities', 'opportunityName', 'Opportunity Name'),
            field('opportunities', 'organizationName', 'Organization Name', { fieldType: 'lookup', recordLink: ORGANIZATION }),
            field('opportunities', 'contact', 'Contact', { fieldType: 'lookup', recordLink: { idKey: 'contactId', module: 'contacts' } }),
            field('opportunities', 'reseller', 'Reseller', { fieldType: 'recordlink', isSystem: false, recordLink: { idKey: 'id', module: 'organizations', inValue: true } }),
            field('opportunities', 'contract_file', 'Contract', { fieldType: 'recordlink', isSystem: false, recordLink: { idKey: 'id', module: 'documents', inValue: true } }),
            field('opportunities', 'hiddenLink', 'Old Organization', { isVisibleInForm: false, recordLink: ORGANIZATION }),
        ],
        organizations: [
            field('organizations', 'organizationName', 'Organization Name'),
            field('organizations', 'billingCity', 'Billing City', { tabKey: 'address' }),
            field('organizations', 'customerType', 'Customer Type', { fieldType: 'select', dropdownCategoryKey: 'customer_type' }),
            field('organizations', 'annualRevenue', 'Annual Revenue', { fieldType: 'amount' }),
            field('organizations', 'region', 'Region', { isSystem: false }),
            field('organizations', 'firstOrder', 'First Order', { fieldType: 'date' }),
        ],
        contacts: [field('contacts', 'firstName', 'First Name'), field('contacts', 'mobile', 'Mobile', { fieldType: 'phone' }), field('contacts', 'organizationName', 'Organization Name', { recordLink: ORGANIZATION })],
        quotations: [field('quotations', 'subject', 'Subject'), field('quotations', 'grandTotal', 'Grand Total', { fieldType: 'amount' })],
        activities: [field('activities', 'relatedTo', 'Related To', { recordLink: { idKey: 'relatedId', moduleKey: 'relatedModule' } })],
    },
    moduleTabs: {
        opportunities: [{ key: 'overview', label: 'Overview' }],
        organizations: [
            { key: 'overview', label: 'Overview' },
            { key: 'address', label: 'Address' },
        ],
        contacts: [{ key: 'overview', label: 'Overview' }],
        quotations: [{ key: 'overview', label: 'Overview' }],
    },
    moduleSettings: {},
} as unknown as FormConfigsPayload;

const everyone = () => true;
const links = reportLinks(configs, 'opportunities', everyone);
const QUOTATIONS = 'quotations:opportunityId';
const ORG_CONTACTS = 'organizationName>contacts:organizationName';
const paths = resolvePaths(configs, 'opportunities', ['organizationName', 'contact', 'reseller'], everyone);
const reportColumns = (list = paths) => [...exportColumnCatalog(configs, 'opportunities'), ...list.flatMap((path) => exportColumnCatalog(configs, path.module).map((c) => relatedColumn(path, c)))];

describe('reportLinks', () => {
    it('are the live fields that hold another record’s id, built-in or admin-created', () => {
        assert.deepEqual(links, [
            { key: 'organizationName', label: 'Organization', module: 'organizations', idKey: 'organizationId' },
            { key: 'contact', label: 'Contact', module: 'contacts', idKey: 'contactId' },
            { key: 'reseller', label: 'Reseller', module: 'organizations', idKey: 'id', inValue: true },
        ]);
    });

    it('leave out modules the reader can’t view', () => {
        assert.deepEqual(
            reportLinks(configs, 'opportunities', (module) => module !== 'organizations').map((l) => l.key),
            ['contact'],
        );
    });

    it('leave out links without a fixed module, and modules without any', () => {
        assert.deepEqual(reportLinks(configs, 'activities', everyone), []);
        assert.deepEqual(reportLinks(configs, 'products', everyone), []);
    });

    it('include the links a record keeps in a column with no form field', () => {
        assert.deepEqual(reportLinks(configs, 'quotations', everyone), [{ key: 'opportunityId', label: 'Opportunity', module: 'opportunities', idKey: 'opportunityId' }]);
        assert.deepEqual(
            reportLinks(configs, 'leads', everyone).map((l) => l.label),
            ['Converted Organization', 'Converted Contact', 'Converted Opportunity'],
        );
        assert.deepEqual(reportLinks(configs, 'organizations', everyone), [{ key: 'parentOrganizationId', label: 'Parent Organization', module: 'organizations', idKey: 'parentOrganizationId' }]);
    });

    it('never share a label', () => {
        const custom = (key: string, label: string) => field('contacts', key, label, { isSystem: false, fieldType: 'recordlink', recordLink: { idKey: 'id', module: 'organizations', inValue: true } });
        const twice = {
            ...configs,
            fieldsByModule: { ...configs.fieldsByModule, contacts: [field('contacts', 'organizationName', 'Organization Name', { recordLink: ORGANIZATION }), custom('organization', 'Organization'), custom('organization_2', 'Organization')] },
        } as unknown as FormConfigsPayload;
        assert.deepEqual(
            reportLinks(twice, 'contacts', everyone).map((l) => l.label),
            ['Organization', 'Organization 2', 'Organization 3'],
        );
    });
});

describe('reportHops', () => {
    const hops = reportHops(configs, 'opportunities', everyone);

    it('lead to the records a module points to, then to the modules whose records point to it', () => {
        assert.deepEqual(
            hops.map((h) => [h.hop, h.label, h.module, h.many]),
            [
                ['organizationName', 'Organization', 'organizations', false],
                ['contact', 'Contact', 'contacts', false],
                ['reseller', 'Reseller', 'organizations', false],
                ['leads:convertedOpportunityId', 'Converted Leads', 'leads', true],
                [QUOTATIONS, 'Quotations', 'quotations', true],
                ['activities:relatedTo', 'Activities', 'activities', true],
                ['sub-opportunities:opportunityId', 'Sub-opportunities', 'sub-opportunities', true],
            ],
        );
    });

    it('a sub-opportunity leads to its parent opportunity', () => {
        assert.deepEqual(
            reportHops(configs, 'sub-opportunities', everyone).map((h) => [h.hop, h.label, h.module, h.many]),
            [['opportunityId', 'Opportunity', 'opportunities', false]],
        );
    });

    it('a link that may point to several modules is followed back only from records of this module', () => {
        assert.deepEqual(hops.find((h) => h.module === 'activities')?.link, { key: 'relatedTo', idKey: 'relatedId', moduleKey: 'relatedModule', module: 'opportunities' });
        assert.deepEqual(hops.find((h) => h.hop === QUOTATIONS)?.link, { key: 'opportunityId', idKey: 'opportunityId' });
    });

    it('the graph lists every viewable module’s links to viewable modules', () => {
        const graph = reportLinkGraph(configs, (module) => module !== 'organizations');
        assert.equal(graph.organizations, undefined);
        assert.deepEqual(graph.quotations, [
            { hop: 'opportunityId', label: 'Opportunity', module: 'opportunities', many: false },
            { hop: 'activities:relatedTo', label: 'Activities', module: 'activities', many: true },
        ]);
        assert.ok(!graph.opportunities?.some((h) => h.module === 'organizations'));
    });
});

describe('resolvePaths', () => {
    it('follows links either way, any number of steps, parents first', () => {
        const found = resolvePaths(configs, 'opportunities', [`${ORG_CONTACTS}`, QUOTATIONS], everyone);
        assert.deepEqual(
            found.map((p) => [p.key, p.parent, p.label, p.module, p.many]),
            [
                ['organizationName', null, 'Organization', 'organizations', false],
                [QUOTATIONS, null, 'Quotations', 'quotations', true],
                [ORG_CONTACTS, 'organizationName', 'Organization › Contacts', 'contacts', true],
            ],
        );
    });

    it('drops a path that leads nowhere, is too long, or passes a module the reader can’t view', () => {
        assert.deepEqual(resolvePaths(configs, 'opportunities', ['nothing', 'organizationName>nothing', 'quotations:subject'], everyone).map((p) => p.key), ['organizationName']);
        const loop = ['organizationName', 'opportunities:organizationName', 'organizationName', 'opportunities:organizationName', 'organizationName'].join('>');
        assert.deepEqual(resolvePaths(configs, 'opportunities', [loop], everyone), []);
        assert.equal(resolvePaths(configs, 'opportunities', [loop.slice(0, loop.lastIndexOf('>'))], everyone).length, 4);
        assert.deepEqual(resolvePaths(configs, 'opportunities', [ORG_CONTACTS, 'contact'], (module) => module !== 'organizations').map((p) => p.key), ['contact']);
    });
});

describe('reportCatalog with paths', () => {
    const catalog = reportCatalog(configs, 'opportunities', paths);

    it('lists the paths', () => {
        assert.deepEqual(catalog.related, [
            { key: 'organizationName', parent: null, label: 'Organization', module: 'organizations', many: false },
            { key: 'contact', parent: null, label: 'Contact', module: 'contacts', many: false },
            { key: 'reseller', parent: null, label: 'Reseller', module: 'organizations', many: false },
        ]);
    });

    it('offers the fields of a module several links away under the whole path', () => {
        const nested = reportCatalog(configs, 'opportunities', resolvePaths(configs, 'opportunities', [ORG_CONTACTS, QUOTATIONS], everyone));
        assert.deepEqual(nested.columns.find((c) => c.key === `rel.${ORG_CONTACTS}.mobile`), {
            key: `rel.${ORG_CONTACTS}.mobile`,
            label: 'Organization › Contacts › Mobile',
            group: 'Organization › Contacts › Overview',
            type: 'phone',
            link: ORG_CONTACTS,
        });
        assert.equal(nested.columns.find((c) => c.key === `rel.${QUOTATIONS}.subject`)?.label, 'Quotations › Subject');
        assert.equal(nested.related.find((p) => p.key === ORG_CONTACTS)?.parent, 'organizationName');
    });

    it('offers the linked modules’ columns after the module’s own', () => {
        const city = catalog.columns.find((c) => c.key === 'rel.organizationName.billingCity');
        assert.deepEqual(city, { key: 'rel.organizationName.billingCity', label: 'Organization › Billing City', group: 'Organization › Address', type: 'text', link: 'organizationName' });
        assert.equal(catalog.columns.find((c) => c.key === 'rel.organizationName.customFields.region')?.label, 'Organization › Region');
        assert.equal(catalog.columns.find((c) => c.key === 'rel.reseller.record.number')?.label, 'Reseller › Account Number');
        assert.equal(catalog.columns.find((c) => c.key === 'rel.contact.mobile')?.type, 'phone');
        assert.ok(catalog.columns.findIndex((c) => c.link) > catalog.columns.findIndex((c) => c.key === 'record.updatedBy'));
    });

    it('groups by a linked record’s single-value fields, by its own keys', () => {
        const keys = catalog.groupBy.map((g) => g.key);
        assert.ok(keys.includes('rel.organizationName.customerType'));
        assert.ok(keys.includes('rel.organizationName.region'));
        assert.ok(keys.includes('rel.organizationName.createdAt'));
        assert.equal(catalog.groupBy.find((g) => g.key === 'rel.organizationName.firstOrder')?.type, 'date');
        assert.ok(!keys.includes('rel.contact.mobile'));
    });

    it('totals a related record’s numbers, and a quotation’s line item totals', () => {
        assert.deepEqual(catalog.measures.find((m) => m.key === 'rel.organizationName.annualRevenue'), {
            key: 'rel.organizationName.annualRevenue',
            label: 'Organization › Annual Revenue',
            group: 'Organization › Overview',
            type: 'amount',
            money: true,
            link: 'organizationName',
        });
        const quoted = reportCatalog(configs, 'opportunities', resolvePaths(configs, 'opportunities', [QUOTATIONS], everyone));
        assert.equal(quoted.measures.find((m) => m.key === `rel.${QUOTATIONS}.builtin.grandTotal`)?.label, 'Quotations › Grand Total');
    });

    it('without links, offers none of it', () => {
        const plain = reportCatalog(configs, 'opportunities');
        assert.deepEqual(plain.related, []);
        assert.ok(!plain.columns.some((c) => c.key.startsWith('rel.')));
    });

    it('a definition naming a link the reader can’t follow names unknown fields', () => {
        const definition = reportDefinitionSchema.parse({ kind: 'table', columns: ['opportunityName', 'rel.organizationName.billingCity'], sortBy: 'rel.contact.mobile' });
        assert.deepEqual(unknownDefinitionKeys(definition, catalog), []);
        assert.deepEqual(unknownDefinitionKeys(definition, reportCatalog(configs, 'opportunities', paths.slice(1))), ['rel.organizationName.billingCity']);
    });

    it('a summary keeps a related grouping with its label, and a date one by period', () => {
        const definition = reportDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: 'rel.organizationName.customerType' }, { fieldKey: 'rel.organizationName.firstOrder' }] });
        assert.equal(definition.kind, 'summary');
        if (definition.kind !== 'summary') return;
        assert.deepEqual(summaryColumns(definition, catalog).groups, [
            { fieldKey: 'rel.organizationName.customerType', label: 'Organization › Customer Type', type: 'select' },
            { fieldKey: 'rel.organizationName.firstOrder', label: 'Organization › First Order', type: 'date', bucket: 'month' },
        ]);
    });
});

describe('related columns', () => {
    const columns = reportColumns();
    const column = (key: string) => columns.find((c) => c.key === key)!;
    const ctx: ExportCellContext = { optionLabels: new Map([['customer_type', new Map([['P', 'Partner']])]]), userNames: new Map(), countryNames: new Map(), timeZone: 'Asia/Kolkata' };

    it('sort by the linked record’s own sort key', () => {
        assert.equal(sortKeyOf(column('rel.organizationName.billingCity'), 'opportunities'), 'rel.organizationName.billingCity');
        assert.equal(sortKeyOf(column('rel.organizationName.customFields.region'), 'opportunities'), 'rel.organizationName.region');
        assert.equal(sortKeyOf(column('rel.organizationName.record.number'), 'opportunities'), 'rel.organizationName.accountCode');
        assert.equal(sortKeyOf(column('rel.organizationName.record.createdAt'), 'opportunities'), 'rel.organizationName.createdAt');
    });

    it('have the linked column’s type', () => {
        assert.equal(columnType(column('rel.organizationName.annualRevenue')), 'amount');
        assert.equal(columnType(column('rel.organizationName.record.createdBy')), 'user');
    });

    it('read and format the linked record kept on the row', () => {
        const row = { id: 'op1', organizationId: 'ORG1', [LINKED_RECORDS]: { organizationName: { id: 'org1', billingCity: 'Pune', customerType: 'P', annualRevenue: 1200, customFields: { region: 'West' }, accountCode: 'ORG-0007' } } };
        const cell = (key: string) => formatExportCell(column(key), readColumnValue(row, column(key), 'opportunities'), ctx);
        assert.equal(cell('rel.organizationName.billingCity'), 'Pune');
        assert.equal(cell('rel.organizationName.customerType'), 'Partner');
        assert.equal(cell('rel.organizationName.annualRevenue'), '1200.00');
        assert.equal(cell('rel.organizationName.customFields.region'), 'West');
        assert.equal(cell('rel.organizationName.record.number'), 'ORG-0007');
        // No linked record on the row (none, or one the reader can't view): blank.
        assert.equal(cell('rel.contact.mobile'), '');
        assert.equal(formatExportCell(column('rel.organizationName.billingCity'), readColumnValue({ id: 'op2' }, column('rel.organizationName.billingCity'), 'opportunities'), ctx), '');
    });
});

describe('pathsUsed and pathsShown', () => {
    it('find the paths in columns, the sort, groupings, totals and conditions at any depth, each with its parents', () => {
        const table = reportDefinitionSchema.parse({
            kind: 'table',
            columns: ['opportunityName', `rel.${ORG_CONTACTS}.mobile`],
            sortBy: 'rel.contact.firstName',
            conditions: { match: 'any', conditions: [{ field: 'salesStage', op: 'in', values: ['Won'] }, { match: 'all', conditions: [{ field: 'rel.reseller.billingCity', op: 'contains', value: 'Pune' }] }] },
        });
        assert.deepEqual([...pathsUsed(table)].sort(), ['contact', 'organizationName', ORG_CONTACTS, 'reseller']);
        // Only what the rows list multiplies them: a path the conditions alone name doesn't.
        assert.deepEqual([...pathsShown(table)].sort(), ['contact', 'organizationName', ORG_CONTACTS]);
        const summary = reportDefinitionSchema.parse({
            kind: 'summary',
            groups: [{ fieldKey: 'rel.organizationName.customerType' }, { fieldKey: 'salesStage' }],
            measures: [{ fn: 'sum', fieldKey: `rel.${QUOTATIONS}.builtin.grandTotal` }],
        });
        assert.deepEqual([...pathsShown(summary)].sort(), ['organizationName', QUOTATIONS]);
        assert.equal(pathsUsed(reportDefinitionSchema.parse({ kind: 'table', columns: ['opportunityName'] })).size, 0);
    });

    it('a table report’s chart counts the rows its table lists', () => {
        const table = reportDefinitionSchema.parse({ kind: 'table', columns: ['opportunityName', `rel.${QUOTATIONS}.subject`], chartBy: { fieldKey: 'salesStage' }, view: 'both' });
        assert.deepEqual(chartSummary(table)?.rowPaths, [QUOTATIONS]);
        assert.deepEqual([...pathsShown(chartSummary(table)!)], [QUOTATIONS]);
    });
});

describe('attachLinkedRecords', () => {
    const columns = reportColumns();
    const pick = (...keys: string[]) => columns.filter((c) => keys.includes(c.key));
    const rows = [
        { id: 'op1', [LINKED_IDS]: { organizationName: 'org1', contact: 'c1', reseller: 'ORG2' } },
        { id: 'op2', [LINKED_IDS]: { organizationName: 'org1', contact: null, reseller: null } },
        { id: 'op3', [LINKED_IDS]: { organizationName: 'hidden', contact: 'c1', reseller: null } },
    ];
    const store: Record<string, Record<string, unknown>[]> = {
        organizations: [
            { id: 'org1', billingCity: 'Pune' },
            { id: 'org2', billingCity: 'Nashik' },
        ],
        contacts: [{ id: 'c1', mobile: '98200' }],
    };

    it('loads each path’s records once, only for the paths the columns read, by the ids the rows carry', async () => {
        const calls: [string, string[]][] = [];
        const load = async (module: string, ids: string[]) => {
            calls.push([module, ids]);
            return store[module].filter((r) => ids.some((id) => id.toLowerCase() === r.id));
        };
        const out = await attachLinkedRecords(rows, pick('opportunityName', 'rel.organizationName.billingCity', 'rel.reseller.billingCity'), load);
        assert.deepEqual(calls, [
            ['organizations', ['org1', 'hidden']],
            ['organizations', ['ORG2']],
        ]);
        const linked = (i: number) => (out[i] as Record<symbol, Record<string, { billingCity?: string } | undefined>>)[LINKED_RECORDS];
        assert.equal(linked(0).organizationName?.billingCity, 'Pune');
        // Ids compare without case (SQL Server's collation).
        assert.equal(linked(0).reseller?.billingCity, 'Nashik');
        assert.equal(linked(1).reseller, undefined);
        // A related record the loader left out (the reader can't view it) stays blank.
        assert.equal(linked(2).organizationName, undefined);
        assert.equal(linked(0).contact, undefined);
        // The rows themselves are untouched.
        assert.equal(out[0].id, 'op1');
        assert.equal(LINKED_RECORDS in rows[0], false);
    });

    it('does nothing without related columns', async () => {
        const out = await attachLinkedRecords(rows, pick('opportunityName'), async () => assert.fail('no load expected'));
        assert.equal(out, rows);
    });
});
