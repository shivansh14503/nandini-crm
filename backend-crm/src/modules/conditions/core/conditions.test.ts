import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    CONDITION_OPERATORS,
    OPERATORS_BY_KIND,
    OPERATOR_LABELS,
    addDays,
    conditionFieldsFromForm,
    conditionKindOf,
    dateRange,
    describeRule,
    evaluateConditions,
    ruleProblem,
    toDay,
    validateConditions,
    type ConditionContext,
    type ConditionField,
    type ConditionGroup,
    type ConditionRule,
} from './conditions.js';

const FIELDS: ConditionField[] = [
    { key: 'status', label: 'Status', kind: 'options' },
    { key: 'tags', label: 'Tags', kind: 'options' },
    { key: 'name', label: 'Name', kind: 'text' },
    { key: 'phone', label: 'Phone', kind: 'text', digitsOnly: true },
    { key: 'amount', label: 'Amount', kind: 'number' },
    { key: 'ageDays', label: 'Age (Days)', kind: 'days' },
    { key: 'closeDate', label: 'Close Date', kind: 'date' },
    { key: 'createdAt', label: 'Date Created', kind: 'date' },
    { key: 'vip', label: 'VIP', kind: 'boolean' },
];

// Wednesday 2026-12-02 on the Asia/Kolkata calendar.
const ctx = (previous?: Record<string, unknown>): ConditionContext => ({
    today: '2026-12-02',
    timeZone: 'Asia/Kolkata',
    getValue: (record, key) => (record as Record<string, unknown>)[key],
    previous,
});

const lead = {
    status: 'In Process',
    tags: ['Hot', 'Repeat'],
    name: 'Asha Traders',
    phone: '+91 98765-43210',
    amount: '12,500.00',
    ageDays: 12,
    closeDate: '2026-12-05',
    // 2026-12-01T20:00Z is 2 December 01:30 in Kolkata.
    createdAt: '2026-12-01T20:00:00.000Z',
    vip: 'Yes',
};

const all = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'all', conditions });
const any = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'any', conditions });
const holds = (rule: ConditionRule, record: Record<string, unknown> = lead, previous?: Record<string, unknown>) =>
    evaluateConditions(all(rule), record, FIELDS, ctx(previous)).matched;

