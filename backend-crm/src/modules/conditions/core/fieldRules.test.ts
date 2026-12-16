import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    describeAction,
    describeWhen,
    fieldRuleConditionFields,
    fieldRuleEffects,
    fieldRuleFills,
    fieldRuleIssues,
    fieldRuleTargets,
    fieldRuleValue,
    renameFieldInRules,
    renameOptionInRules,
    validateFieldRules,
    type FieldRule,
    type RuleFormField,
} from './fieldRules.js';

const FORM: RuleFormField[] = [
    { fieldKey: 'salesStage', label: 'Sales Stage', fieldType: 'select', isActive: true, dropdownCategoryKey: 'stage', isCoreLocked: true, isRequired: true },
    { fieldKey: 'advanceAmount', label: 'Advance Amount', fieldType: 'amount', isActive: true },
    { fieldKey: 'actualBeforeTax', label: 'Actual (Before Tax)', fieldType: 'amount', isActive: true, isCoreLocked: true },
    { fieldKey: 'payment_mode', label: 'Payment Mode', fieldType: 'select', isActive: true, dropdownCategoryKey: 'mode' },
    { fieldKey: 'paid_on', label: 'Paid On', fieldType: 'date', isActive: true },
    { fieldKey: 'receipt', label: 'Receipt', fieldType: 'file', isActive: true },
    { fieldKey: 'old_field', label: 'Old', fieldType: 'text', isActive: false },
    { fieldKey: 'assignedTo', label: 'Assigned to', fieldType: 'lookup', isActive: true },
];
const DROPDOWNS = [
    { key: 'stage', options: [{ value: 'Demo' }, { value: 'Advance Received' }, { value: 'Closed Won' }] },
    { key: 'mode', options: [{ value: 'Cash' }, { value: 'Cheque' }, { value: 'NEFT' }] },
];
const FIELDS = fieldRuleConditionFields(FORM, DROPDOWNS);
const TARGETS = fieldRuleTargets(FORM, DROPDOWNS);
const CTX = { today: '2026-12-10', timeZone: 'Asia/Kolkata' };

const advance: FieldRule[] = [
    {
        id: 'show',
        name: 'Advance Amount from Advance Received',
        enabled: true,
        when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Advance Received', 'Closed Won'] }] },
        actions: [{ type: 'show', fields: ['advanceAmount'] }],
    },
    {
        id: 'require',
        name: 'Advance Amount needed at Advance Received',
        enabled: true,
        when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Advance Received'] }] },
        actions: [{ type: 'require', fields: ['advanceAmount'] }],
    },
    {
        id: 'check',
        name: 'Advance within the before-tax value',
        enabled: true,
        when: { match: 'all', conditions: [] },
        actions: [{ type: 'check', fields: ['advanceAmount'], op: 'lte', compareField: 'actualBeforeTax' }],
    },
];

describe('field rule fields', () => {
    it('conditions test active form fields only, user fields as text', () => {
        assert.deepEqual(
            FIELDS.map((f) => [f.key, f.kind]),
            [
                ['salesStage', 'options'],
                ['advanceAmount', 'number'],
                ['actualBeforeTax', 'number'],
                ['payment_mode', 'options'],
                ['paid_on', 'date'],
                ['assignedTo', 'text'],
            ],
        );
    });
    it('targets are the active fields, with locks and no kind for uploads', () => {
        const receipt = TARGETS.find((t) => t.key === 'receipt');
        assert.equal(receipt?.kind, undefined);
        assert.equal(TARGETS.find((t) => t.key === 'salesStage')?.locked, true);
        assert.equal(TARGETS.some((t) => t.key === 'old_field'), false);
    });
    it('reads custom fields and database decimals', () => {
        assert.equal(fieldRuleValue({ customFields: { paid_on: '2026-12-01' } }, 'paid_on'), '2026-12-01');
        assert.equal(fieldRuleValue({ actualBeforeTax: { toFixed: () => '', toString: () => '1500.5' } }, 'actualBeforeTax'), '1500.5');
    });
});

