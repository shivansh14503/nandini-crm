import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHILD_TOTALS, formatExportCell, readColumnValue, type ExportCellContext } from '../exports/exportColumns.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import type { RelatedSource } from '../shared/listQuery/relatedSql.js';
import { columnType, reportCatalog, sortKeyOf } from './report.catalog.js';
import { chartSummary } from './report.chart.js';
import { asChildTotal, attachChildTotals, reportChildren, reportTotals, totalColumn } from './report.children.js';
import { reportDefinitionSchema, type ChildTotalDefinition } from './report.definition.js';
import { summaryColumns } from './report.run.js';
import { unknownDefinitionKeys } from './report.service.js';

/** RPT-08 (Jira CRM-401): the modules whose records link to a module, and a report's totals of those records. */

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
    categories: [],
    fieldsByModule: {
        leads: [field('leads', 'firstName', 'First Name')],
        organizations: [field('organizations', 'organizationName', 'Organization Name')],
        opportunities: [
            field('opportunities', 'organizationName', 'Organization Name', { fieldType: 'lookup', recordLink: ORGANIZATION }),
            field('opportunities', 'expectedRevenue', 'Expected Revenue', { fieldType: 'amount' }),
            field('opportunities', 'probability', 'Probability', { fieldType: 'percentage' }),
            field('opportunities', 'reseller', 'Reseller', { fieldType: 'recordlink', isSystem: false, recordLink: { idKey: 'id', module: 'organizations', inValue: true } }),
            field('opportunities', 'hiddenLink', 'Old Organization', { isVisibleInForm: false, recordLink: ORGANIZATION }),
        ],
        tickets: [field('tickets', 'organizationName', 'Organization Name', { fieldType: 'lookup', recordLink: ORGANIZATION })],
        activities: [
            field('activities', 'organizationName', 'Organization Name', { fieldType: 'lookup', recordLink: ORGANIZATION }),
            field('activities', 'relatedTo', 'Related To', { recordLink: { idKey: 'relatedId', moduleKey: 'relatedModule' } }),
        ],
    },
    moduleTabs: {},
    moduleSettings: {},
} as unknown as FormConfigsPayload;

const everyone = () => true;
const children = reportChildren(configs, 'organizations', everyone);
const total = (over: Partial<ChildTotalDefinition> = {}): ChildTotalDefinition => ({ id: 't1', module: 'opportunities', link: 'organizationName', fn: 'count', fieldKey: null, conditions: null, label: null, ...over });

describe('reportChildren', () => {
    it('are the modules with a live field that links here, one entry per field', () => {
        assert.deepEqual(children, [
            // A link kept in a column with no form field reads by its own name (CRM-406).
            { module: 'leads', link: 'convertedOrganizationId', label: 'Converted Leads', idKey: 'convertedOrganizationId' },
            { module: 'opportunities', link: 'organizationName', label: 'Opportunities (Organization)', idKey: 'organizationId' },
            { module: 'opportunities', link: 'reseller', label: 'Opportunities (Reseller)', idKey: 'id', inValue: true },
            { module: 'organizations', link: 'parentOrganizationId', label: 'Child Organizations', idKey: 'parentOrganizationId' },
            { module: 'tickets', link: 'organizationName', label: 'Tickets', idKey: 'organizationId' },
            { module: 'activities', link: 'organizationName', label: 'Activities (Organization)', idKey: 'organizationId' },
            { module: 'activities', link: 'relatedTo', label: 'Activities (Related To)', idKey: 'relatedId', moduleKey: 'relatedModule' },
        ]);
    });

    it('count an activity’s Related To only for the modules it can point to', () => {
        assert.deepEqual(reportChildren(configs, 'leads', everyone), [{ module: 'activities', link: 'relatedTo', label: 'Activities', idKey: 'relatedId', moduleKey: 'relatedModule' }]);
        assert.deepEqual(reportChildren(configs, 'products', everyone), []);
    });

    it('leave out modules the reader can’t view', () => {
        assert.deepEqual(
            reportChildren(configs, 'organizations', (module) => module === 'tickets').map((c) => c.module),
            ['tickets'],
        );
    });
});