describe('condition engine: operators', () => {
    it('lists only real operators per kind, each with a label', () => {
        for (const ops of Object.values(OPERATORS_BY_KIND)) for (const op of ops) assert.ok(CONDITION_OPERATORS.includes(op), op);
        for (const op of CONDITION_OPERATORS) assert.ok(OPERATOR_LABELS[op], op);
    });

    it('options: any of / none of, case-insensitive, multi-value fields', () => {
        assert.equal(holds({ field: 'status', op: 'in', values: ['New', 'in process'] }), true);
        assert.equal(holds({ field: 'status', op: 'not_in', values: ['New'] }), true);
        assert.equal(holds({ field: 'tags', op: 'in', values: ['repeat'] }), true);
        assert.equal(holds({ field: 'tags', op: 'not_in', values: ['Hot'] }), false);
    });

    it('text: contains, equals, digits-only phones, negations', () => {
        assert.equal(holds({ field: 'name', op: 'contains', value: 'TRADERS' }), true);
        assert.equal(holds({ field: 'name', op: 'not_contains', value: 'traders' }), false);
        assert.equal(holds({ field: 'name', op: 'equals', value: ' asha traders ' }), true);
        assert.equal(holds({ field: 'name', op: 'not_equals', value: 'Asha' }), true);
        assert.equal(holds({ field: 'phone', op: 'contains', value: '98765 432' }), true);
        assert.equal(holds({ field: 'phone', op: 'equals', value: '919876543210' }), true);
    });

    it('numbers: numeric strings, at least / at most / between (either order)', () => {
        assert.equal(holds({ field: 'amount', op: 'gte', value: '12500' }), true);
        assert.equal(holds({ field: 'amount', op: 'lte', value: '12499.99' }), false);
        assert.equal(holds({ field: 'amount', op: 'between', value: '20000', value2: '10000' }), true);
        assert.equal(holds({ field: 'amount', op: 'gt', value: '12500' }), false, 'more than leaves the value itself out');
        assert.equal(holds({ field: 'amount', op: 'gt', value: '12499' }), true);
        assert.equal(holds({ field: 'amount', op: 'lt', value: '12500' }), false);
        assert.equal(holds({ field: 'ageDays', op: 'lt', value: '13' }), true);
        assert.equal(holds({ field: 'ageDays', op: 'equals', value: '12' }), true);
        assert.equal(holds({ field: 'amount', op: 'gte', value: '1' }, { ...lead, amount: '' }), false);
        assert.equal(holds({ field: 'amount', op: 'not_equals', value: '1' }, { ...lead, amount: null }), true);
    });

    it('dates: fixed and relative ranges on the business calendar', () => {
        assert.equal(holds({ field: 'createdAt', op: 'today' }), true, 'an evening UTC timestamp is the next Kolkata day');
        assert.equal(holds({ field: 'closeDate', op: 'this_week' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'next_7_days' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'within_next_days', value: '2' }), false);
        assert.equal(holds({ field: 'closeDate', op: 'within_next_days', value: '3' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'after', value: '2026-12-04' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'before', value: '2026-12-05' }), false);
        assert.equal(holds({ field: 'closeDate', op: 'between', value: '2026-12-31', value2: '2026-12-01' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'older_than_days', value: '30' }, { ...lead, closeDate: '2026-11-01' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'older_than_days', value: '30' }, { ...lead, closeDate: '2026-11-02' }), false, 'exactly 30 days ago is not more than 30');
        assert.equal(holds({ field: 'closeDate', op: 'within_last_days', value: '30' }, { ...lead, closeDate: '2026-11-02' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'today' }, { ...lead, closeDate: 'not a date' }), false);
    });

    it('date ranges: week starts Monday, month ends on its last day, leap years', () => {
        assert.deepEqual(dateRange({ op: 'this_week' }, '2026-12-06'), ['2026-11-30', '2026-12-06']);
        assert.deepEqual(dateRange({ op: 'this_month' }, '2028-02-10'), ['2028-02-01', '2028-02-29']);
        assert.deepEqual(dateRange({ op: 'this_month' }, '2026-12-31'), ['2026-12-01', '2026-12-31']);
        assert.equal(addDays('2026-12-31', 1), '2027-01-01');
        assert.equal(toDay('2026-12-01T18:29:59Z', 'Asia/Kolkata'), '2026-12-01');
        assert.equal(toDay('2026-12-01T18:30:00Z', 'Asia/Kolkata'), '2026-12-02');
        assert.equal(toDay('2026-12-01T10:00', 'Asia/Kolkata'), '2026-12-01');
        assert.equal(toDay(new Date('2026-12-01T18:30:00Z'), 'Asia/Kolkata'), '2026-12-02');
    });

    it('booleans and empty / not empty', () => {
        assert.equal(holds({ field: 'vip', op: 'is', value: 'yes' }), true);
        assert.equal(holds({ field: 'vip', op: 'is', value: 'no' }, { ...lead, vip: false }), true);
        assert.equal(holds({ field: 'name', op: 'empty' }, { ...lead, name: '  ' }), true);
        assert.equal(holds({ field: 'tags', op: 'empty' }, { ...lead, tags: [] }), true);
        assert.equal(holds({ field: 'amount', op: 'not_empty' }), true);
        assert.equal(holds({ field: 'closeDate', op: 'empty' }, { ...lead, closeDate: null }), true);
    });

    it('changed / changed to / changed from compare with the previous version (never on create)', () => {
        const before = { ...lead, status: 'New', amount: '12500', tags: ['Repeat', 'Hot'] };
        assert.equal(holds({ field: 'status', op: 'changed' }), false, 'no previous version');
        assert.equal(holds({ field: 'status', op: 'changed' }, lead, before), true);
        assert.equal(holds({ field: 'status', op: 'changed_to', values: ['In Process'] }, lead, before), true);
        assert.equal(holds({ field: 'status', op: 'changed_to', values: ['Won'] }, lead, before), false);
        assert.equal(holds({ field: 'status', op: 'changed_from', values: ['new'] }, lead, before), true);
        assert.equal(holds({ field: 'amount', op: 'changed' }, lead, before), false, '12,500.00 and 12500 are the same number');
        assert.equal(holds({ field: 'tags', op: 'changed' }, lead, before), false, 'same set in another order');
        assert.equal(holds({ field: 'name', op: 'changed_to', value: 'asha traders' }, lead, { ...lead, name: 'Asha' }), true);
    });
});