describe('fieldRuleEffects', () => {
    it('a shown field is hidden until its rule holds, and required only while shown and asked', () => {
        const demo = fieldRuleEffects(advance, { salesStage: 'Demo' }, FIELDS, CTX);
        assert.deepEqual([...demo.hidden], ['advanceAmount']);
        assert.equal(demo.required.size, 0);
        const received = fieldRuleEffects(advance, { salesStage: 'advance received' }, FIELDS, CTX);
        assert.equal(received.hidden.size, 0);
        assert.deepEqual([...received.required], ['advanceAmount']);
        const won = fieldRuleEffects(advance, { salesStage: 'Closed Won' }, FIELDS, CTX);
        assert.equal(won.hidden.size, 0);
        assert.equal(won.required.size, 0);
    });
    it('hide wins over show, and a hidden field is never required', () => {
        const rules: FieldRule[] = [
            ...advance,
            { id: 'h', name: 'h', enabled: true, when: { match: 'all', conditions: [{ field: 'payment_mode', op: 'in', values: ['Cash'] }] }, actions: [{ type: 'hide', fields: ['advanceAmount'] }] },
        ];
        const e = fieldRuleEffects(rules, { salesStage: 'Advance Received', customFields: { payment_mode: 'Cash' } }, FIELDS, CTX);
        assert.deepEqual([...e.hidden], ['advanceAmount']);
        assert.equal(e.required.size, 0);
    });
    it('disabled rules do nothing', () => {
        const off = advance.map((r) => ({ ...r, enabled: false }));
        const e = fieldRuleEffects(off, { salesStage: 'Demo' }, FIELDS, CTX);
        assert.equal(e.hidden.size, 0);
        assert.equal(e.matched.size, 0);
    });
    it('limits options, keeping only values every holding limit allows', () => {
        const rules: FieldRule[] = [
            { id: 'a', name: 'a', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'limit_options', fields: ['payment_mode'], options: ['Cash', 'Cheque'] }] },
            { id: 'b', name: 'b', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'limit_options', fields: ['payment_mode'], options: ['cheque', 'NEFT'] }] },
        ];
        const e = fieldRuleEffects(rules, {}, FIELDS, CTX);
        assert.deepEqual(e.allowedOptions.get('payment_mode'), ['Cheque']);
        const issues = fieldRuleIssues(rules, e, { customFields: { payment_mode: 'Cash' } }, TARGETS, CTX);
        assert.deepEqual(issues, [{ field: 'payment_mode', message: 'Payment Mode can\'t be "Cash" here.' }]);
    });
    it('fills in values of the rules that hold', () => {
        const rules: FieldRule[] = [
            { id: 'f', name: 'f', enabled: true, when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Closed Won'] }] }, actions: [{ type: 'set_value', fields: ['payment_mode'], value: 'NEFT' }] },
        ];
        const e = fieldRuleEffects(rules, { salesStage: 'Closed Won' }, FIELDS, CTX);
        assert.deepEqual(fieldRuleFills(rules, e.matched), [{ field: 'payment_mode', value: 'NEFT' }]);
    });
    it('marks locked fill-ins, so a form can put them back when the rule stops holding (CRM-564)', () => {
        const rules: FieldRule[] = [
            { id: 'po', name: 'po', enabled: true, when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['PO'] }] }, actions: [{ type: 'set_value', fields: ['payment_mode'], value: 'NEFT', lock: true }] },
        ];
        const atPo = fieldRuleEffects(rules, { salesStage: 'PO' }, FIELDS, CTX);
        const after = fieldRuleEffects(rules, { salesStage: 'Proposal' }, FIELDS, CTX);
        const ended = new Set([...atPo.matched].filter((id) => !after.matched.has(id)));
        assert.deepEqual(fieldRuleFills(rules, ended), [{ field: 'payment_mode', value: 'NEFT', lock: true }]);
        assert.equal(after.locked.has('payment_mode'), false);
    });
});

