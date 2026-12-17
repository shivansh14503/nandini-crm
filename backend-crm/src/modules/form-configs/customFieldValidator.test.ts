import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { buildModuleFieldConfig, checkModulePayload, configuredRequiredIssues, runWithChangedCustomFieldsRequired, type ModuleFieldConfig } from './customFieldValidator.js';
import { NOT_REQUIRED_ON_CREATE } from './formConfig.defaults.js';
import { MOVED_FORM_RULES } from './fieldRules.setting.js';
import type { DropdownCategoryDto, FormConfigsPayload, FormFieldDefinitionDto } from './formConfig.service.js';

function field(overrides: Partial<FormFieldDefinitionDto> & Pick<FormFieldDefinitionDto, 'fieldKey'>): FormFieldDefinitionDto {
    return {
        id: overrides.fieldKey,
        module: 'contacts',
        label: overrides.fieldKey,
        fieldType: 'text',
        tabKey: 'overview',
        tabLabel: null,
        sectionKey: 'details',
        sectionLabel: 'Details',
        defaultSectionKey: null,
        defaultTabKey: null,
        sortOrder: 0,
        fieldSize: null,
        placeholder: null,
        hint: null,
        defaultValue: null,
        isRequired: false,
        isCoreLocked: false,
        isSystem: false,
        isActive: true,
        isVisibleInForm: true,
        isVisibleInDrawer: true,
        opensRecordInNewTab: false,
        recordLink: null,
        isVisibleInConvert: false,
        convertIsRequired: null,
        convertFieldSize: null,
        convertSortOrder: null,
        convertSectionKey: null,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        validationRules: null,
        isDeleted: false,
        sharedFieldId: null,
        ...overrides,
    };
}

const regionCategory: DropdownCategoryDto = {
    id: 'cat-region',
    key: 'region',
    label: 'Region',
    module: 'contacts',
    description: '',
    isSystem: false,
    appRequired: false,
    fixedOptions: false,
    lockReason: null,
    usedBy: [],
    options: [
        { id: 'o1', categoryId: 'cat-region', value: 'North', label: 'North', meta: null, sortOrder: 1, isActive: true, isSystem: false, isDefault: false },
        { id: 'o2', categoryId: 'cat-region', value: 'South', label: 'South', meta: null, sortOrder: 2, isActive: true, isSystem: false, isDefault: false },
        { id: 'o3', categoryId: 'cat-region', value: 'Legacy', label: 'Legacy', meta: null, sortOrder: 3, isActive: false, isSystem: false, isDefault: false },
    ],
};

function configWith(fields: FormFieldDefinitionDto[]): ModuleFieldConfig {
    const payload = {
        categories: [regionCategory],
        fieldsByModule: { contacts: fields },
        moduleTabs: {},
    } as unknown as FormConfigsPayload;
    return buildModuleFieldConfig(payload, 'contacts');
}

/** Runs the check expecting a 400 VALIDATION_ERROR; returns its field errors. */
function issuesOf(fn: () => unknown) {
    try {
        fn();
    } catch (err) {
        assert.ok(err instanceof HttpError, 'expected an HttpError');
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, 'VALIDATION_ERROR');
        return err.errors ?? [];
    }
    assert.fail('expected a validation error');
}