describe('reportTotals', () => {
    it('name a total by what it adds up, or by its own label', () => {
        const totals = reportTotals(
            configs,
            [total(), total({ id: 't2', module: 'tickets' }), total({ id: 't3', fn: 'sum', fieldKey: 'expectedRevenue' }), total({ id: 't4', fn: 'avg', fieldKey: 'probability', label: 'Typical chance' })],
            children,
        );
        assert.deepEqual(
            totals.map((t) => [t.key, t.label, t.money]),
            [
                ['child.t1', 'Number of Opportunities (Organization)', false],
                ['child.t2', 'Number of Tickets', false],
                ['child.t3', 'Sum of Opportunities (Organization) › Expected Revenue', true],
                ['child.t4', 'Typical chance', false],
            ],
        );
    });

    it('drop a total whose child module, link or number field the reader no longer has', () => {
        const defs = [total({ module: 'contracts' }), total({ id: 't2', link: 'hiddenLink' }), total({ id: 't3', fn: 'sum', fieldKey: 'gone' }), total({ id: 't4', module: 'tickets' })];
        assert.deepEqual(
            reportTotals(configs, defs, children).map((t) => t.definition.id),
            ['t4'],
        );
        assert.deepEqual(reportTotals(configs, defs, reportChildren(configs, 'organizations', (m) => m !== 'tickets')), []);
    });

    it('go to the list engine with the child’s link, and the module a varying link must point to', () => {
        const source = {} as RelatedSource;
        const [open, planned] = reportTotals(configs, [total({ fn: 'sum', fieldKey: 'expectedRevenue' }), total({ id: 't2', module: 'activities', link: 'relatedTo' })], children);
        assert.deepEqual(asChildTotal(open, 'organizations', source), {
            id: 't1',
            label: 'Sum of Opportunities (Organization) › Expected Revenue',
            fn: 'sum',
            fieldKey: 'expectedRevenue',
            conditions: null,
            link: { key: 'organizationName', idKey: 'organizationId' },
            source,
        });
        assert.deepEqual(asChildTotal(planned, 'organizations', source).link, { key: 'relatedTo', idKey: 'relatedId', moduleKey: 'relatedModule', module: 'organizations' });
    });
});

describe('a definition’s totals', () => {
    const parse = (extra: Record<string, unknown>) => reportDefinitionSchema.parse({ kind: 'table', columns: ['organizationName'], ...extra });

    it('default to none, and keep a count without a field', () => {
        assert.deepEqual(parse({}).childTotals, []);
        const [t] = parse({ childTotals: [{ id: 't1', module: 'opportunities', link: 'organizationName', fn: 'count', fieldKey: 'expectedRevenue', label: '  ', conditions: { match: 'all', conditions: [] } }] }).childTotals;
        assert.deepEqual(t, total());
    });

    it('need a field for a sum, distinct ids, and at most six', () => {
        const one = { id: 't1', module: 'opportunities', link: 'organizationName', fn: 'count' };
        assert.equal(reportDefinitionSchema.safeParse({ kind: 'table', columns: ['a'], childTotals: [{ ...one, fn: 'sum' }] }).success, false);
        assert.equal(reportDefinitionSchema.safeParse({ kind: 'table', columns: ['a'], childTotals: [one, one] }).success, false);
        assert.equal(reportDefinitionSchema.safeParse({ kind: 'table', columns: ['a'], childTotals: [{ ...one, id: 'Not An Id' }] }).success, false);
        const seven = Array.from({ length: 7 }, (_, i) => ({ ...one, id: `t${i}` }));
        assert.equal(reportDefinitionSchema.safeParse({ kind: 'summary', childTotals: seven }).success, false);
        assert.equal(reportDefinitionSchema.safeParse({ kind: 'summary', childTotals: seven.slice(0, 6) }).success, true);
    });

    it('follow a table report into the summary its chart plots', () => {
        const definition = parse({ chartBy: { fieldKey: 'organizationName' }, chartMeasure: { fn: 'sum', fieldKey: 'child.t1' }, childTotals: [total()] });
        assert.deepEqual(chartSummary(definition)?.childTotals, [total()]);
    });
});