describe('condition engine: groups', () => {
    it('ALL / ANY with nesting, and an empty group holds', () => {
        const tree = all(
            { field: 'status', op: 'in', values: ['In Process'] },
            any({ field: 'amount', op: 'gte', value: '100000' }, { field: 'vip', op: 'is', value: 'yes' }),
        );
        assert.equal(evaluateConditions(tree, lead, FIELDS, ctx()).matched, true);
        assert.equal(evaluateConditions(tree, { ...lead, vip: 'No' }, FIELDS, ctx()).matched, false);
        assert.equal(evaluateConditions(all(), lead, FIELDS, ctx()).matched, true);
        assert.equal(evaluateConditions(any(), lead, FIELDS, ctx()).matched, true);
    });

    it('explains every rule with its path (no short circuit)', () => {
        const tree = any({ field: 'status', op: 'in', values: ['In Process'] }, all({ field: 'vip', op: 'is', value: 'no' }));
        const result = evaluateConditions(tree, lead, FIELDS, ctx());
        assert.equal(result.matched, true);
        assert.deepEqual(result.rules, [
            { path: [0], field: 'status', op: 'in', matched: true },
            { path: [1, 0], field: 'vip', op: 'is', matched: false },
        ]);
    });

    it('unknown fields and incomplete rules never match', () => {
        assert.equal(holds({ field: 'nope', op: 'empty' }), false);
        assert.equal(holds({ field: 'status', op: 'in', values: [] }), false);
        assert.equal(holds({ field: 'amount', op: 'contains', value: '1' }), false, 'operator not allowed for numbers');
    });
});

describe('condition engine: validation and wording', () => {
    it('reports each problem with its path', () => {
        const problems = validateConditions(
            all(
                { field: 'status', op: 'in', values: [] },
                any({ field: 'amount', op: 'contains', value: 'x' }, { field: 'closeDate', op: 'between', value: '2026-12-01' }),
                { field: 'ghost', op: 'empty' },
                { field: 'closeDate', op: 'within_next_days', value: '-1' },
                { field: 'vip', op: 'is', value: 'maybe' },
            ),
            FIELDS,
        );
        assert.deepEqual(
            problems.map((p) => [p.path.join('.'), p.message]),
            [
                ['0', 'Pick at least one value for Status.'],
                ['1.0', 'Amount can\'t use "contains".'],
                ['1.1', 'Pick both dates for Close Date.'],
                ['2', '"ghost" is not a field rules can use.'],
                ['3', 'Enter a number of days (0 to 3650) for Close Date.'],
                ['4', 'Pick Yes or No for VIP.'],
            ],
        );
        assert.deepEqual(validateConditions(all({ field: 'status', op: 'changed' }, { field: 'closeDate', op: 'today' }), FIELDS), []);
    });

    it('takes only days of the calendar, in a year somebody means', () => {
        const age: ConditionField = { key: 'ageDays', label: 'Age (Days)', kind: 'days' };
        const said = (rule: ConditionRule) => ruleProblem(rule, [...FIELDS, age].find(({ key }) => key === rule.field));
        assert.equal(said({ field: 'closeDate', op: 'before', value: '2026-12-31' }), undefined);
        assert.equal(said({ field: 'closeDate', op: 'between', value: '1900-01-01', value2: '2999-12-31' }), undefined);
        // A date field makes the year 26 of a typed "26".
        for (const value of ['0026-12-23', '1899-12-31', '3000-01-01', '9999-12-31', '2026-02-31']) {
            assert.equal(said({ field: 'closeDate', op: 'before', value }), 'Pick a date between the years 1900 and 2999 for Close Date.', value);
        }
        assert.equal(said({ field: 'closeDate', op: 'between', value: '2026-12-01', value2: '0026-12-23' }), 'Pick a date between the years 1900 and 2999 for Close Date.');
        assert.equal(said({ field: 'closeDate', op: 'before', value: '2026-13-01' }), 'Pick a date for Close Date.');
        assert.equal(said({ field: 'ageDays', op: 'gte', value: '100000' }), undefined);
        assert.equal(said({ field: 'ageDays', op: 'gte', value: '740000' }), 'Enter at most 100000 days for Age (Days).');
        assert.equal(said({ field: 'ageDays', op: 'between', value: '1', value2: '740000' }), 'Enter at most 100000 days for Age (Days).');
    });

    it('limits nesting depth and the number of rules', () => {
        const deep = all(all(all(all({ field: 'status', op: 'empty' }))));
        assert.match(validateConditions(deep, FIELDS)[0].message, /at most 3 levels/);
        const many = all(...Array.from({ length: 51 }, () => ({ field: 'status', op: 'empty' }) as ConditionRule));
        assert.match(validateConditions(many, FIELDS).at(-1)!.message, /at most 50 conditions/);
    });

    it('describes rules in plain English', () => {
        assert.equal(describeRule({ field: 'status', op: 'in', values: ['New', 'In Process'] }, FIELDS), 'Status is any of New, In Process');
        assert.equal(describeRule({ field: 'closeDate', op: 'within_next_days', value: '7' }, FIELDS), 'Close Date is within the next 7 days');
        assert.equal(describeRule({ field: 'amount', op: 'between', value: '1', value2: '9' }, FIELDS), 'Amount is between 1 and 9');
        assert.equal(describeRule({ field: 'vip', op: 'is', value: 'no' }, FIELDS), 'VIP is No');
        assert.equal(describeRule({ field: 'name', op: 'empty' }, FIELDS), 'Name is empty');
    });
});

