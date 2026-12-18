import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_FIELDS } from '../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { HttpError } from '../../utils/httpError.js';
import {
    MASS_FIELD_DENYLIST,
    MASS_FIELD_TYPES,
    massSettableFields,
    massValueLabel,
    normalizeMassValue,
    ownerLabelOf,
    sameMassValue,
} from './massAction.fields.js';
import { MASS_MODULE_KEYS, MASS_MODULES } from './massAction.modules.js';

const field = (over: Partial<FormFieldDefinitionDto> & Pick<FormFieldDefinitionDto, 'fieldKey' | 'fieldType'>): FormFieldDefinitionDto =>
    ({
        id: over.fieldKey,
        module: 'leads',
        label: over.fieldKey,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        isRequired: false,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        validationRules: null,
        ...over,
    }) as FormFieldDefinitionDto;

const category = (id: string, options: { value: string; label?: string; isActive?: boolean }[]) => ({
    id,
    key: id,
    options: options.map((o) => ({ value: o.value, label: o.label ?? o.value, isActive: o.isActive ?? true })),
});

const configsOf = (fieldsByModule: Record<string, FormFieldDefinitionDto[]>, categories: unknown[] = []) =>
    ({ fieldsByModule, categories, moduleTabs: {}, moduleSettings: {} }) as unknown as FormConfigsPayload;

/** The built-in fields as a fresh install has them. */
const defaults = configsOf(
    Object.fromEntries(
        MASS_MODULE_KEYS.map((m) => [
            m,
            DEFAULT_FIELDS.filter((f) => f.module === m).map((f) =>
                field({ module: m, fieldKey: f.fieldKey, label: f.label, fieldType: f.fieldType, isRequired: f.isRequired, dropdownCategoryKey: f.dropdownCategoryKey ?? null }),
            ),
        ]),
    ),
);

describe('massSettableFields', () => {
    it('offers no record number, owner, lookup, date-time or file field on any module', () => {
        const never = ['leadCode', 'contactCode', 'accountCode', 'opportunityCode', 'quotationCode', 'productCode', 'ticketNumber', 'contractNumber', 'documentNo', 'assignedTo'];
        for (const module of MASS_MODULE_KEYS) {
            const fields = massSettableFields(module, defaults);
            assert.ok(fields.length > 0, `${module} has settable fields`);
            for (const f of fields) {
                assert.ok(MASS_FIELD_TYPES.has(f.fieldType), `${module}.${f.key} is ${f.fieldType}`);
                assert.ok(!never.includes(f.key), `${module}.${f.key}`);
                assert.ok(!MASS_FIELD_DENYLIST[module].includes(f.key), `${module}.${f.key} is denylisted`);
            }
        }
    });

    it('never offers two fields with the same label (fields named alike carry their section)', () => {
        for (const module of MASS_MODULE_KEYS) {
            const labels = massSettableFields(module, defaults).map((f) => f.label.toLowerCase());
            assert.equal(new Set(labels).size, labels.length, `${module}: ${labels.filter((l, i) => labels.indexOf(l) !== i).join(', ')}`);
        }
        const configs = configsOf({
            leads: [
                field({ fieldKey: 'plant_region', fieldType: 'text', isSystem: false, label: 'Region', sectionLabel: 'PLANT' }),
                field({ fieldKey: 'office_region', fieldType: 'text', isSystem: false, label: 'Region', sectionLabel: 'Head Office' }),
            ],
        });
        assert.deepEqual(
            massSettableFields('leads', configs).map((f) => f.label),
            ['Region (Head Office)', 'Region (Plant)'],
        );
    });

    it('keeps the side-effect fields of each module out and plain dropdowns in', () => {
        const keys = (module: (typeof MASS_MODULE_KEYS)[number]) => massSettableFields(module, defaults).map((f) => f.key);
        const leads = keys('leads');
        for (const denied of ['status', 'customerResponse', 'nextFollowupDate', 'leadSource', 'name', 'mobile', 'emailAddress', 'primaryCountry', 'remarks']) {
            assert.ok(!leads.includes(denied), `leads.${denied}`);
        }
        for (const allowed of ['designation', 'department', 'leadType', 'turnover', 'productCategory']) assert.ok(leads.includes(allowed), `leads.${allowed}`);
        const opps = keys('opportunities');
        for (const denied of ['salesStage', 'productCategory', 'customerResponse', 'nextFollowupDate', 'commissionAmount', 'leadSource', 'addDocument', 'documentDate']) {
            assert.ok(!opps.includes(denied), `opportunities.${denied}`);
        }
        assert.ok(opps.includes('invoiceDate'));
        const quotes = keys('quotations');
        for (const denied of ['quoteStage', 'quotationDate', 'validationPeriod', 'validUntil', 'opportunity', 'productCategory']) {
            assert.ok(!quotes.includes(denied), `quotations.${denied}`);
        }
        assert.ok(!keys('contacts').includes('isPrimaryContact'), 'contacts.isPrimaryContact');
        const activities = keys('activities');
        for (const denied of ['status', 'startAt', 'endAt', 'attendees', 'allDay']) assert.ok(!activities.includes(denied), `activities.${denied}`);
        assert.ok(activities.includes('reminder'));
        const orgs = keys('organizations');
        assert.ok(!orgs.includes('customerType') && orgs.includes('accountStatus'));
        const products = keys('products');
        assert.ok(!products.includes('cost') && !products.includes('mrp') && !products.includes('status') && products.includes('manufacturer'));
    });

    it('includes active custom fields of a settable type, not archived, hidden or lookup ones', () => {
        const configs = configsOf({
            leads: [
                field({ fieldKey: 'region', fieldType: 'select', isSystem: false, label: 'Region', dropdownCategoryKey: 'lead_region', isRequired: true }),
                field({ fieldKey: 'old_note', fieldType: 'text', isSystem: false, isActive: false }),
                field({ fieldKey: 'hidden_text', fieldType: 'text', isSystem: false, isVisibleInForm: false }),
                field({ fieldKey: 'when', fieldType: 'datetime', isSystem: false }),
                // A custom key spelled like a denylisted built-in is still a custom field.
                field({ fieldKey: 'status', fieldType: 'text', isSystem: false, label: 'Custom Status' }),
                field({ fieldKey: 'status', fieldType: 'select' }),
            ],
        });
        assert.deepEqual(massSettableFields('leads', configs), [
            { key: 'status', label: 'Custom Status', fieldType: 'text', isCustom: true, isRequired: false, dropdownCategoryKey: null },
            { key: 'region', label: 'Region', fieldType: 'select', isCustom: true, isRequired: true, dropdownCategoryKey: 'lead_region' },
        ]);
    });
});