describe('clearing and locking (CRM-410)', () => {
    const clearing: FieldRule[] = [
        {
            id: 'c',
            name: 'Cheque details',
            enabled: true,
            when: { match: 'all', conditions: [{ field: 'payment_mode', op: 'in', values: ['Cheque'] }] },
            actions: [{ type: 'show', fields: ['paid_on', 'receipt'], clear: true }],
        },
        { id: 'h', name: 'No advance on Demo', enabled: true, when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Demo'] }] }, actions: [{ type: 'hide', fields: ['advanceAmount'], clear: true }] },
    ];
    it('clears only the fields a clearing rule keeps hidden', () => {
        const cash = fieldRuleEffects(clearing, { salesStage: 'Demo', customFields: { payment_mode: 'Cash' } }, FIELDS, CTX);
        assert.deepEqual([...cash.cleared].sort(), ['advanceAmount', 'paid_on', 'receipt']);
        const cheque = fieldRuleEffects(clearing, { salesStage: 'Closed Won', customFields: { payment_mode: 'Cheque' } }, FIELDS, CTX);
        assert.equal(cheque.cleared.size, 0);
        const plain = fieldRuleEffects(advance, { salesStage: 'Demo' }, FIELDS, CTX);
        assert.equal(plain.cleared.size, 0, 'hidden values are kept unless the rule clears them');
    });
    it('locks a filled-in value and refuses any other, with its own message', () => {
        const rules: FieldRule[] = [
            {
                id: 'l',
                name: 'NEFT once won',
                enabled: true,
                when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Closed Won'] }] },
                actions: [{ type: 'set_value', fields: ['payment_mode'], value: 'NEFT', lock: true, message: 'Won deals are paid by NEFT.' }],
            },
        ];
        const record = { salesStage: 'Closed Won', customFields: { payment_mode: 'Cash' } };
        const e = fieldRuleEffects(rules, record, FIELDS, CTX);
        assert.equal(e.locked.get('payment_mode'), 'NEFT');
        assert.deepEqual(fieldRuleIssues(rules, e, record, TARGETS, CTX), [{ field: 'payment_mode', message: 'Won deals are paid by NEFT.' }]);
        const ok = { salesStage: 'Closed Won', customFields: { payment_mode: 'neft' } };
        assert.deepEqual(fieldRuleIssues(rules, fieldRuleEffects(rules, ok, FIELDS, CTX), ok, TARGETS, CTX), []);
        assert.equal(fieldRuleEffects(rules, { salesStage: 'Demo' }, FIELDS, CTX).locked.size, 0);
    });
    it('describes and checks the options', () => {
        assert.equal(describeAction(clearing[0].actions[0], TARGETS), 'Show Paid On, Receipt (cleared while hidden)');
        const bad: FieldRule[] = [
            { id: 'b', name: 'b', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'require', fields: ['paid_on'], clear: true }, { type: 'show', fields: ['receipt'], lock: true }] },
        ];
        assert.deepEqual(
            validateFieldRules(bad, FIELDS, TARGETS).map((p) => p.message),
            ['Only Show and Hide can clear a value.', 'Only a filled-in value can be locked.']
        );
    });
});

describe('fieldRuleIssues', () => {
    const issuesFor = (record: Record<string, unknown>) => fieldRuleIssues(advance, fieldRuleEffects(advance, record, FIELDS, CTX), record, TARGETS, CTX);
    it('refuses an advance above the before-tax value (CRM-388)', () => {
        assert.deepEqual(issuesFor({ salesStage: 'Advance Received', advanceAmount: '1500', actualBeforeTax: 1000 }), [
            { field: 'advanceAmount', message: "Advance Amount can't be more than Actual (Before Tax)." },
        ]);
    });
    it('accepts an advance up to the before-tax value, numeric strings and decimals included', () => {
        assert.deepEqual(issuesFor({ salesStage: 'Advance Received', advanceAmount: '1,000.00', actualBeforeTax: '1000' }), []);
        assert.deepEqual(issuesFor({ salesStage: 'Advance Received', advanceAmount: 999.99, actualBeforeTax: { toFixed: () => '', toString: () => '1000.00' } }), []);
    });
    it('skips the check while the field is hidden, empty or skipped', () => {
        assert.deepEqual(issuesFor({ salesStage: 'Demo', advanceAmount: '5000', actualBeforeTax: 100 }), []);
        assert.deepEqual(issuesFor({ salesStage: 'Advance Received', advanceAmount: '', actualBeforeTax: 100 }), []);
        const record = { salesStage: 'Advance Received', advanceAmount: '5000', actualBeforeTax: 100 };
        assert.deepEqual(fieldRuleIssues(advance, fieldRuleEffects(advance, record, FIELDS, CTX), record, TARGETS, CTX, () => true), []);
    });
    it('uses the admin message, and compares dates with a fixed day', () => {
        const rules: FieldRule[] = [
            { id: 'd', name: 'd', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'check', fields: ['paid_on'], op: 'gte', compareValue: '2026-04-01', message: 'Paid On must be in this financial year.' }] },
        ];
        const record = { customFields: { paid_on: '2026-03-31' } };
        assert.deepEqual(fieldRuleIssues(rules, fieldRuleEffects(rules, record, FIELDS, CTX), record, TARGETS, CTX), [{ field: 'paid_on', message: 'Paid On must be in this financial year.' }]);
    });
});

