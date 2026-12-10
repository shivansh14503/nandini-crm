import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatExportCell, LINKED_RECORDS, readColumnValue, type ExportCellContext } from '../exports/exportColumns.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { columnType, reportCatalog, sortKeyOf } from './report.catalog.js';
import { reportDefinitionSchema } from './report.definition.js';
import { attachLinkedRecords, linkedIdOf, linksUsed, reportColumns, reportLinks } from './report.related.js';
import { summaryColumns } from './report.run.js';
import { unknownDefinitionKeys } from './report.service.js';

/** RPT-06 (Jira CRM-399): the links a module's reports follow, and the linked records' fields as report fields. */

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
        contacts: [field('contacts', 'firstName', 'First Name'), field('contacts', 'mobile', 'Mobile', { fieldType: 'phone' })],
        activities: [field('activities', 'relatedTo', 'Related To', { recordLink: { idKey: 'relatedId', moduleKey: 'relatedModule' } })],
    },
    moduleTabs: {
        opportunities: [{ key: 'overview', label: 'Overview' }],
        organizations: [
            { key: 'overview', label: 'Overview' },
            { key: 'address', label: 'Address' },
        ],
        contacts: [{ key: 'overview', label: 'Overview' }],
    },
    moduleSettings: {},
} as unknown as FormConfigsPayload;

const everyone = () => true;
const links = reportLinks(configs, 'opportunities', everyone);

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
        assert.deepEqual(reportLinks(configs, 'organizations', everyone), []);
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

describe('reportCatalog with links', () => {
    const catalog = reportCatalog(configs, 'opportunities', links);

    it('lists the links', () => {
        assert.deepEqual(catalog.related, [
            { key: 'organizationName', label: 'Organization', module: 'organizations' },
            { key: 'contact', label: 'Contact', module: 'contacts' },
            { key: 'reseller', label: 'Reseller', module: 'organizations' },
        ]);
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

    it('totals only the module’s own numbers', () => {
        assert.ok(!catalog.measures.some((m) => m.key.startsWith('rel.')));
    });

    it('without links, offers none of it', () => {
        const plain = reportCatalog(configs, 'opportunities');
        assert.deepEqual(plain.related, []);
        assert.ok(!plain.columns.some((c) => c.key.startsWith('rel.')));
    });

    it('a definition naming a link the reader can’t follow names unknown fields', () => {
        const definition = reportDefinitionSchema.parse({ kind: 'table', columns: ['opportunityName', 'rel.organizationName.billingCity'], sortBy: 'rel.contact.mobile' });
        assert.deepEqual(unknownDefinitionKeys(definition, catalog), []);
        assert.deepEqual(unknownDefinitionKeys(definition, reportCatalog(configs, 'opportunities', links.slice(1))), ['rel.organizationName.billingCity']);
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
    const columns = reportColumns(configs, 'opportunities', links);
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

describe('linksUsed', () => {
    it('finds the links in columns, the sort, groupings and conditions at any depth', () => {
        const table = reportDefinitionSchema.parse({
            kind: 'table',
            columns: ['opportunityName', 'rel.organizationName.billingCity'],
            sortBy: 'rel.contact.firstName',
            conditions: { match: 'any', conditions: [{ field: 'salesStage', op: 'in', values: ['Won'] }, { match: 'all', conditions: [{ field: 'rel.reseller.billingCity', op: 'contains', value: 'Pune' }] }] },
        });
        assert.deepEqual([...linksUsed(table)].sort(), ['contact', 'organizationName', 'reseller']);
        const summary = reportDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: 'rel.organizationName.customerType' }, { fieldKey: 'salesStage' }] });
        assert.deepEqual([...linksUsed(summary)], ['organizationName']);
        assert.equal(linksUsed(reportDefinitionSchema.parse({ kind: 'table', columns: ['opportunityName'] })).size, 0);
    });
});

describe('attachLinkedRecords', () => {
    const columns = reportColumns(configs, 'opportunities', links);
    const pick = (...keys: string[]) => columns.filter((c) => keys.includes(c.key));
    const rows = [
        { id: 'op1', organizationId: 'org1', contactId: 'c1', customFields: { reseller: { id: 'ORG2', label: 'Beta' } } },
        { id: 'op2', organizationId: 'org1', contactId: null, customFields: {} },
        { id: 'op3', organizationId: 'hidden', contactId: 'c1' },
    ];
    const store: Record<string, Record<string, unknown>[]> = {
        organizations: [
            { id: 'org1', billingCity: 'Pune' },
            { id: 'org2', billingCity: 'Nashik' },
        ],
        contacts: [{ id: 'c1', mobile: '98200' }],
    };

    it('loads each linked module once, only for the links the columns read', async () => {
        const calls: [string, string[]][] = [];
        const load = async (module: string, ids: string[]) => {
            calls.push([module, ids]);
            return store[module].filter((r) => ids.some((id) => id.toLowerCase() === r.id));
        };
        const out = await attachLinkedRecords(rows, pick('opportunityName', 'rel.organizationName.billingCity', 'rel.reseller.billingCity'), links, load);
        assert.deepEqual(calls, [
            ['organizations', ['org1', 'hidden']],
            ['organizations', ['ORG2']],
        ]);
        const linked = (i: number) => (out[i] as Record<symbol, Record<string, { billingCity?: string } | undefined>>)[LINKED_RECORDS];
        assert.equal(linked(0).organizationName?.billingCity, 'Pune');
        // Ids compare without case (SQL Server's collation).
        assert.equal(linked(0).reseller?.billingCity, 'Nashik');
        assert.equal(linked(1).reseller, undefined);
        // A linked record the loader left out (the reader can't view it) stays blank.
        assert.equal(linked(2).organizationName, undefined);
        assert.equal(linked(0).contact, undefined);
        // The rows themselves are untouched.
        assert.equal(out[0].id, 'op1');
        assert.equal(LINKED_RECORDS in rows[0], false);
    });

    it('does nothing without related columns', async () => {
        const out = await attachLinkedRecords(rows, pick('opportunityName'), links, async () => assert.fail('no load expected'));
        assert.equal(out, rows);
    });

    it('reads the linked id from the column or from the custom value', () => {
        assert.equal(linkedIdOf(rows[0], links[0]), 'org1');
        assert.equal(linkedIdOf(rows[0], links[2]), 'ORG2');
        assert.equal(linkedIdOf(rows[1], links[1]), '');
        assert.equal(linkedIdOf(rows[2], links[2]), '');
    });
});