describe('checkModulePayload: required fields', () => {
    const config = configWith([
        field({ fieldKey: 'cf_region', label: 'Region', fieldType: 'select', dropdownCategoryId: 'cat-region', isRequired: true }),
        field({ fieldKey: 'cf_consent', label: 'Consent', fieldType: 'checkbox', isRequired: true }),
        field({ fieldKey: 'designation', label: 'Designation', isSystem: true, isRequired: true }),
        field({ fieldKey: 'cf_hidden', label: 'Hidden', isRequired: true, isVisibleInForm: false }),
        field({ fieldKey: 'cf_archived', label: 'Archived', isRequired: true, isActive: false }),
    ]);

    it('reports every missing required field with its RHF path', () => {
        const issues = issuesOf(() => checkModulePayload(config, {}, {}));
        assert.deepEqual(
            issues.map((i) => i.path),
            [['customFields', 'cf_region'], ['customFields', 'cf_consent'], ['designation']],
        );
        assert.equal(issues[1].message, 'Consent must be checked.');
        assert.equal(issues[2].message, 'Designation is required.');
    });

    it('treats blank strings and empty arrays as missing', () => {
        const issues = issuesOf(() => checkModulePayload(config, { designation: '   ' }, { cf_region: '', cf_consent: true }));
        assert.deepEqual(issues.map((i) => i.path.join('.')), ['customFields.cf_region', 'designation']);
    });

    it('passes when filled, never requiring hidden or archived fields', () => {
        const result = checkModulePayload(config, { designation: 'CFO' }, { cf_region: 'North', cf_consent: true });
        assert.deepEqual(result, { cf_region: 'North', cf_consent: true });
    });

    it('on updates, only requires what the request submitted', () => {
        // A stage-only patch: neither customFields nor designation was sent.
        assert.doesNotThrow(() => checkModulePayload(config, {}, {}, { submittedKeys: new Set(['salesStage']) }));
        const issues = issuesOf(() => checkModulePayload(config, {}, {}, { submittedKeys: new Set(['designation']) }));
        assert.deepEqual(issues.map((i) => i.path.join('.')), ['designation']);
    });

    it('with changedCustomFieldsOnly (mass updates), requires only the custom fields the write changes', () => {
        const stored = { cf_region: '', cf_consent: false };
        const submittedKeys = new Set(['customFields']);
        // Setting Consent while Region has always been empty: only Consent is checked.
        const result = checkModulePayload(config, {}, { ...stored, cf_consent: true }, { submittedKeys, previousCustomFields: stored, changedCustomFieldsOnly: true });
        assert.deepEqual(result, { cf_region: '', cf_consent: true });
        // Clearing a required custom field is still refused.
        const issues = issuesOf(() =>
            checkModulePayload(config, {}, { cf_region: '', cf_consent: true }, { submittedKeys, previousCustomFields: { cf_region: 'North', cf_consent: true }, changedCustomFieldsOnly: true }),
        );
        assert.deepEqual(issues.map((i) => i.path.join('.')), ['customFields.cf_region']);
        // Off by default: a form save still requires every required custom field.
        assert.equal(issuesOf(() => checkModulePayload(config, {}, { ...stored, cf_consent: true }, { submittedKeys, previousCustomFields: stored })).length, 1);
    });

    it('turns changedCustomFieldsOnly on inside runWithChangedCustomFieldsRequired', async () => {
        const stored = { cf_region: '', cf_consent: false };
        const check = () => checkModulePayload(config, {}, { ...stored, cf_consent: true }, { submittedKeys: new Set(['customFields']), previousCustomFields: stored });
        await runWithChangedCustomFieldsRequired(async () => {
            await Promise.resolve();
            assert.doesNotThrow(check);
        });
        assert.throws(check);
    });
});

describe('checkModulePayload: fields the form hides for the record (notApplicableKeys)', () => {
    const config = configWith([
        field({ fieldKey: 'location', label: 'Location', isSystem: true, isRequired: true, validationRules: { minLength: 5 } }),
        field({ fieldKey: 'remarks', label: 'Remarks', isSystem: true, isRequired: true }),
        field({ fieldKey: 'cf_location', label: 'Custom Location', isRequired: true }),
    ]);
    const notApplicableKeys = new Set(['location', 'cf_location']);

    it('skips the required and rule checks of those built-in fields only', () => {
        // Location (a built-in the form hides, e.g. on a Note) is neither required nor rule-checked; Remarks still is.
        const issues = issuesOf(() => checkModulePayload(config, { location: 'x' }, {}, { notApplicableKeys }));
        assert.deepEqual(issues.map((i) => i.path.join('.')), ['remarks', 'customFields.cf_location']);
        assert.doesNotThrow(() => checkModulePayload(config, { remarks: 'Called back' }, { cf_location: 'Pune' }, { notApplicableKeys }));
    });

    it('changes nothing when not given', () => {
        const issues = issuesOf(() => checkModulePayload(config, { remarks: 'Called back' }, { cf_location: 'Pune' }));
        assert.deepEqual(issues.map((i) => i.path.join('.')), ['location']);
    });
});

