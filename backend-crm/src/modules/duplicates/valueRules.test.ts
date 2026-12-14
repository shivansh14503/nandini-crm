import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { buildRuleFieldCatalog, type FormFieldInfo } from './core/catalog.js';
import { compileRulesDoc, defaultRulesDoc, defaultRulesFor, describeRule, validateModuleRules, withFieldSpecs, type DuplicateRule } from './core/rules.js';
import { DuplicateError, enforceDuplicateRules, planRules, plannedLockKeys, scanPlan } from './duplicate.engine.js';
import { subjectValues } from './duplicate.fields.js';
import { normaliseFieldValues, numberKey } from './match/normalise.js';
import { valueKeySql, valueSourceSql } from './match/valueSql.js';
import { fakeSource, fakeTx } from './testing/fakes.js';

/** "Same value" rules on any form field (CRM-462). */

const admin: AuthUser = { id: 1, username: 'asha', role: 'Super Admin' };

const productForm: FormFieldInfo[] = [
    { fieldKey: 'productName', label: 'Product Name', fieldType: 'text', isSystem: true },
    { fieldKey: 'type', label: 'Type', fieldType: 'select', isSystem: true },
    { fieldKey: 'hsnCode', label: 'HSN Code', fieldType: 'text', isSystem: true },
    { fieldKey: 'mrp', label: 'MRP (₹)', fieldType: 'amount', isSystem: true },
    { fieldKey: 'description', label: 'Description', fieldType: 'textarea', isSystem: true },
    { fieldKey: 'cf_serial', label: 'Serial', fieldType: 'text', isSystem: false },
    { fieldKey: 'cf_tags', label: 'Tags', fieldType: 'multiselect', isSystem: false },
    { fieldKey: 'cf_sheet', label: 'Data sheet', fieldType: 'file', isSystem: false },
];
const { fields, unavailable } = buildRuleFieldCatalog({ products: productForm });
const productFields = fields.products;

const valueRule = (field: string, extra: Partial<DuplicateRule> = {}): DuplicateRule => ({
    id: 'r_abcdefghij',
    label: `Same ${field}`,
    enabled: true,
    field,
    method: 'value',
    targets: [{ module: 'products', fields: [field], scope: 'live' }],
    action: 'block',
    onUpdate: 'whenChanged',
    builtIn: false,
    ...extra,
});

describe('rule field catalog', () => {
    it('offers every form field: the fixed ones with their comparisons, the rest as "Same value", files as unavailable', () => {
        assert.deepEqual(productFields.productName.methods, ['exact', 'fuzzyName']);
        assert.deepEqual(productFields.hsnCode.methods, ['exact']);
        assert.deepEqual(productFields.type, { label: 'Type', kind: 'value', methods: ['value'], valueType: 'text' });
        assert.equal(productFields.mrp.valueType, 'number');
        assert.equal(productFields.description.valueType, 'text');
        assert.deepEqual(productFields.cf_tags, { label: 'Tags', kind: 'value', methods: ['value'], valueType: 'options', custom: true });
        assert.equal(productFields.cf_sheet, undefined);
        assert.deepEqual(unavailable.products.map((f) => f.key), ['cf_sheet']);
        // Modules without form fields keep the fixed catalog.
        assert.ok(fields.contacts.mobile);
    });
});

