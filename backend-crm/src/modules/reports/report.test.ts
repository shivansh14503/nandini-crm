import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { reportCatalog, sortKeyOf } from './report.catalog.js';
import { reportDefinitionSchema, type SummaryDefinition } from './report.definition.js';
import { drillMarks, EMPTY_GROUP_LABEL, groupLabeler, measureCell, orderSummaryRows, summaryColumns, summaryFileRows } from './report.run.js';
import { reportRunSchema, unknownDefinitionKeys } from './report.service.js';

/** RPT-02 (Jira CRM-314): what reports offer, how definitions parse, and how summary rows read. */

const field = (fieldKey: string, label: string, extra: Partial<FormFieldDefinitionDto> = {}): FormFieldDefinitionDto =>
    ({
        id: fieldKey,
        module: 'quotations',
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
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        ...extra,
    }) as FormFieldDefinitionDto;

const FIELDS = [
    field('quoteStage', 'Quote Stage', { fieldType: 'select', dropdownCategoryKey: 'quote_stage' }),
    field('assignedTo', 'Assigned To', { fieldType: 'lookup' }),
    field('validTill', 'Valid Till', { fieldType: 'date' }),
    field('productCategory', 'Product Category', { fieldType: 'multiselect', dropdownCategoryKey: 'shared_product_category' }),
    field('grandTotal', 'Grand Total', { fieldType: 'amount' }),
    field('remarks', 'Remarks', { fieldType: 'textarea' }),
    field('billingCountry', 'Billing Country', { fieldType: 'select' }),
    field('budget', 'Budget', { fieldType: 'number', isSystem: false }),
];

const configs = {
    categories: [
        {
            key: 'quote_stage',
            options: [
                { value: 'Draft', label: 'Draft', sortOrder: 10 },
                { value: 'Sent', label: 'Sent to customer', sortOrder: 20 },
                { value: 'Won', label: 'Won', sortOrder: 30 },
            ],
        },
    ],
    fieldsByModule: { quotations: FIELDS },
    moduleTabs: { quotations: [{ key: 'overview', label: 'Overview' }] },
    moduleSettings: {},
} as unknown as FormConfigsPayload;

const ctx = {
    optionLabels: new Map([['quote_stage', new Map([['Sent', 'Sent to customer']])]]),
    userNames: new Map([
        ['ravi', 'Ravi Kumar'],
        ['asha', 'Asha K'],
    ]),
    countryNames: new Map([['IN', 'India']]),
};

describe('reportCatalog', () => {
    const catalog = reportCatalog(configs, 'quotations');

    it('offers every export column, record columns included', () => {
        const keys = catalog.columns.map((c) => c.key);
        assert.ok(keys.includes('quoteStage'));
        assert.ok(keys.includes('customFields.budget'));
        assert.ok(keys.includes('record.createdAt'));
        assert.equal(catalog.columns.find((c) => c.key === 'record.createdBy')?.type, 'user');
    });

    it('groups by single-value fields and the record dates, never by lists or long text', () => {
        const keys = catalog.groupBy.map((g) => g.key);
        assert.ok(keys.includes('quoteStage'));
        assert.ok(keys.includes('assignedTo'));
        assert.ok(keys.includes('validTill'));
        assert.ok(keys.includes('createdAt'));
        assert.ok(keys.includes('createdBy'));
        assert.ok(!keys.includes('productCategory'));
        assert.ok(!keys.includes('remarks'));
    });

    it('totals number fields, and line item totals as the built-in ones (in rupees)', () => {
        const keys = catalog.measures.map((m) => m.key);
        assert.ok(keys.includes('budget'));
        assert.ok(keys.includes('builtin.grandTotal'));
        // The Grand Total form field is the line total: only the built-in one is offered.
        assert.ok(!keys.includes('grandTotal'));
        assert.equal(catalog.measures.find((m) => m.key === 'builtin.grandTotal')?.money, true);
        assert.equal(catalog.measures.find((m) => m.key === 'budget')?.money, false);
    });

    it('offers no line item totals on modules without line items', () => {
        const leads = reportCatalog({ ...configs, fieldsByModule: { leads: [field('budget', 'Budget', { fieldType: 'amount', module: 'leads' })] }, moduleTabs: { leads: [] } } as unknown as FormConfigsPayload, 'leads');
        assert.deepEqual(
            leads.measures.map((m) => m.key),
            ['budget'],
        );
    });

    it('covers sub-opportunities with their fixed fields (CRM-476), though they have no form', () => {
        const subs = reportCatalog(configs, 'sub-opportunities');
        const columns = subs.columns.map((c) => c.key);
        assert.ok(columns.includes('record.number'));
        assert.equal(subs.columns.find((c) => c.key === 'record.number')?.label, 'Sub-opportunity No.');
        for (const key of ['status', 'invoiceNo', 'invoiceDate', 'grandTotal']) assert.ok(columns.includes(key), key);
        assert.ok(subs.groupBy.some((g) => g.key === 'status'));
        // No Cancel since CRM-624: none of its fields are offered.
        for (const key of ['cancellationReason', 'cancelledAt', 'cancelledBy']) assert.ok(!columns.includes(key), key);
        assert.deepEqual(
            subs.measures.filter((m) => m.key === 'grandTotal').map((m) => [m.label, m.money]),
            [['Grand Total', true]],
        );
        assert.ok(!subs.measures.some((m) => m.key.startsWith('builtin.')));
    });
});