describe('checkModulePayload: formats and rules', () => {
    const cases: [FormFieldDefinitionDto['fieldType'], unknown, unknown][] = [
        ['email', 'a@b.co', 'not-an-email'],
        ['phone', '+919811234567', '9811234567'],
        ['number', '-12.5', '12a'],
        ['amount', '1999.99', '-5'],
        ['percentage', '100', '101'],
        ['pincode', '110001', '1'],
        ['date', '2099-11-06', '06/11/2099'],
        ['checkbox', false, 'yes'],
        ['multiselect', ['a'], 'a'],
        ['recordlink', { id: 'org-1', label: 'Acme' }, 'Acme'],
    ];
    for (const [fieldType, valid, invalid] of cases) {
        it(`validates ${fieldType}`, () => {
            const config = configWith([field({ fieldKey: 'cf_x', label: 'X', fieldType })]);
            assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_x: valid }));
            const issues = issuesOf(() => checkModulePayload(config, {}, { cf_x: invalid }));
            assert.deepEqual(issues[0].path, ['customFields', 'cf_x']);
        });
    }

    it('stores a Record link as its id and name only, and treats a cleared picker as empty (CRM-395)', () => {
        const config = configWith([
            field({ fieldKey: 'cf_org', label: 'Partner', fieldType: 'recordlink', validationRules: { linkModule: 'organizations' }, isRequired: true }),
        ]);
        assert.deepEqual(checkModulePayload(config, {}, { cf_org: { id: ' org-1 ', label: 'Acme ', extra: 1 } }), { cf_org: { id: 'org-1', label: 'Acme' } });
        assert.deepEqual(issuesOf(() => checkModulePayload(config, {}, { cf_org: { id: '', label: '' } }))[0].message, 'Partner is required.');
        assert.equal(issuesOf(() => checkModulePayload(config, {}, { cf_org: { label: 'Acme' } }))[0].message, 'Partner must be a record picked from the list.');
        assert.equal(issuesOf(() => checkModulePayload(config, {}, { cf_org: ['org-1'] }))[0].message, 'Partner must be a record picked from the list.');
    });

    it('caps text length like the form; long text (textarea) has no limit', () => {
        const config = configWith([field({ fieldKey: 'cf_t', fieldType: 'text' }), field({ fieldKey: 'cf_a', fieldType: 'textarea' })]);
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_t: 'x'.repeat(500), cf_a: 'x'.repeat(50_000) }));
        const issues = issuesOf(() => checkModulePayload(config, {}, { cf_t: 'x'.repeat(501), cf_a: 'x'.repeat(50_000) }));
        assert.deepEqual(issues.map((i) => i.path?.at(-1)), ['cf_t']);
    });

    it('applies validationRules min / max / minLength / maxLength / pattern', () => {
        const config = configWith([
            field({ fieldKey: 'cf_qty', label: 'Qty', fieldType: 'number', validationRules: { min: 1, max: '10' } }),
            field({ fieldKey: 'cf_code', label: 'Code', validationRules: { minLength: 3, maxLength: 5, pattern: '[A-Z]+' } }),
        ]);
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_qty: '5', cf_code: 'ABCD' }));
        const issues = issuesOf(() => checkModulePayload(config, {}, { cf_qty: 11, cf_code: 'AB' }));
        assert.deepEqual(issues.map((i) => i.message), ['Qty must be at most 10.', 'Code must have at least 3 characters.']);
        // The pattern describes the whole value.
        assert.equal(issuesOf(() => checkModulePayload(config, {}, { cf_code: 'ABc' }))[0].message, 'Code is not in the expected format.');
    });

    it('ignores invalid or oversized admin patterns instead of failing every write', () => {
        const config = configWith([
            field({ fieldKey: 'cf_a', validationRules: { pattern: '([' } }),
            field({ fieldKey: 'cf_b', validationRules: { pattern: 'a'.repeat(500) } }),
        ]);
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_a: 'anything', cf_b: 'anything' }));
    });

    it('applies rules to built-in fields an admin configured', () => {
        const config = configWith([field({ fieldKey: 'designation', label: 'Designation', isSystem: true, validationRules: { maxLength: 3 } })]);
        assert.equal(issuesOf(() => checkModulePayload(config, { designation: 'Chief' }, {}))[0].path[0], 'designation');
    });
});

describe('checkModulePayload: past dates', () => {
    const config = configWith([field({ fieldKey: 'cf_visit', label: 'Site Visit', fieldType: 'date' })]);
    const now = '2026-11-13T15:10';

    it('rejects a custom date before today and accepts today onwards', () => {
        assert.equal(issuesOf(() => checkModulePayload(config, {}, { cf_visit: '2026-11-12' }, { now }))[0].message, 'Site Visit cannot be in the past.');
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_visit: '2026-11-13' }, { now }));
    });

    it('keeps an unchanged stored date and lets imports load past dates', () => {
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_visit: '2025-01-01' }, { now, previousCustomFields: { cf_visit: '2025-01-01' } }));
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_visit: '2025-01-01' }, { now, allowPastDates: true }));
    });
});

describe('checkModulePayload: dropdown options', () => {
    const config = configWith([
        field({ fieldKey: 'cf_region', label: 'Region', fieldType: 'select', dropdownCategoryId: 'cat-region' }),
        field({ fieldKey: 'cf_regions', label: 'Regions', fieldType: 'multiselect', dropdownCategoryId: 'cat-region' }),
    ]);

    it('accepts active options only', () => {
        assert.doesNotThrow(() => checkModulePayload(config, {}, { cf_region: 'North', cf_regions: ['North', 'South'] }));
        const issues = issuesOf(() => checkModulePayload(config, {}, { cf_region: 'East', cf_regions: ['North', 'West', 'Legacy'] }));
        assert.equal(issues[0].message, 'Region: "East" is not an available option.');
        assert.equal(issues[1].message, 'Regions: "West", "Legacy" are not available options.');
    });

    it('keeps a stored value whose option was since archived', () => {
        const previousCustomFields = { cf_region: 'Legacy', cf_regions: ['Legacy'] };
        assert.doesNotThrow(() =>
            checkModulePayload(config, {}, { cf_region: 'Legacy', cf_regions: ['Legacy', 'North'] }, { previousCustomFields }),
        );
        // ...but an archived option can't be newly picked.
        assert.throws(() => checkModulePayload(config, {}, { cf_region: 'Legacy' }, { previousCustomFields: { cf_region: 'North' } }), HttpError);
    });
});