describe('condition engine: fields from Form Builder', () => {
    it('maps field types like the Filter dialog', () => {
        assert.equal(conditionKindOf('select', true), 'options');
        assert.equal(conditionKindOf('select', false), 'text');
        assert.equal(conditionKindOf('multiselect', true), 'options');
        assert.equal(conditionKindOf('datetime', false), 'date');
        assert.equal(conditionKindOf('checkbox', false), 'boolean');
        assert.equal(conditionKindOf('lookup', false), 'text');
        assert.equal(conditionKindOf('amount', false), 'number');
        assert.equal(conditionKindOf('percentage', false), 'number');
        assert.equal(conditionKindOf('file', false), undefined);
    });

    it('builds the field list: active fields, dropdown options, user fields, then record fields', () => {
        const fields = conditionFieldsFromForm(
            [
                { fieldKey: 'status', label: 'Status', fieldType: 'select', isActive: true, dropdownCategoryKey: 'lead_status' },
                { fieldKey: 'mobile', label: 'Mobile', fieldType: 'phone', isActive: true },
                { fieldKey: 'assignedTo', label: 'Assigned To', fieldType: 'lookup', isActive: true },
                { fieldKey: 'old', label: 'Old', fieldType: 'text', isActive: false },
                { fieldKey: 'brochure', label: 'Brochure', fieldType: 'file', isActive: true },
                { fieldKey: 'createdAt', label: 'Created On', fieldType: 'datetime', isActive: true },
            ],
            [{ key: 'lead_status', options: [{ value: 'New', label: 'New' }, { value: 'Dead', label: 'Dead', isActive: false }, { value: 'cold', label: '' }] }],
            [{ value: 'palak', label: 'Palak' }],
        );
        assert.deepEqual(
            fields.map((f) => [f.key, f.kind]),
            [
                ['status', 'options'],
                ['mobile', 'text'],
                ['assignedTo', 'options'],
                ['createdAt', 'date'],
                ['updatedAt', 'date'],
                ['createdBy', 'options'],
                ['ageDays', 'days'],
                ['unmodifiedDays', 'days'],
            ],
        );
        assert.deepEqual(fields[0].options, [{ value: 'New', label: 'New' }, { value: 'cold', label: 'cold' }]);
        assert.equal(fields[1].digitsOnly, true);
        assert.equal(fields[3].label, 'Created On', "the form's own label wins over the record field's");
        assert.equal(conditionFieldsFromForm([{ fieldKey: 'assignedTo', label: 'Assigned To', fieldType: 'lookup', isActive: true }], []).find((f) => f.key === 'createdBy')?.kind, 'text');
        assert.equal(describeRule({ field: 'status', op: 'in', values: ['new', 'Other'] }, fields), 'Status is any of New, Other');
    });

    it('names fields that share a label by their section', () => {
        const fields = conditionFieldsFromForm(
            [
                { fieldKey: 'billingCountry', label: 'Country', fieldType: 'text', isActive: true, sectionLabel: 'BILLING ADDRESS' },
                { fieldKey: 'shippingCountry', label: 'Country', fieldType: 'text', isActive: true, sectionLabel: 'Shipping Address' },
                { fieldKey: 'billingCity', label: 'City', fieldType: 'text', isActive: true, sectionLabel: 'BILLING ADDRESS' },
            ],
            [],
        );
        assert.deepEqual(
            fields.slice(0, 3).map((f) => f.label),
            ['Country (Billing Address)', 'Country (Shipping Address)', 'City'],
        );
    });
});