describe('sortKeyOf', () => {
    const columns = reportCatalog(configs, 'quotations').columns;
    it('sorts by the field key, the record number column or the record column', async () => {
        const { exportColumnCatalog } = await import('../exports/exportColumns.js');
        const catalog = exportColumnCatalog(configs, 'quotations');
        const byKey = (key: string) => catalog.find((c) => c.key === key)!;
        assert.ok(columns.length > 0);
        assert.equal(sortKeyOf(byKey('customFields.budget'), 'quotations'), 'budget');
        assert.equal(sortKeyOf(byKey('record.number'), 'quotations'), 'quotationCode');
        assert.equal(sortKeyOf(byKey('record.updatedAt'), 'quotations'), 'updatedAt');
    });
});

describe('reportDefinitionSchema', () => {
    it('reads a table report and drops repeated columns', () => {
        const def = reportDefinitionSchema.parse({ kind: 'table', columns: ['quoteStage', 'quoteStage', 'record.number'] });
        assert.deepEqual(def.kind === 'table' && def.columns, ['quoteStage', 'record.number']);
        assert.equal(def.kind === 'table' && def.sortOrder, 'desc');
    });

    it('reads a summary report with defaults and refuses too many groups', () => {
        const def = reportDefinitionSchema.parse({ kind: 'summary' });
        assert.deepEqual(def, { kind: 'summary', groups: [], measures: [], childTotals: [], view: 'both', chart: 'bar', conditions: null });
        assert.throws(() =>
            reportDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: 'a' }, { fieldKey: 'b' }, { fieldKey: 'c' }] }),
        );
        assert.throws(() => reportDefinitionSchema.parse({ kind: 'table', columns: [] }));
        assert.throws(() => reportDefinitionSchema.parse({ kind: 'summary', measures: [{ fn: 'median', fieldKey: 'x' }] }));
    });

    it('keeps condition groups, and reads the criteria of an older report as one Match all group', () => {
        const tree = { match: 'any', conditions: [{ field: 'quoteStage', op: 'in', values: ['Draft'] }, { match: 'all', conditions: [{ field: 'grandTotal', op: 'gt', value: '50000' }] }] };
        assert.deepEqual(reportDefinitionSchema.parse({ kind: 'summary', conditions: tree }).conditions, tree);
        const old = reportDefinitionSchema.parse({
            kind: 'table',
            columns: ['quoteStage'],
            criteria: { conditions: { quoteStage: { op: 'in', values: ['Draft'] }, validTill: { op: 'between', value: '2026-12-01' }, quotationDate: { op: 'between', value2: '2026-12-31' } } },
        });
        assert.deepEqual(old.conditions, {
            match: 'all',
            conditions: [
                { field: 'quoteStage', op: 'in', values: ['Draft'] },
                // An open-ended Between is "on or after" / "on or before".
                { field: 'validTill', op: 'after', value: '2026-11-30' },
                { field: 'quotationDate', op: 'before', value: '2027-01-01' },
            ],
        });
        assert.equal('criteria' in old, false);
        assert.equal(reportDefinitionSchema.parse({ kind: 'summary', criteria: { conditions: {} } }).conditions, null);
        assert.equal(reportDefinitionSchema.parse({ kind: 'summary', conditions: { match: 'all', conditions: [] } }).conditions, null);
        assert.throws(() => reportDefinitionSchema.parse({ kind: 'summary', conditions: { match: 'some', conditions: [] } }));
    });

    it('names the keys a module no longer has', () => {
        const catalog = reportCatalog(configs, 'quotations');
        const table = reportDefinitionSchema.parse({ kind: 'table', columns: ['quoteStage', 'gone'], sortBy: 'old', sortOrder: 'asc' });
        assert.deepEqual(unknownDefinitionKeys(table, catalog), ['gone', 'old']);
        const summary = reportDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: 'productCategory' }], measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }] });
        assert.deepEqual(unknownDefinitionKeys(summary, catalog), ['productCategory']);
        // A table report's "Chart by" and its total are checked like a summary's grouping and total.
        const charted = (by: string, total: string) =>
            reportDefinitionSchema.parse({ kind: 'table', columns: ['quoteStage'], chartBy: { fieldKey: by }, chartMeasure: { fn: 'sum', fieldKey: total } });
        assert.deepEqual(unknownDefinitionKeys(charted('nope', 'builtin.nothing'), catalog), ['nope', 'builtin.nothing']);
        assert.deepEqual(unknownDefinitionKeys(charted('quoteStage', 'builtin.grandTotal'), catalog), []);
    });
});