describe('checkModulePayload: stored values and unknown keys', () => {
    it('skips format checks for unchanged stored values on update', () => {
        const config = configWith([field({ fieldKey: 'cf_email', fieldType: 'email' })]);
        assert.doesNotThrow(() =>
            checkModulePayload(config, {}, { cf_email: 'legacy value' }, { previousCustomFields: { cf_email: 'legacy value' }, submittedKeys: new Set() }),
        );
        assert.throws(() => checkModulePayload(config, {}, { cf_email: 'still bad' }, { previousCustomFields: { cf_email: 'legacy value' } }), HttpError);
    });

    it('drops keys that are not custom fields of the module, keeping archived and hidden values', () => {
        const config = configWith([
            field({ fieldKey: 'cf_active' }),
            field({ fieldKey: 'cf_archived', isActive: false }),
            field({ fieldKey: 'cf_hidden', isVisibleInForm: false }),
            field({ fieldKey: 'designation', isSystem: true }),
        ]);
        const result = checkModulePayload(config, {}, {
            cf_active: 'a',
            cf_archived: 'b',
            cf_hidden: 'c',
            cf_unknown: 'd',
            designation: 'smuggled',
            __proto_like: 'e',
        });
        assert.deepEqual(result, { cf_active: 'a', cf_archived: 'b', cf_hidden: 'c' });
    });

    it('normalizes uppercase fields', () => {
        const config = configWith([field({ fieldKey: 'cf_code', fieldType: 'uppercase' })]);
        assert.deepEqual(checkModulePayload(config, {}, { cf_code: 'ab12' }), { cf_code: 'AB12' });
    });

    it('returns an empty bag when no custom fields were sent', () => {
        assert.deepEqual(checkModulePayload(configWith([]), {}, undefined), {});
    });
});

describe('configuredRequiredIssues (fields another form collects, e.g. Convert Lead)', () => {
    const config = configWith([
        field({ fieldKey: 'type', label: 'Type', isSystem: true, isRequired: true }),
        field({ fieldKey: 'leadSource', label: 'Lead Source', isSystem: true, isRequired: false }),
        field({ fieldKey: 'commission', label: 'Commission', isSystem: true, isRequired: true, isVisibleInForm: false }),
    ]);
    const paths = { type: 'type', leadSource: 'opportunityLeadSource', commission: 'commission' };

    it("reports required built-in fields under the other form's names", () => {
        const issues = configuredRequiredIssues(config, { type: '', leadSource: '' }, paths);
        assert.deepEqual(issues, [{ path: ['type'], message: 'Type is required.' }]);
    });

    it('ignores optional and hidden fields, and passes filled values', () => {
        assert.deepEqual(configuredRequiredIssues(config, { type: 'New Business' }, paths), []);
    });
});

describe('checkModulePayload: custom field keys', () => {
    it('keeps values of configured fields and drops anything else', () => {
        const config = configWith([field({ fieldKey: 'cf_po_number', label: 'PO Number' })]);
        assert.deepEqual(checkModulePayload(config, {}, { cf_po_number: 'PO-1', poNumber: 'x', stray: 'y' }), { cf_po_number: 'PO-1' });
    });
});

