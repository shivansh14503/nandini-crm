import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { formConfigService, type FormConfigsPayload, type FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { GLOBAL_SEARCH_CATEGORIES, SEARCH_MODULES, joinLabels } from './search.catalog.js';
import {
    GLOBAL_SEARCH_SETTING,
    MAX_CUSTOM_SEARCH_FIELDS,
    customFieldKey,
    defaultGlobalSearchSettings,
    normalizeGlobalSearchSettings,
    searchFieldsOnForm,
    validateCustomFields,
    type GlobalSearchSettings,
} from './search.settings.js';

/** Admin › Customization › Global Search (Jira CRM-574): the stored setting, its checks and its built-in value. */

const strict = GLOBAL_SEARCH_SETTING.saveSchema!;
const lenient = GLOBAL_SEARCH_SETTING.schema;

const issuesOf = (value: unknown) => {
    const result = strict.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};

const field = (overrides: Partial<FormFieldDefinitionDto>) => ({ isSystem: false, isDeleted: false, isActive: true, ...overrides }) as FormFieldDefinitionDto;

function configsWith(fields: Partial<Record<string, FormFieldDefinitionDto[]>>): FormConfigsPayload {
    return { fieldsByModule: Object.fromEntries(GLOBAL_SEARCH_CATEGORIES.map((m) => [m, fields[m] ?? []])) } as unknown as FormConfigsPayload;
}

afterEach(() => mock.restoreAll());

describe('global search settings: built-in value', () => {
    it('searches every module in navbar order with the fields searched before the setting existed, 3 suggestions each', () => {
        const settings = defaultGlobalSearchSettings();
        assert.deepEqual(settings.order, [...GLOBAL_SEARCH_CATEGORIES]);
        for (const module of GLOBAL_SEARCH_CATEGORIES) {
            assert.equal(settings[module].enabled, true);
            assert.equal(settings[module].suggestions, 3);
            assert.deepEqual(
                settings[module].fields,
                SEARCH_MODULES[module].fields.map((f) => ({ key: f.key, enabled: f.on })),
            );
            assert.equal(settings[module].title, null);
            assert.equal(settings[module].subtitle, null);
        }
        assert.deepEqual(issuesOf(settings), []);
    });

    it('keeps the fields that were not searched before switched off', () => {
        const leads = defaultGlobalSearchSettings().leads.fields;
        assert.equal(leads.find((f) => f.key === 'designation')?.enabled, false);
        assert.equal(leads.find((f) => f.key === 'name')?.enabled, true);
    });
});

describe('global search settings: reading a stored value', () => {
    it('makes an older or partial value whole for the current catalog', () => {
        const stored = {
            order: ['contacts', 'nope', 'contacts'],
            contacts: {
                enabled: false,
                suggestions: 40,
                fields: [
                    { key: 'mobile', enabled: true },
                    { key: 'gone', enabled: true },
                    { key: 'mobile', enabled: false },
                    { key: customFieldKey('f1'), enabled: true },
                ],
                title: 'nope',
                subtitle: ['organizationName', 'organizationName', 'nope'],
            },
        };
        const value = lenient.parse(stored) as GlobalSearchSettings;
        assert.equal(value.order[0], 'contacts');
        assert.deepEqual([...value.order].sort(), [...GLOBAL_SEARCH_CATEGORIES].sort());
        assert.equal(value.contacts.enabled, false);
        assert.equal(value.contacts.suggestions, 10, 'clamped to the maximum');
        assert.deepEqual(value.contacts.fields.slice(0, 2), [
            { key: 'mobile', enabled: true },
            { key: customFieldKey('f1'), enabled: true },
        ]);
        // Every other built-in field appended with its built-in on / off.
        assert.equal(value.contacts.fields.length, SEARCH_MODULES.contacts.fields.length + 1);
        assert.equal(value.contacts.title, null);
        assert.deepEqual(value.contacts.subtitle, ['organizationName']);
        assert.deepEqual(value.leads, defaultGlobalSearchSettings().leads, 'a missing module gets its built-in settings');
    });

    it('keeps every custom field, but at most the cap of them on per module', () => {
        const fields = [
            { key: customFieldKey('off'), enabled: false },
            ...Array.from({ length: MAX_CUSTOM_SEARCH_FIELDS + 2 }, (_, i) => ({ key: customFieldKey(`f${i}`), enabled: true })),
        ];
        const value = normalizeGlobalSearchSettings({ order: [], products: { ...defaultGlobalSearchSettings().products, fields } });
        const custom = value.products.fields.filter((f) => f.key.startsWith('custom:'));
        assert.equal(custom.length, MAX_CUSTOM_SEARCH_FIELDS + 3);
        assert.equal(custom.filter((f) => f.enabled).length, MAX_CUSTOM_SEARCH_FIELDS);
        assert.deepEqual(custom.slice(-2), [
            { key: customFieldKey(`f${MAX_CUSTOM_SEARCH_FIELDS}`), enabled: false },
            { key: customFieldKey(`f${MAX_CUSTOM_SEARCH_FIELDS + 1}`), enabled: false },
        ]);
    });
});

describe('global search settings: saving', () => {
    it('accepts a reordered, narrowed setting with a title and subtitle', () => {
        const value = defaultGlobalSearchSettings();
        value.order = [...value.order].reverse();
        value.tickets.enabled = false;
        value.leads.fields = [...value.leads.fields].reverse();
        value.leads.suggestions = 6;
        value.leads.title = 'organizationName';
        value.leads.subtitle = ['name', 'mobile'];
        value.leads.fields.push({ key: customFieldKey('f1'), enabled: true });
        assert.deepEqual(issuesOf(value), []);
    });

    it('refuses an order without every module once, and switching every module off', () => {
        const value = defaultGlobalSearchSettings();
        value.order = value.order.slice(1);
        assert.ok(issuesOf(value).some((i) => i.startsWith('order:') && i.includes('Lead must be in the order exactly once')));
        const off = defaultGlobalSearchSettings();
        for (const module of GLOBAL_SEARCH_CATEGORIES) off[module].enabled = false;
        assert.ok(issuesOf(off).includes('order: Search at least one module.'));
    });

    it('refuses duplicate, unknown and missing fields, and a module on with no field on', () => {
        const value = defaultGlobalSearchSettings();
        value.leads.fields = [...value.leads.fields, { key: 'name', enabled: true }, { key: 'nope', enabled: true }];
        value.contacts.fields = value.contacts.fields.filter((f) => f.key !== 'mobile');
        value.products.fields = value.products.fields.map((f) => ({ ...f, enabled: false }));
        const issues = issuesOf(value);
        assert.ok(issues.some((i) => i.startsWith('leads.fields.') && i.endsWith('This field is listed twice.')));
        assert.ok(issues.some((i) => i.includes("Lead has no searchable field 'nope'")));
        assert.ok(issues.some((i) => i.includes("Contact's field 'Mobile' is missing")));
        assert.ok(issues.includes('products.fields: Search at least one field of Product, or switch the module off.'));
    });

    it('refuses more custom fields on than the cap, whatever the number switched off', () => {
        const value = defaultGlobalSearchSettings();
        for (let i = 0; i < 30; i++) value.leads.fields.push({ key: customFieldKey(`off${i}`), enabled: false });
        for (let i = 0; i < MAX_CUSTOM_SEARCH_FIELDS; i++) value.leads.fields.push({ key: customFieldKey(`f${i}`), enabled: true });
        assert.deepEqual(issuesOf(value), []);
        value.leads.fields.push({ key: customFieldKey('one-more'), enabled: true });
        assert.ok(issuesOf(value).includes(`leads.fields: Switch on at most ${MAX_CUSTOM_SEARCH_FIELDS} custom fields of Lead.`));
    });

    it('refuses suggestions out of range and a subtitle of more than 3 fields', () => {
        const value = defaultGlobalSearchSettings();
        value.leads.suggestions = 0;
        value.contacts.suggestions = 11;
        value.quotations.subtitle = ['organizationName', 'contact', 'preparedFor', 'contactEmail'];
        const issues = issuesOf(value);
        assert.ok(issues.includes('leads.suggestions: Show at least 1 suggestion.'));
        assert.ok(issues.includes('contacts.suggestions: Show at most 10 suggestions.'));
        assert.ok(issues.includes('quotations.subtitle: A subtitle joins at most 3 fields.'));
    });

    it('refuses title and subtitle fields that a result cannot show', () => {
        const value = defaultGlobalSearchSettings();
        value.opportunities.title = 'subOpportunityCode';
        value.organizations.subtitle = ['tradeName', 'tradeName'];
        value.contacts.subtitle = ['nope'];
        const issues = issuesOf(value);
        assert.ok(issues.includes("opportunities.title: Opportunity results can't show 'Sub-opportunity No.' as their title."), issues.join('\n'));
        assert.ok(issues.includes('organizations.subtitle.1: This field is in the subtitle twice.'));
        assert.ok(issues.includes("contacts.subtitle.0: Contact results can't show 'nope' in their subtitle."));
    });

    it('accepts only custom fields search can match on the module form', async () => {
        mock.method(formConfigService, 'getAllConfigs', async () =>
            configsWith({
                leads: [
                    field({ id: 'text', fieldKey: 'region', label: 'Region', fieldType: 'text' }),
                    field({ id: 'date', fieldKey: 'renewal', label: 'Renewal', fieldType: 'date' }),
                    field({ id: 'deleted', fieldKey: 'old', label: 'Old', fieldType: 'text', isDeleted: true }),
                    field({ id: 'builtin', fieldKey: 'name', label: 'Name', fieldType: 'text', isSystem: true }),
                ],
            }),
        );
        const value = defaultGlobalSearchSettings();
        const base = value.leads.fields.length;
        value.leads.fields.push(...['text', 'date', 'deleted', 'builtin', 'missing'].map((id) => ({ key: customFieldKey(id), enabled: true })));
        // Switched off, a field the form no longer has does nothing.
        value.leads.fields.push({ key: customFieldKey('gone-off'), enabled: false });
        const issues = await validateCustomFields(value);
        assert.deepEqual(
            issues.map((i) => i.path.join('.')),
            [1, 2, 3, 4].map((n) => `leads.fields.${base + n}.key`),
        );
        assert.match(issues[0].message, /'Renewal' can't be searched \(a date field\)/);
        assert.match(issues[1].message, /'Old' can't be searched \(it was deleted\)/);
        assert.match(issues[3].message, /no longer exists\. Reload the page\./);
    });

    it('reads no form configs when no custom field is on', async () => {
        const read = mock.method(formConfigService, 'getAllConfigs', async () => configsWith({}));
        const value = defaultGlobalSearchSettings();
        value.leads.fields.push({ key: customFieldKey('f1'), enabled: false });
        assert.deepEqual(await validateCustomFields(value), []);
        assert.equal(read.mock.callCount(), 0);
    });
});

describe('global search: built-in fields deleted from the form (CRM-597)', () => {
    const deleted = (fieldKey: string) => field({ id: fieldKey, fieldKey, label: fieldKey, isSystem: true, isActive: false, isDeleted: true });
    const keysOf = (configs: FormConfigsPayload | null) => searchFieldsOnForm(configs, 'contacts').map((f) => f.key);

    it('names grouped labels once', () => {
        assert.equal(joinLabels(['Phone 3', 'Phone 4', 'Phone 5']), 'Phone 3, 4 and 5');
        assert.equal(joinLabels(['Phone 3', 'Phone 4']), 'Phone 3 and 4');
        assert.equal(joinLabels(['Mobile', 'Office Phone']), 'Mobile and Office Phone');
        assert.equal(joinLabels(['Phone 4']), 'Phone 4');
    });

    it('keeps every field while the form has them all, or when the form configs cannot be read', () => {
        const all = SEARCH_MODULES.contacts.fields.map((f) => f.key);
        assert.deepEqual(keysOf(null), all);
        assert.deepEqual(keysOf(configsWith({ contacts: [field({ fieldKey: 'name', label: 'Name', isSystem: true })] })), all);
    });

    it('leaves out a deleted field, and a custom field with its name stays a custom field', () => {
        const configs = configsWith({ contacts: [deleted('officePhone'), field({ id: 'c1', fieldKey: 'office_phone', label: 'Office Phone', fieldType: 'phone' })] });
        assert.equal(keysOf(configs).includes('officePhone'), false);
    });

    it('narrows a field over several form fields to the ones left, under the same setting key', () => {
        const otherPhones = (configs: FormConfigsPayload) => searchFieldsOnForm(configs, 'contacts').find((f) => f.key === 'otherPhones');
        const two = otherPhones(configsWith({ contacts: [deleted('phone5')] }));
        assert.equal(two?.label, 'Phone 3 and 4');
        const row = { phone3: '9876543210', phone4: null, phone5: '9123456789' };
        assert.deepEqual(two?.values(row, (_k, fallback) => fallback, { t: {} as never, shown: true }), [['Phone 3', '9876543210'], ['Phone 4', null]]);
        const one = otherPhones(configsWith({ contacts: [deleted('phone3'), deleted('phone5')] }));
        assert.equal(one?.label, 'Phone 4');
        assert.equal(one?.formKey, 'phone4');
        assert.equal(otherPhones(configsWith({ contacts: [deleted('phone3'), deleted('phone4'), deleted('phone5')] })), undefined);
    });
});