describe('chart drill-down (RPT-07)', () => {
    const definition = { kind: 'table', columns: ['quoteStage'] };

    it('takes at most one mark per grouping', () => {
        assert.deepEqual(reportRunSchema.parse({ module: 'quotations', definition }).drill, []);
        const marks = [
            { fieldKey: 'quoteStage', value: 'Draft' },
            { fieldKey: 'validTill', bucket: 'quarter', value: '' },
        ];
        assert.deepEqual(reportRunSchema.parse({ module: 'quotations', definition, drill: marks }).drill, marks);
        assert.throws(() => reportRunSchema.parse({ module: 'quotations', definition, drill: [...marks, { fieldKey: 'x', value: '' }] }));
        assert.throws(() => reportRunSchema.parse({ module: 'quotations', definition, drill: [{ fieldKey: 'validTill', bucket: 'decade', value: '' }] }));
        assert.throws(() => reportRunSchema.parse({ module: 'quotations', definition, drill: [{ fieldKey: 'quoteStage' }] }));
    });

    it('keys each mark as a summary keys its grouping, and refuses a grouping the module does not offer', () => {
        const catalog = reportCatalog(configs, 'quotations');
        assert.deepEqual(
            drillMarks(
                [
                    { fieldKey: 'quoteStage', bucket: 'year', value: 'Draft' },
                    { fieldKey: 'validTill', value: '2026-12' },
                ],
                catalog,
            ),
            [
                // A dropdown has no period; a date without one is by month.
                { group: { fieldKey: 'quoteStage' }, value: 'Draft' },
                { group: { fieldKey: 'validTill', bucket: 'month' }, value: '2026-12' },
            ],
        );
        assert.equal(drillMarks([{ fieldKey: 'gone', value: 'x' }], catalog), null);
        assert.equal(drillMarks([{ fieldKey: 'quoteStage', value: 'a' }, { fieldKey: 'quoteStage', value: 'b' }], catalog), null);
    });
});

describe('summaryColumns', () => {
    it('keeps known groups and totals, dates by month unless told otherwise, and names the totals', () => {
        const def: SummaryDefinition = {
            kind: 'summary',
            groups: [{ fieldKey: 'validTill' }, { fieldKey: 'quoteStage', bucket: 'year' }, { fieldKey: 'gone' }],
            measures: [
                { fn: 'sum', fieldKey: 'builtin.grandTotal' },
                { fn: 'sum', fieldKey: 'builtin.grandTotal' },
                { fn: 'avg', fieldKey: 'budget' },
            ],
            childTotals: [],
            view: 'both',
            chart: 'bar',
            conditions: null,
        };
        const { groups, measures } = summaryColumns(def, reportCatalog(configs, 'quotations'));
        assert.deepEqual(
            groups.map((g) => [g.fieldKey, g.bucket]),
            [
                ['validTill', 'month'],
                ['quoteStage', undefined],
            ],
        );
        assert.deepEqual(
            measures.map((m) => [m.key, m.label, m.money]),
            [
                ['sum:builtin.grandTotal', 'Sum of Grand Total', true],
                ['avg:budget', 'Average of Budget', false],
            ],
        );
    });
});