describe('built-in rules seeded as Field Rules (CRM-410)', () => {
    const option = (categoryId: string, value: string, sortOrder: number) => ({ id: `${categoryId}-${value}`, categoryId, value, label: value, meta: null, sortOrder, isActive: true, isSystem: false, isDefault: false });
    const yesNo: DropdownCategoryDto = { ...regionCategory, id: 'cat-yes-no', key: 'yes_no', label: 'Yes / No', options: [option('cat-yes-no', 'Yes', 1), option('cat-yes-no', 'No', 2)] };
    const stages: DropdownCategoryDto = { ...regionCategory, id: 'cat-stage', key: 'stage', label: 'Stage', options: [option('cat-stage', 'Demo', 1), option('cat-stage', 'PO', 2)] };
    const addDocument = field({ fieldKey: 'addDocument', label: 'Add Document', fieldType: 'select', isSystem: true, dropdownCategoryId: 'cat-yes-no', dropdownCategoryKey: 'yes_no' });
    const salesStage = field({ fieldKey: 'salesStage', label: 'Sales Stage', fieldType: 'select', isSystem: true, dropdownCategoryId: 'cat-stage', dropdownCategoryKey: 'stage' });
    const documentNo = field({ fieldKey: 'documentNo', label: 'Document No', isSystem: true, isRequired: true });
    const referredBy = field({ fieldKey: 'referredBy', label: 'Referred By', fieldType: 'lookup', isSystem: true, recordLink: { idKey: 'referredById', module: 'referrals' } } as Partial<FormFieldDefinitionDto> & { fieldKey: string });
    const rules = [
        {
            id: 'document-details',
            name: 'Document details',
            enabled: true,
            when: { match: 'all', conditions: [{ field: 'addDocument', op: 'in', values: ['Yes'] }] },
            actions: [{ type: 'show', fields: ['documentNo', 'referredBy'], clear: true }],
        },
        {
            id: 'document-at-po',
            name: 'Document at PO',
            enabled: true,
            when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['PO'] }] },
            actions: [{ type: 'set_value', fields: ['addDocument'], value: 'Yes', lock: true, message: 'Add Document must be Yes when Sales Stage is PO.' }],
        },
    ];
    const config = buildModuleFieldConfig(
        {
            categories: [regionCategory, yesNo, stages],
            fieldsByModule: { contacts: [addDocument, salesStage, documentNo, referredBy] },
            moduleTabs: {},
            moduleSettings: { contacts: { fieldRules: rules } },
        } as unknown as FormConfigsPayload,
        'contacts'
    );

    it('a field shown only by a rule is not asked for while hidden, even when Required', () => {
        assert.doesNotThrow(() => checkModulePayload(config, { addDocument: 'No' }, {}));
        assert.doesNotThrow(() => checkModulePayload(config, {}, {}));
    });

    it('is asked for once the rule shows it', () => {
        assert.throws(() => checkModulePayload(config, { addDocument: 'Yes' }, {}), HttpError);
        assert.doesNotThrow(() => checkModulePayload(config, { addDocument: 'Yes', documentNo: 'PO-1' }, {}));
    });

    it('empties the values a clearing rule hides, with the linked record id', () => {
        const input: Record<string, unknown> = { addDocument: 'No', documentNo: 'PO-1', referredBy: 'Asha', referredById: 'r1' };
        checkModulePayload(config, input, {}, { clearInto: input });
        assert.deepEqual(input, { addDocument: 'No', documentNo: null, referredBy: null, referredById: null });
    });

    it('refuses any other value for a locked filled-in value, with its own message', () => {
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { salesStage: 'PO', addDocument: 'No' }, {})), [
            { path: ['addDocument'], message: 'Add Document must be Yes when Sales Stage is PO.' },
        ]);
        assert.doesNotThrow(() => checkModulePayload(config, { salesStage: 'PO', addDocument: 'Yes', documentNo: 'D-1' }, {}));
    });
});

