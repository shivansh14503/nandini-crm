import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { fieldRuleConditionFields, fieldRuleTargets, validateFieldRules } from '../conditions/core/fieldRules.js';
import { DEFAULT_CATEGORIES, DEFAULT_FIELDS } from './formConfig.defaults.js';
import { ADVANCE_AMOUNT_RULES, assertValidFieldRules, BUILT_IN_FORM_RULES, CONTRACT_VISITS_RULES, DEFAULT_FIELD_RULES, fieldRulesSchema, GST_REGISTRATION_TYPES, MOVED_FORM_RULES, ORGANIZATION_LEAD_SOURCE_RULES, PRODUCT_MAX_DISCOUNT_RULES, PRODUCT_TALLY_SERIAL_RULES } from './fieldRules.setting.js';
import type { FieldRule } from '../conditions/core/fieldRules.js';
import type { FormConfigsPayload } from './formConfig.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = path.resolve(here, '../../../prisma/migrations/20270225090000_field_rules_advance_amount/migration.sql');
const SHOW_TALLY_SERIAL_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270321090000_show_tally_serial/migration.sql');
const BUILT_IN_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270226090000_field_rules_built_in/migration.sql');
const CUSTOM_FIELDS_BUILT_IN_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270401090000_custom_fields_built_in/migration.sql');
const FROM_CODE_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270403090000_field_rules_from_code/migration.sql');
const ORGANIZATION_LEAD_SOURCE_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270415090000_organization_lead_source/migration.sql');
const MAX_DISCOUNT_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270418090000_product_max_discount/migration.sql');
const GST_NUMBER_MIGRATION = path.resolve(here, '../../../prisma/migrations/20270323090000_gst_number_everywhere/migration.sql');

const dropdowns = DEFAULT_CATEGORIES.map((c) => ({ key: c.key, options: c.options.map((o) => ({ value: typeof o === 'string' ? o : o.value })) }));
const formFields = (module: string) => DEFAULT_FIELDS.filter((f) => f.module === module).map((f) => ({ ...f, isActive: true, isVisibleInForm: true }));
const opportunityFields = formFields('opportunities');