describe('sub-opportunity fields a workflow sets (CRM-640)', () => {
    it('offers only Invoice No and Invoice Date, from its fixed list (it has no form)', () => {
        assert.deepEqual(
            massSettableFields('sub-opportunities', configsOf({})).map((f) => [f.key, f.fieldType]),
            [
                ['invoiceDate', 'date'],
                ['invoiceNo', 'text'],
            ],
        );
        assert.equal(ownerLabelOf('sub-opportunities', configsOf({}), true), 'Assigned To');
    });
});

describe('ownerLabelOf', () => {
    it('uses the form label of Assigned To, and has none for products', () => {
        const configs = configsOf({ contracts: [field({ module: 'contracts', fieldKey: 'assignedTo', fieldType: 'lookup', label: 'Contract Manager' })], leads: [] });
        assert.equal(ownerLabelOf('contracts', configs, MASS_MODULES.contracts.hasOwner), 'Contract Manager');
        assert.equal(ownerLabelOf('leads', configs, true), 'Assigned To');
        assert.equal(ownerLabelOf('products', configs, MASS_MODULES.products.hasOwner), null);
    });
});

describe('normalizeMassValue', () => {
    const configs = configsOf({}, [category('cat-region', [{ value: 'north', label: 'North' }, { value: 'south', label: 'South' }, { value: 'old', isActive: false }])]);
    const select = field({ fieldKey: 'region', fieldType: 'select', dropdownCategoryId: 'cat-region', isSystem: false });
    const multi = field({ fieldKey: 'regions', fieldType: 'multiselect', dropdownCategoryId: 'cat-region', isSystem: false });
    const today = '2026-12-02';
    const fails = (fn: () => unknown, pattern: RegExp) =>
        assert.throws(fn, (err: unknown) => err instanceof HttpError && err.statusCode === 400 && err.code === 'VALIDATION_ERROR' && pattern.test(err.message) && err.errors?.[0].path[0] === 'value');

    it('takes an active option value, not a label or an archived option', () => {
        assert.equal(normalizeMassValue(select, ' north ', configs, today), 'north');
        fails(() => normalizeMassValue(select, 'North', configs, today), /not an available option/);
        fails(() => normalizeMassValue(select, 'old', configs, today), /not an available option/);
        assert.deepEqual(normalizeMassValue(multi, ['north', 'south', 'north'], configs, today), ['north', 'south']);
        fails(() => normalizeMassValue(multi, ['north', 'old'], configs, today), /"old"/);
        fails(() => normalizeMassValue(multi, 'north', configs, today), /list/);
    });

    it('clears an optional field and refuses to clear a required one', () => {
        assert.equal(normalizeMassValue(select, null, configs, today), null);
        assert.deepEqual(normalizeMassValue(multi, [], configs, today), []);
        assert.equal(normalizeMassValue(field({ fieldKey: 'dnc', fieldType: 'checkbox' }), null, configs, today), false);
        fails(() => normalizeMassValue({ ...select, isRequired: true }, null, configs, today), /can't be cleared/);
        fails(() => normalizeMassValue({ ...select, isRequired: true }, '  ', configs, today), /can't be cleared/);
    });

    it('checks checkboxes, dates and numbers', () => {
        const checkbox = field({ fieldKey: 'dnc', fieldType: 'checkbox' });
        assert.equal(normalizeMassValue(checkbox, true, configs, today), true);
        fails(() => normalizeMassValue(checkbox, 'yes', configs, today), /Yes or No/);
        const customDate = field({ fieldKey: 'due', fieldType: 'date', isSystem: false });
        assert.equal(normalizeMassValue(customDate, '2026-12-02', configs, today), '2026-12-02');
        fails(() => normalizeMassValue(customDate, '2026-12-01', configs, today), /past/);
        fails(() => normalizeMassValue(customDate, '2026-02-31', configs, today), /date/);
        // Built-in dates are checked by the module's own rules, per record.
        assert.equal(normalizeMassValue(field({ fieldKey: 'invoiceDate', fieldType: 'date' }), '2025-01-01', configs, today), '2025-01-01');
        assert.equal(normalizeMassValue(field({ fieldKey: 'n', fieldType: 'number' }), -3.5, configs, today), '-3.5');
        assert.equal(normalizeMassValue(field({ fieldKey: 'p', fieldType: 'percentage' }), '12.5', configs, today), '12.5');
        fails(() => normalizeMassValue(field({ fieldKey: 'p', fieldType: 'percentage' }), 120, configs, today), /between 0 and 100/);
        fails(() => normalizeMassValue(field({ fieldKey: 'a', fieldType: 'amount' }), 1.234, configs, today), /2 decimals/);
        fails(() => normalizeMassValue(field({ fieldKey: 'n', fieldType: 'number' }), 'abc', configs, today), /number/);
    });

    it('trims text, uppercases uppercase fields and leaves long text unlimited', () => {
        assert.equal(normalizeMassValue(field({ fieldKey: 'code', fieldType: 'uppercase' }), ' ab12 ', configs, today), 'AB12');
        fails(() => normalizeMassValue(field({ fieldKey: 't', fieldType: 'text' }), 'x'.repeat(501), configs, today), /500/);
        assert.equal((normalizeMassValue(field({ fieldKey: 'notes', fieldType: 'textarea' }), 'x'.repeat(20_000), configs, today) as string).length, 20_000);
        fails(() => normalizeMassValue(field({ fieldKey: 'e', fieldType: 'email' }), 'not-an-email', configs, today), /email/);
    });

    it('labels the value with option labels for the history', () => {
        assert.equal(massValueLabel(multi, ['north', 'south'], configs), 'North, South');
        assert.equal(massValueLabel(field({ fieldKey: 'dnc', fieldType: 'checkbox' }), false, configs), 'No');
    });
});

describe('sameMassValue', () => {
    it('compares the way the record stores the value', () => {
        assert.ok(sameMassValue('select', ' north', 'north'));
        assert.ok(!sameMassValue('select', 'south', 'north'));
        assert.ok(sameMassValue('multiselect', ['b', 'a'], ['a', 'b']));
        assert.ok(!sameMassValue('multiselect', ['a'], ['a', 'b']));
        assert.ok(sameMassValue('checkbox', 'true', true));
        assert.ok(sameMassValue('checkbox', null, false));
        assert.ok(sameMassValue('number', '1,200', '1200'));
        assert.ok(sameMassValue('date', '2026-12-02T00:00:00.000Z', '2026-12-02'));
        assert.ok(sameMassValue('text', '', null));
        assert.ok(sameMassValue('multiselect', [], []));
        assert.ok(!sameMassValue('text', 'x', null));
    });
});