describe('coded rules moved into Field Rules (CRM-607)', () => {
    const option = (categoryId: string, value: string, sortOrder: number) => ({ id: `${categoryId}-${value}`, categoryId, value, label: value, meta: null, sortOrder, isActive: true, isSystem: false, isDefault: false });
    const yesNo: DropdownCategoryDto = { ...regionCategory, id: 'cat-yes-no', key: 'yes_no', label: 'Yes / No', options: [option('cat-yes-no', 'Yes', 1), option('cat-yes-no', 'No', 2)] };
    const types: DropdownCategoryDto = { ...regionCategory, id: 'cat-type', key: 'commission_type', label: 'Commission Type', options: [option('cat-type', 'Self', 1), option('cat-type', 'Other', 2)] };
    const select = (fieldKey: string, label: string, category: DropdownCategoryDto) =>
        field({ fieldKey, label, module: 'opportunities', fieldType: 'select', isSystem: true, dropdownCategoryId: category.id, dropdownCategoryKey: category.key });
    const fields = [
        select('commission', 'Commission', yesNo),
        field({ fieldKey: 'commissionAmount', label: 'Commission Amount', module: 'opportunities', fieldType: 'amount', isSystem: true }),
        select('commissionType', 'Commission Type', types),
        field({ fieldKey: 'bankName', label: 'Bank Name', module: 'opportunities', isSystem: true }),
    ];
    const opportunityRules = [
        ...(MOVED_FORM_RULES.opportunities ?? []),
        {
            id: 'payee-bank-for-other',
            name: 'Payee bank details for Commission Type Other',
            enabled: true,
            when: { match: 'all' as const, conditions: [{ field: 'commissionType', op: 'in' as const, values: ['Other'] }] },
            actions: [
                { type: 'show' as const, fields: ['bankName'], clear: true },
                { type: 'require' as const, fields: ['bankName'] },
            ],
        },
    ];
    const config = buildModuleFieldConfig(
        {
            categories: [yesNo, types],
            fieldsByModule: { opportunities: fields },
            moduleTabs: {},
            moduleSettings: { opportunities: { fieldRules: opportunityRules } },
        } as unknown as FormConfigsPayload,
        'opportunities',
    );

    it('fills in Commission Type from the amount when the save leaves it out (Self up to 1,000, Other above)', () => {
        const small: Record<string, unknown> = { commission: 'Yes', commissionAmount: 1000 };
        checkModulePayload(config, small, {}, { clearInto: small });
        assert.equal(small.commissionType, 'Self');
        const large: Record<string, unknown> = { commission: 'Yes', commissionAmount: 1000.01, bankName: 'HDFC Bank' };
        checkModulePayload(config, large, {}, { clearInto: large });
        assert.equal(large.commissionType, 'Other');
        const none: Record<string, unknown> = { commission: 'No', commissionAmount: 5000 };
        checkModulePayload(config, none, {}, { clearInto: none });
        assert.equal(none.commissionType, undefined);
    });

    it('runs the rules again on a filled-in value: Other asks for the payee bank details', () => {
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { commission: 'Yes', commissionAmount: 5000 }, {}, { clearInto: {} })), [
            { path: ['bankName'], message: 'Bank Name is required.' },
        ]);
    });

    it('moves a stored type with the amount on an edit that sends only the amount', () => {
        const merged: Record<string, unknown> = { commission: 'Yes', commissionAmount: 500, commissionType: 'Other', bankName: 'HDFC Bank' };
        checkModulePayload(config, merged, {}, { clearInto: merged, submittedKeys: new Set(['commissionAmount']), previousCustomFields: {} });
        assert.equal(merged.commissionType, 'Self');
        assert.equal(merged.bankName, null);
    });

    it('leaves a record alone on an edit that touches neither the amount nor the type', () => {
        const merged: Record<string, unknown> = { commission: 'Yes', commissionAmount: 500, commissionType: 'Other', bankName: 'HDFC Bank' };
        checkModulePayload(config, merged, {}, { clearInto: merged, submittedKeys: new Set(['remarks']), previousCustomFields: {} });
        assert.equal(merged.commissionType, 'Other');
    });

    it('refuses another type sent with the save', () => {
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { commission: 'Yes', commissionAmount: 500, commissionType: 'Other', bankName: 'X' }, {})), [
            { path: ['commissionType'], message: 'Commission Type must be Self here.' },
        ]);
    });

    const ruledConfig = (module: 'products' | 'contracts' | 'quotations' | 'development-projects', moduleFields: FormFieldDefinitionDto[], categories: DropdownCategoryDto[] = []) =>
        buildModuleFieldConfig(
            {
                categories,
                fieldsByModule: { [module]: moduleFields },
                moduleTabs: {},
                moduleSettings: { [module]: { fieldRules: MOVED_FORM_RULES[module] } },
            } as unknown as FormConfigsPayload,
            module,
        );

    it('products: Contract Title shown, required and emptied by Contract Create; MSP within MRP', () => {
        const config = ruledConfig(
            'products',
            [
                select('contractCreate', 'Contract Create', yesNo),
                field({ fieldKey: 'contractTitle', label: 'Contract Title', isSystem: true }),
                field({ fieldKey: 'mrp', label: 'MRP', fieldType: 'amount', isSystem: true }),
                field({ fieldKey: 'msp', label: 'MSP', fieldType: 'amount', isSystem: true }),
            ],
            [yesNo],
        );
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { contractCreate: 'Yes', mrp: '100', msp: '150' }, {})), [
            { path: ['contractTitle'], message: 'Contract Title is required.' },
            { path: ['msp'], message: 'MSP (minimum selling price) cannot exceed MRP.' },
        ]);
        const input: Record<string, unknown> = { contractCreate: 'No', contractTitle: 'Tally AMC', mrp: '100', msp: '100' };
        checkModulePayload(config, input, {}, { clearInto: input });
        assert.equal(input.contractTitle, null);
    });

    it('development projects: Advance Amount by Advance Received, within the Project Amount', () => {
        const config = ruledConfig(
            'development-projects',
            [
                field({ fieldKey: 'projectAmount', label: 'Project Amount', fieldType: 'amount', isSystem: true }),
                select('advanceReceived', 'Advance Received', yesNo),
                field({ fieldKey: 'advanceAmount', label: 'Advance Amount', fieldType: 'amount', isSystem: true }),
            ],
            [yesNo],
        );
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { advanceReceived: 'Yes', projectAmount: '1000' }, {})), [
            { path: ['advanceAmount'], message: 'Advance Amount is required.' },
        ]);
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { advanceReceived: 'Yes', projectAmount: '1000', advanceAmount: '1500' }, {})), [
            { path: ['advanceAmount'], message: 'Advance Amount cannot be more than the Project Amount.' },
        ]);
        const input: Record<string, unknown> = { advanceReceived: 'No', projectAmount: '1000', advanceAmount: '500' };
        checkModulePayload(config, input, {}, { clearInto: input });
        assert.equal(input.advanceAmount, null);
    });

    it('contracts and quotations: an end date before its start date is refused', () => {
        const contracts = ruledConfig('contracts', [
            field({ fieldKey: 'startDate', label: 'Contract Start Date', fieldType: 'date', isSystem: true }),
            field({ fieldKey: 'endDate', label: 'Contract End Date', fieldType: 'date', isSystem: true }),
        ]);
        assert.deepEqual(issuesOf(() => checkModulePayload(contracts, { startDate: '2027-04-01', endDate: '2027-03-31' }, {}, { allowPastDates: true })), [
            { path: ['endDate'], message: 'Contract End Date cannot be before the Contract Start Date.' },
        ]);
        assert.doesNotThrow(() => checkModulePayload(contracts, { startDate: '2027-04-01', endDate: '2027-04-01' }, {}));
        const quotations = ruledConfig('quotations', [
            field({ fieldKey: 'quotationDate', label: 'Quotation Date', fieldType: 'date', isSystem: true }),
            field({ fieldKey: 'validUntil', label: 'Valid Until', fieldType: 'date', isSystem: true }),
        ]);
        assert.deepEqual(issuesOf(() => checkModulePayload(quotations, { quotationDate: '2027-04-01', validUntil: '2027-03-31' }, {})), [
            { path: ['validUntil'], message: 'Valid Until cannot be before the Quotation Date.' },
        ]);
    });

    it("does nothing once an admin turns the rules off", () => {
        const off = buildModuleFieldConfig(
            {
                categories: [yesNo, types],
                fieldsByModule: { opportunities: fields },
                moduleTabs: {},
                moduleSettings: { opportunities: { fieldRules: opportunityRules.map((r) => ({ ...r, enabled: false })) } },
            } as unknown as FormConfigsPayload,
            'opportunities',
        );
        const input: Record<string, unknown> = { commission: 'Yes', commissionAmount: 5000, commissionType: 'Self' };
        checkModulePayload(off, input, {}, { clearInto: input });
        assert.equal(input.commissionType, 'Self');
    });
});