describe('reportCatalog with child modules and totals', () => {
    const totals = reportTotals(configs, [total(), total({ id: 't2', fn: 'sum', fieldKey: 'expectedRevenue' })], children);
    const catalog = reportCatalog(configs, 'organizations', [], { children, totals });

    it('lists the child modules with what each can total', () => {
        assert.deepEqual(
            catalog.children.map((c) => [c.module, c.link, c.label, c.measures.map((m) => m.key)]),
            [
                ['leads', 'convertedOrganizationId', 'Converted Leads', []],
                ['opportunities', 'organizationName', 'Opportunities (Organization)', ['expectedRevenue', 'probability', ...Object.keys(BUILT_INS)]],
                ['opportunities', 'reseller', 'Opportunities (Reseller)', ['expectedRevenue', 'probability', ...Object.keys(BUILT_INS)]],
                ['organizations', 'parentOrganizationId', 'Child Organizations', []],
                ['tickets', 'organizationName', 'Tickets', []],
                ['activities', 'organizationName', 'Activities (Organization)', []],
                ['activities', 'relatedTo', 'Activities (Related To)', []],
            ],
        );
    });

    it('offers the totals as columns and as a summary’s totals, not as groupings', () => {
        const option = { key: 'child.t1', label: 'Number of Opportunities (Organization)', group: 'Related totals', type: 'number' };
        assert.deepEqual(catalog.columns.at(-2), option);
        assert.deepEqual(catalog.measures.at(-1), { key: 'child.t2', label: 'Sum of Opportunities (Organization) › Expected Revenue', group: 'Related totals', type: 'amount', money: true });
        assert.equal(catalog.groupBy.some((g) => g.key.startsWith('child.')), false);
        const { measures } = summaryColumns({ groups: [], measures: [{ fn: 'avg', fieldKey: 'child.t1' }] }, catalog);
        assert.deepEqual(measures, [{ key: 'avg:child.t1', fn: 'avg', fieldKey: 'child.t1', label: 'Average of Number of Opportunities (Organization)', money: false }]);
    });

    it('knows a definition’s total keys only while the total can be worked out', () => {
        const definition = reportDefinitionSchema.parse({ kind: 'table', columns: ['organizationName', 'child.t1', 'child.gone'], sortBy: 'child.t2', chartMeasure: { fn: 'sum', fieldKey: 'child.t2' } });
        assert.deepEqual(unknownDefinitionKeys(definition, catalog), ['child.gone']);
        assert.deepEqual(unknownDefinitionKeys(definition, reportCatalog(configs, 'organizations')), ['child.t1', 'child.gone', 'child.t2', 'child.t2']);
    });
});

/** The line item totals every opportunity carries (report.catalog.ts LINE_TOTAL_LABELS). */
const BUILT_INS = {
    'builtin.totalAmount': 1,
    'builtin.totalDiscount': 1,
    'builtin.subtotal': 1,
    'builtin.lumpSumDiscount': 1,
    'builtin.actualBeforeTax': 1,
    'builtin.totalTax': 1,
    'builtin.roundOffAmount': 1,
    'builtin.grandTotal': 1,
};

describe('total columns', () => {
    const [count, sum] = reportTotals(configs, [total(), total({ id: 't2', fn: 'sum', fieldKey: 'expectedRevenue' })], children).map(totalColumn);
    const ctx = { optionLabels: new Map(), userNames: new Map(), countryNames: new Map(), timeZone: 'Asia/Kolkata' } satisfies ExportCellContext;

    it('are numbers that sort by their own key', () => {
        assert.deepEqual([columnType(count), columnType(sum)], ['number', 'amount']);
        assert.equal(sortKeyOf(count, 'organizations'), 'child.t1');
    });

    it('read the totals the report put on the row', async () => {
        const asked: unknown[] = [];
        const rows = await attachChildTotals([{ id: 'ORG-1' }, { id: 'org-2' }], [count, sum], async (ids, wanted) => {
            asked.push(ids, [...wanted]);
            return new Map([['org-1', { t1: 3, t2: 1250.5 }]]);
        });
        assert.deepEqual(asked, [['ORG-1', 'org-2'], ['t1', 't2']]);
        assert.deepEqual((rows[0] as Record<symbol, unknown>)[CHILD_TOTALS], { t1: 3, t2: 1250.5 });
        const cell = (row: unknown, column: typeof count) => formatExportCell(column, readColumnValue(row as Record<string, unknown>, column, 'organizations'), ctx);
        assert.deepEqual([cell(rows[0], count), cell(rows[0], sum)], ['3', '1250.50']);
        // A record with no child records the query answered nothing for, and an average of none, are empty cells.
        assert.deepEqual([cell(rows[1], count), cell({ id: 'x', [CHILD_TOTALS]: { t1: null } }, count)], ['', '']);
        assert.equal(cell({ id: 'x', [CHILD_TOTALS]: { t1: 2.123456 } }, count), '2.1235');
        assert.equal(cell({ id: 'x', [CHILD_TOTALS]: { t1: 0 } }, count), '0');
    });

    it('ask for nothing when no column is a total', async () => {
        const rows = [{ id: 'a' }];
        assert.equal(await attachChildTotals(rows, [{ key: 'organizationName', label: 'Organization Name', group: 'Overview' }], async () => assert.fail('not asked')), rows);
    });
});