describe('validateFieldRules', () => {
    it('accepts the Advance Amount rules', () => {
        assert.deepEqual(validateFieldRules(advance, FIELDS, TARGETS), []);
    });
    it('names what is wrong, by place', () => {
        const bad: FieldRule[] = [
            {
                id: 'x',
                name: '',
                enabled: true,
                when: { match: 'all', conditions: [{ field: 'salesStage', op: 'changed' }] },
                actions: [
                    { type: 'hide', fields: ['salesStage'] },
                    { type: 'hide', fields: ['payment_mode'] },
                    { type: 'set_value', fields: ['payment_mode'], value: 'Bitcoin' },
                    { type: 'limit_options', fields: ['advanceAmount'], options: ['x'] },
                    { type: 'check', fields: ['advanceAmount'], op: 'lte', compareField: 'paid_on' },
                    { type: 'require', fields: ['nope'] },
                ],
            },
            { id: 'x', name: 'Twin', enabled: true, when: { match: 'all', conditions: [{ field: 'payment_mode', op: 'in', values: ['Cash'] }] }, actions: [{ type: 'show', fields: ['payment_mode'] }] },
        ];
        const messages = validateFieldRules(bad, FIELDS, TARGETS).map((p) => `${p.path.join('.')}: ${p.message}`);
        assert.deepEqual(messages, [
            '0.name: Give the rule a name.',
            '0.when.0: Field rules test the values on the form, so "changed" tests are not available.',
            "0.actions.0: Sales Stage is needed by the system, so a rule can't hide it.",
            '0.actions.2: "Bitcoin" is not an option of Payment Mode.',
            '0.actions.3: Advance Amount has no options to limit.',
            '0.actions.4: Advance Amount can only be compared with a field of the same kind.',
            '0.actions.5: "nope" is not a field of this form.',
            '1: Rule id "x" is used twice.',
            "1.actions.0: Payment Mode is tested by this rule's own conditions, so the rule can't show it.",
        ]);
    });
});

describe('summaries and renames', () => {
    it('describes rules in plain words', () => {
        assert.equal(describeWhen(advance[0].when, FIELDS), 'Sales Stage is any of Advance Received, Closed Won');
        assert.equal(describeWhen(advance[2].when, FIELDS), 'Always');
        assert.equal(describeAction(advance[0].actions[0], TARGETS), 'Show Advance Amount');
        assert.equal(describeAction(advance[2].actions[0], TARGETS), "Advance Amount can't be more than Actual (Before Tax)");
    });
    it('follows a renamed field key and a renamed option', () => {
        const rules: FieldRule[] = [
            { id: 'r', name: 'r', enabled: true, when: { match: 'any', conditions: [{ field: 'payment_mode', op: 'in', values: ['cash'] }] }, actions: [{ type: 'limit_options', fields: ['payment_mode'], options: ['Cash', 'NEFT'] }, { type: 'check', fields: ['paid_on'], op: 'lte', compareField: 'paid_on2' }] },
        ];
        const renamed = renameFieldInRules(rules, 'payment_mode', 'mode_of_payment')!;
        assert.equal((renamed[0].when.conditions[0] as { field: string }).field, 'mode_of_payment');
        assert.deepEqual(renamed[0].actions[0].fields, ['mode_of_payment']);
        assert.equal(renameFieldInRules(rules, 'unused', 'x'), null);
        const option = renameOptionInRules(rules, new Set(['payment_mode']), 'Cash', 'Cash Payment')!;
        assert.deepEqual((option[0].when.conditions[0] as { values: string[] }).values, ['Cash Payment']);
        assert.deepEqual(option[0].actions[0].options, ['Cash Payment', 'NEFT']);
        assert.equal(renameOptionInRules(rules, new Set(['salesStage']), 'Cash', 'x'), null);
    });
});