describe('Customer Response on a new record (CRM-270)', () => {
    const leadConfig: ModuleFieldConfig = {
        module: 'leads',
        fields: [field({ fieldKey: 'customerResponse', module: 'leads', label: 'Customer Response', fieldType: 'select', isSystem: true, isRequired: true })],
        activeOptions: new Map(),
    };

    it('is not required when a lead or opportunity is created, even when the Form Builder makes it Required', () => {
        assert.deepEqual(NOT_REQUIRED_ON_CREATE.leads, new Set(['customerResponse']));
        assert.deepEqual(NOT_REQUIRED_ON_CREATE.opportunities, new Set(['customerResponse']));
        assert.doesNotThrow(() => checkModulePayload(leadConfig, {}, undefined, { notRequired: NOT_REQUIRED_ON_CREATE.leads }));
    });

    it('stays required on an edit that sends it empty', () => {
        assert.throws(() => checkModulePayload(leadConfig, { customerResponse: '' }, undefined, { submittedKeys: new Set(['customerResponse']) }), HttpError);
    });
});

describe('field rules (CRM-407)', () => {
    const stage = field({ fieldKey: 'salesStage', label: 'Sales Stage', fieldType: 'select', isSystem: true, dropdownCategoryId: 'cat-region', dropdownCategoryKey: 'region' });
    const advance = field({ fieldKey: 'advanceAmount', label: 'Advance Amount', fieldType: 'amount', isSystem: true });
    const before = field({ fieldKey: 'actualBeforeTax', label: 'Actual (Before Tax)', fieldType: 'amount', isSystem: true });
    const note = field({ fieldKey: 'south_note', label: 'South Note', isRequired: true });
    const rules = [
        { id: 'show', name: 'Show', enabled: true, when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['South'] }] }, actions: [{ type: 'show', fields: ['advanceAmount', 'south_note'] }] },
        { id: 'req', name: 'Require', enabled: true, when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['South'] }] }, actions: [{ type: 'require', fields: ['advanceAmount'] }] },
        { id: 'chk', name: 'Check', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'check', fields: ['advanceAmount'], op: 'lte', compareField: 'actualBeforeTax' }] },
    ];
    const config = (() => {
        const payload = {
            categories: [regionCategory],
            fieldsByModule: { contacts: [stage, advance, before, note] },
            moduleTabs: {},
            moduleSettings: { contacts: { fieldRules: rules } },
        } as unknown as FormConfigsPayload;
        return buildModuleFieldConfig(payload, 'contacts');
    })();

    it('a hidden field is not required, even when the admin made it required', () => {
        assert.doesNotThrow(() => checkModulePayload(config, { salesStage: 'North' }, {}));
    });
    it('requires the fields its rules require, and the hidden-by-default ones once shown', () => {
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { salesStage: 'South', actualBeforeTax: 500 }, {})), [
            { path: ['advanceAmount'], message: 'Advance Amount is required.' },
            { path: ['customFields', 'south_note'], message: 'South Note is required.' },
        ]);
    });
    it('refuses a value its check fails, with the built-in value read from the record', () => {
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { salesStage: 'South', advanceAmount: '900', actualBeforeTax: 500 }, { south_note: 'x' })), [
            { path: ['advanceAmount'], message: "Advance Amount can't be more than Actual (Before Tax)." },
        ]);
        assert.doesNotThrow(() => checkModulePayload(config, { salesStage: 'South', advanceAmount: '500', actualBeforeTax: 500 }, { south_note: 'x' }));
    });
    it('leaves updates that touch nothing the rules read alone', () => {
        const stored = { salesStage: 'South', advanceAmount: '900', actualBeforeTax: 500, remarks: 'new' };
        assert.doesNotThrow(() => checkModulePayload(config, stored, { south_note: 'x' }, { submittedKeys: new Set(['remarks']), previousCustomFields: { south_note: 'x' } }));
        assert.throws(() => checkModulePayload(config, stored, { south_note: 'x' }, { submittedKeys: new Set(['salesStage']), previousCustomFields: { south_note: 'x' } }));
    });
    it('a stage change alone makes the rule-required field required', () => {
        assert.deepEqual(issuesOf(() => checkModulePayload(config, { salesStage: 'South', actualBeforeTax: 500 }, { south_note: 'x' }, { submittedKeys: new Set(['salesStage']), previousCustomFields: { south_note: 'x' } })), [
            { path: ['advanceAmount'], message: 'Advance Amount is required.' },
        ]);
    });
});