describe('field rules setting', () => {
    for (const [module, defaults] of Object.entries(DEFAULT_FIELD_RULES)) {
        it(`the starting ${module} rules are valid for the built-in ${module} form`, () => {
            const rules = fieldRulesSchema.parse(defaults);
            const fields = formFields(module);
            assert.deepEqual(validateFieldRules(rules, fieldRuleConditionFields(fields, dropdowns), fieldRuleTargets(fields, dropdowns)), []);
        });
    }

    it('the Advance Amount migration seeds exactly the Advance Amount rules', () => {
        const sql = readFileSync(MIGRATION, 'utf8');
        const json = /N'opportunities', N'fieldRules', N'(.*?)', 1,/.exec(sql)?.[1];
        assert.ok(json, 'the migration inserts the opportunity rules');
        assert.deepEqual(JSON.parse(json.replace(/''/g, "'")), ADVANCE_AMOUNT_RULES);
    });

    it('the built-in rules migration, then the GST Number one, give exactly the built-in rules of each form (CRM-410, CRM-573)', () => {
        const sql = readFileSync(BUILT_IN_MIGRATION, 'utf8');
        const appended: Record<string, FieldRule[]> = {};
        for (const [, json, module] of sql.matchAll(/JSON_QUERY\(N'(.*?)'\)\), \[version\][^\n]*\n\s*WHERE \[module\] = N'([a-z-]+)'/g)) {
            (appended[module] ??= []).push(JSON.parse(json.replace(/''/g, "'")));
        }
        // CRM-573 sets the GST Number rule's registration types (leads, organizations) where they are still CRM-410's.
        const gst = readFileSync(GST_NUMBER_MIGRATION, 'utf8');
        const from = /JSON_QUERY\(j\.\[value\], '\$\.when\.conditions\[0\]\.values'\) = N'(\[.*?\])'/.exec(gst)?.[1];
        const to = /when\.conditions\[0\]\.values', JSON_QUERY\(N'(\[.*?\])'\)/.exec(gst)?.[1];
        assert.ok(from && to, 'the GST Number migration names the old and new registration types');
        assert.deepEqual(JSON.parse(to), GST_REGISTRATION_TYPES);
        assert.match(gst, /ms\.\[module\] IN \(N'leads', N'organizations'\)/);
        for (const module of ['leads', 'organizations']) {
            for (const rule of appended[module] ?? []) {
                if (rule.id !== 'gst-number-when-registered') continue;
                assert.deepEqual(rule.when.conditions[0], { field: 'registrationType', op: 'in', values: JSON.parse(from) });
                rule.when.conditions[0] = { ...rule.when.conditions[0], values: JSON.parse(to) } as FieldRule['when']['conditions'][0];
            }
        }
        assert.deepEqual(appended, BUILT_IN_FORM_RULES);
    });

    it('the Show Tally Serial No migration appends exactly the product Tally Serial rule (CRM-537)', () => {
        const sql = readFileSync(SHOW_TALLY_SERIAL_MIGRATION, 'utf8');
        const appended = [...sql.matchAll(/JSON_QUERY\(N'(.*?)'\)\), \[version\][^\n]*\n\s*WHERE \[module\] = N'products'/g)].map(([, json]) => JSON.parse(json.replace(/''/g, "'")));
        assert.deepEqual(appended, PRODUCT_TALLY_SERIAL_RULES);
    });

    it('the Maximum Discount migration appends exactly the product Maximum Discount (%) rule (CRM-669)', () => {
        const sql = readFileSync(MAX_DISCOUNT_MIGRATION, 'utf8');
        const appended = [...sql.matchAll(/JSON_QUERY\(N'(.*?)'\)\), \[version\][^\n]*\n\s*WHERE \[module\] = N'products'/g)].map(([, json]) => JSON.parse(json.replace(/''/g, "'")));
        assert.deepEqual(appended, PRODUCT_MAX_DISCOUNT_RULES);
    });

    it('the custom-fields-built-in migration seeds exactly the Allocated Visits rule (CRM-603)', () => {
        const sql = readFileSync(CUSTOM_FIELDS_BUILT_IN_MIGRATION, 'utf8');
        const appended = [...sql.matchAll(/JSON_QUERY\(N'(.*?)'\)\), \[version\][^\n]*\n\s*WHERE \[module\] = N'contracts'/g)].map(([, json]) => JSON.parse(json.replace(/''/g, "'")));
        assert.deepEqual(appended, CONTRACT_VISITS_RULES);
    });

    it('the field-rules-from-code migration appends exactly the moved rules of each form (CRM-607)', () => {
        const sql = readFileSync(FROM_CODE_MIGRATION, 'utf8');
        const appended: Record<string, FieldRule[]> = {};
        for (const [, json, module] of sql.matchAll(/JSON_QUERY\(N'(.*?)'\)\), \[version\][^\n]*\n\s*WHERE \[module\] = N'([a-z-]+)'/g)) {
            (appended[module] ??= []).push(JSON.parse(json.replace(/''/g, "'")));
        }
        assert.deepEqual(appended, MOVED_FORM_RULES);
    });

    it('the organization Lead Source migration appends exactly the lead form\'s Lead Source rules (CRM-657)', () => {
        const sql = readFileSync(ORGANIZATION_LEAD_SOURCE_MIGRATION, 'utf8');
        const appended = [...sql.matchAll(/JSON_QUERY\(N'(.*?)'\)\), \[version\][^\n]*\n\s*WHERE \[module\] = N'organizations'/g)].map(([, json]) => JSON.parse(json.replace(/''/g, "'")));
        assert.deepEqual(appended, ORGANIZATION_LEAD_SOURCE_RULES);
        // The same rules as the lead form starts with, so Lead Source behaves alike on both forms.
        const leadRules = (BUILT_IN_FORM_RULES.leads ?? []).filter((rule) => ORGANIZATION_LEAD_SOURCE_RULES.some((r) => r.id === rule.id));
        assert.deepEqual(leadRules, ORGANIZATION_LEAD_SOURCE_RULES);
    });

    it('a save naming a field the form lacks is refused with the rule and its place', () => {
        const configs = {
            categories: DEFAULT_CATEGORIES.map((c) => ({ key: c.key, options: c.options.map((o) => ({ value: typeof o === 'string' ? o : o.value, label: typeof o === 'string' ? o : o.value })) })),
            fieldsByModule: { opportunities: opportunityFields.map((f) => ({ ...f, isDeleted: false })) },
            moduleSettings: {},
        } as unknown as FormConfigsPayload;
        const rules = [{ id: 'r1', name: 'Ghost', enabled: true, when: { match: 'all' as const, conditions: [] }, actions: [{ type: 'require' as const, fields: ['ghost'] }] }];
        try {
            assertValidFieldRules(configs, 'opportunities', rules);
            assert.fail('expected a validation error');
        } catch (err) {
            assert.ok(err instanceof HttpError);
            assert.equal(err.statusCode, 400);
            assert.deepEqual(err.errors, [{ message: 'Ghost: "ghost" is not a field of this form.', path: ['value', '0', 'actions', '0'] }]);
        }
    });

    it('the stored shape refuses unknown keys and actions', () => {
        assert.equal(fieldRulesSchema.safeParse([{ id: 'a', name: 'a', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'delete', fields: [] }] }]).success, false);
        assert.equal(fieldRulesSchema.safeParse([{ id: 'a', name: 'a', enabled: true, when: { match: 'all', conditions: [] }, actions: [], extra: 1 }]).success, false);
    });
});