describe('groupLabeler', () => {
    const fieldOf = (key: string) => FIELDS.find((f) => f.fieldKey === key);
    it('reads dropdown labels, user names, periods, checkboxes and countries', () => {
        assert.equal(groupLabeler({ fieldKey: 'quoteStage', type: 'select' }, fieldOf('quoteStage'), ctx)('Sent'), 'Sent to customer');
        assert.equal(groupLabeler({ fieldKey: 'assignedTo', type: 'lookup' }, fieldOf('assignedTo'), ctx)('ravi,asha'), 'Ravi Kumar, Asha K');
        assert.equal(groupLabeler({ fieldKey: 'validTill', type: 'date', bucket: 'month' }, fieldOf('validTill'), ctx)('2026-12'), 'Dec 2026');
        assert.equal(groupLabeler({ fieldKey: 'x', type: 'checkbox' }, undefined, ctx)('1'), 'Yes');
        assert.equal(groupLabeler({ fieldKey: 'x', type: 'checkbox' }, undefined, ctx)('0'), 'No');
        assert.equal(groupLabeler({ fieldKey: 'billingCountry', type: 'select' }, fieldOf('billingCountry'), ctx)('IN'), 'India');
        assert.equal(groupLabeler({ fieldKey: 'quoteStage', type: 'select' }, fieldOf('quoteStage'), ctx)(''), EMPTY_GROUP_LABEL);
    });
});

describe('orderSummaryRows', () => {
    it('orders dropdowns by option, dates by time and anything else largest first', () => {
        const groups = [
            { fieldKey: 'quoteStage', label: 'Quote Stage', type: 'select' },
            { fieldKey: 'validTill', label: 'Valid Till', type: 'date', bucket: 'month' as const },
        ];
        const fields = [FIELDS[0], FIELDS[2]];
        const labelers = groups.map((g, i) => groupLabeler(g, fields[i], ctx));
        const rows = orderSummaryRows(
            {
                rows: [
                    { keys: ['Won', '2026-11'], count: 9, values: [] },
                    { keys: ['', '2026-10'], count: 1, values: [] },
                    { keys: ['Draft', '2026-12'], count: 2, values: [] },
                    { keys: ['Draft', ''], count: 4, values: [] },
                    { keys: ['Draft', '2026-01'], count: 3, values: [] },
                ],
                total: { count: 19, values: [] },
                truncated: false,
            },
            groups,
            fields,
            labelers,
            configs,
        );
        assert.deepEqual(
            rows.map((r) => r.keys.map((k) => k.label).join(' / ')),
            ['Draft / Jan 2026', 'Draft / Dec 2026', `Draft / ${EMPTY_GROUP_LABEL}`, 'Won / Nov 2026', `${EMPTY_GROUP_LABEL} / Oct 2026`],
        );

        const byCount = orderSummaryRows(
            { rows: [{ keys: ['b'], count: 1, values: [1.23456] }, { keys: ['a'], count: 5, values: [null] }], total: { count: 6, values: [null] }, truncated: false },
            [{ fieldKey: 'city', label: 'City', type: 'text' }],
            [undefined],
            [(v) => v],
            configs,
        );
        assert.deepEqual(
            byCount.map((r) => [r.keys[0].value, r.values[0]]),
            [
                ['a', null],
                ['b', 1.2346],
            ],
        );
    });
});

describe('summaryFileRows', () => {
    it('follows each first-level value with its subtotal line', () => {
        const row = (a: string, b: string, count: number) => ({ keys: [{ value: a, label: a.toUpperCase() }, { value: b, label: b }], count, values: [count * 10] });
        const lines = summaryFileRows({
            rows: [row('x', 'p', 1), row('x', 'q', 2), row('y', 'p', 3)],
            subtotals: [
                { keys: [{ value: 'x', label: 'X' }], count: 3, values: [15] },
                { keys: [{ value: 'y', label: 'Y' }], count: 3, values: [30] },
            ],
        });
        assert.deepEqual(
            lines.map((l) => [...l.labels, l.count, l.values[0]]),
            [
                ['X', 'p', 1, 10],
                ['X', 'q', 2, 20],
                ['X total', '', 3, 15],
                ['Y', 'p', 3, 30],
                ['Y total', '', 3, 30],
            ],
        );
        assert.equal(summaryFileRows({ rows: [row('x', 'p', 1)], subtotals: [] }).length, 1);
    });
});

describe('measureCell', () => {
    it('writes amounts with two decimals and other numbers as they are', () => {
        assert.equal(measureCell(1234.5, true), '1234.50');
        assert.equal(measureCell(2.333333, false), '2.3333');
        assert.equal(measureCell(null, true), '');
    });
});