describe('checkModulePayload: field checks (Form Builder › Validations, CRM-449)', () => {
    const serial = field({ fieldKey: 'tallySerialNo', label: 'Tally Serial No', isSystem: true });
    const code = field({
        fieldKey: 'code',
        label: 'Code',
        validationRules: { checks: [{ id: 'c', type: 'case', value: 'upper', enabled: true }, { id: 's', type: 'starts_with', values: ['AB'], enabled: true }] },
    });

    it('runs a built-in field\'s default checks on a value the save sets', () => {
        const issues = issuesOf(() => checkModulePayload(configWith([serial]), { tallySerialNo: '612345678' }, {}));
        assert.deepEqual(issues, [{ path: ['tallySerialNo'], message: 'Tally Serial No must start with 7.' }]);
        assert.doesNotThrow(() => checkModulePayload(configWith([serial]), { tallySerialNo: '712345678' }, {}));
    });

    it('leaves a value the save does not change alone', () => {
        assert.doesNotThrow(() => checkModulePayload(configWith([serial]), { tallySerialNo: 'TS-OLD', name: 'x' }, {}, { submittedKeys: new Set(['name']) }));
    });

    it('follows the admin\'s saved list over the defaults', () => {
        const relaxed = { ...serial, validationRules: { checks: [] } };
        assert.doesNotThrow(() => checkModulePayload(configWith([relaxed]), { tallySerialNo: 'TS-0042' }, {}));
    });

    it('converts the case before checking, and stores it converted', () => {
        const stored = checkModulePayload(configWith([code]), {}, { code: 'ab-12' });
        assert.deepEqual(stored, { code: 'AB-12' });
        const issues = issuesOf(() => checkModulePayload(configWith([code]), {}, { code: 'xy-12' }));
        assert.deepEqual(issues, [{ path: ['customFields', 'code'], message: 'Code must start with AB.' }]);
    });

    it('converts a built-in value into clearInto', () => {
        const upper = field({ fieldKey: 'nick', label: 'Nick', isSystem: true, validationRules: { checks: [{ id: 'c', type: 'case', value: 'title', enabled: true }] } });
        const input: Record<string, unknown> = { nick: 'ravi kumar' };
        checkModulePayload(configWith([upper]), input, {}, { clearInto: input });
        assert.equal(input.nick, 'Ravi Kumar');
    });
});