describe('validating "Same value" rules', () => {
    const rules = (...extra: DuplicateRule[]) => [...defaultRulesFor('products'), ...extra];

    it('accepts a rule on a form field, compared with the same field of the same module', () => {
        assert.deepEqual(validateModuleRules('products', rules(valueRule('cf_serial')), { fields: productFields }), []);
        assert.deepEqual(validateModuleRules('products', rules(valueRule('mrp', { action: 'warn' })), { fields: productFields }), []);
    });

    it('refuses another column, another module, a field not on the form and the fixed catalog alone', () => {
        const otherColumn = valueRule('cf_serial', { targets: [{ module: 'products', fields: ['hsnCode'], scope: 'live' }] });
        assert.match(validateModuleRules('products', rules(otherColumn), { fields: productFields })[0].message, /can only be compared on Serial/);
        const unknown = valueRule('cf_gone');
        assert.match(validateModuleRules('products', rules(unknown), { fields: productFields })[0].message, /can't be used/);
        // Without the form's fields (the fixed catalog only) a custom field isn't a rule field.
        assert.match(validateModuleRules('products', rules(valueRule('cf_serial')))[0].message, /can't be used/);
        const wrongMethod = valueRule('hsnCode');
        assert.match(validateModuleRules('products', rules(wrongMethod), { fields: productFields })[0].message, /can't be compared that way/);
    });

    it('describes the rule with the field label and its kind of comparison', () => {
        assert.equal(describeRule(valueRule('mrp'), 'products', fields), 'Compares MRP (₹) with Product Catalog (MRP (₹)): same number');
        assert.equal(describeRule(valueRule('cf_tags'), 'products', fields), 'Compares Tags with Product Catalog (Tags): same options picked');
    });

    it('compiles: a rule whose field left the form is left out, the module keeps its other rules', () => {
        const doc = defaultRulesDoc();
        doc.modules.products = rules(valueRule('cf_serial'), valueRule('cf_gone', { id: 'r_bbbbbbbbbb' }));
        const compiled = compileRulesDoc(doc, fields);
        assert.deepEqual(compiled.fallbacks, []);
        assert.deepEqual(compiled.dropped, [{ module: 'products', ruleId: 'r_bbbbbbbbbb', field: 'cf_gone' }]);
        const serial = compiled.modules.products.find((r) => r.field === 'cf_serial');
        assert.deepEqual(serial?.fieldSpec, { valueType: 'text', custom: true, label: 'Serial' });
    });
});

describe('"Same value" keys', () => {
    it('numbers, dates, ticks, options, linked records, phones and text', () => {
        assert.equal(numberKey('1,250.50'), '1250.5');
        assert.equal(numberKey('100'), '100');
        assert.equal(numberKey('abc'), null);
        assert.deepEqual(normaliseFieldValues('number', { toFixed: () => '', toString: () => '99.00' }), [{ value: '99', key: '99' }]);
        assert.deepEqual(normaliseFieldValues('date', new Date('2026-12-14T00:00:00Z')), [{ value: '2026-12-14', key: '2026-12-14' }]);
        assert.deepEqual(normaliseFieldValues('yesNo', true), [{ value: 'Yes', key: 'yes' }]);
        assert.deepEqual(normaliseFieldValues('yesNo', false), []);
        assert.deepEqual(normaliseFieldValues('options', ['AMC', ' tally ', 'amc']), [{ value: 'AMC, tally, amc', key: 'amc|tally' }]);
        assert.deepEqual(normaliseFieldValues('options', '["Tally","AMC"]'), [{ value: 'Tally, AMC', key: 'amc|tally' }]);
        assert.deepEqual(normaliseFieldValues('record', { id: 'ORG-1', label: 'Acme' }), [{ value: 'Acme', key: 'org-1' }]);
        assert.deepEqual(normaliseFieldValues('phone', '98112 34567'), [{ value: '+919811234567', key: '+919811234567' }]);
        assert.deepEqual(normaliseFieldValues('text', '  Blue Box '), [{ value: 'Blue Box', key: 'blue box' }]);
        assert.deepEqual(normaliseFieldValues('text', ''), []);
    });

    it('reads custom fields from `customFields` and the SQL key from the custom data', () => {
        assert.deepEqual(subjectValues('products', { productName: 'X', customFields: { cf_serial: 'S-1' } }), { productName: 'X', cf_serial: 'S-1' });
        const custom = valueSourceSql('products', 'cf_serial', { custom: true, valueType: 'text' }, 'o');
        assert.ok(custom && 'scalar' in custom && custom.scalar.includes("[cf].[key] = N'cf_serial'"));
        assert.equal(valueKeySql({ scalar: 'o.[mrp]' }, 'number'), "FORMAT(TRY_CONVERT(DECIMAL(38, 10), o.[mrp]), 'G29', 'en-US')");
        assert.equal(valueSourceSql('products', 'notAColumn', { custom: false, valueType: 'text' }, 'o'), null);
        const list = valueSourceSql('leads', 'productCategory', { custom: false, valueType: 'options' }, 'o');
        assert.ok(list && 'list' in list && list.list.includes('o.[productCategoryJson]'));
        assert.match(valueKeySql(list!, 'options'), /STRING_AGG/);
    });

    it('groups in the duplicate finder on the same key', () => {
        const [rule] = withFieldSpecs([valueRule('mrp')], productFields);
        const plan = scanPlan('products', rule);
        assert.equal(plan.supported, true);
        assert.match(plan.supported ? plan.sources[0] : '', /FORMAT\(TRY_CONVERT\(DECIMAL\(38, 10\), o\.\[mrp\]\)/);
        assert.equal(scanPlan('products', valueRule('mrp')).supported, false);
    });
});

describe('enforcing a "Same value" rule', () => {
    afterEach(() => setSnapshotForTests(null));

    it('plans changed values only, locks per field, and blocks a save with the field path (custom fields under customFields)', async () => {
        const [rule] = withFieldSpecs([valueRule('cf_serial')], productFields);
        const plan = planRules([rule], { trigger: 'update', recordId: 'p1' }, { updateMode: 'changedOnly' }, { cf_serial: 'S-1' }, { cf_serial: 's-1' });
        assert.deepEqual(plan, []);
        const created = planRules([rule], { trigger: 'create' }, { updateMode: 'changedOnly' }, { cf_serial: ' S-1 ' }, undefined);
        assert.deepEqual(plannedLockKeys(created), ['dup:value:cf_serial:s-1']);

        const { tx } = fakeTx({ users: [{ username: 'asha', fullName: 'Asha K' }] });
        const { source, requests } = fakeSource([
            { module: 'products', id: 'x1', code: 'PRD-1', name: 'Tally Prime', organizationName: null, assignedTo: null, createdBy: 'asha', values: { cf_serial: 's-1' } },
        ]);
        try {
            await enforceDuplicateRules(tx, { module: 'products', trigger: 'create', values: { productName: 'New', customFields: { cf_serial: 'S-1' } } }, admin, { rules: [rule], source });
            assert.fail('expected a DuplicateError');
        } catch (err) {
            assert.ok(err instanceof DuplicateError, String(err));
            assert.equal(err.code, 'DUPLICATE_RECORD');
            assert.deepEqual(err.errors?.[0].path, ['customFields', 'cf_serial']);
            assert.match(err.message, /Serial/);
            assert.equal(err.duplicates?.matches[0].fieldLabel, 'Serial');
        }
        assert.equal(requests[0].spec?.valueType, 'text');
        assert.deepEqual(requests[0].target.fields, ['cf_serial']);
    });
});
