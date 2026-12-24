import { z } from 'zod';
import type { TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import {
    FIELD_RULE_ACTION_TYPES,
    FIELD_RULE_COMPARE_OPS,
    FIELD_RULES_SETTING_KEY,
    MAX_FIELD_RULES,
    MAX_RULE_ACTIONS,
    MAX_RULE_MESSAGE,
    MAX_RULE_NAME,
    fieldRuleConditionFields,
    fieldRuleTargets,
    storedFieldRules,
    validateFieldRules,
    type FieldRule,
} from '../conditions/core/fieldRules.js';
import { CRM_MODULES, type CrmModuleKey } from './formConfig.defaults.js';
import type { FormConfigsPayload } from './formConfig.service.js';

/**
 * Form Builder › Field Rules (Jira CRM-407): each form's rules, stored as `ModuleSetting (module, 'fieldRules')`, a list
 * in the admin's order. The rule model and engine are the shared core (conditions/core/fieldRules.ts); this file holds
 * the stored shape, the check a save runs against the form's fields, and the built-in rules a new database starts with.
 * No row means no rules.
 */
export { FIELD_RULES_SETTING_KEY };

/** Every module form has a Field Rules tab. */
export const FIELD_RULE_FORMS: readonly CrmModuleKey[] = CRM_MODULES;

const fieldKey = z.string().trim().min(1).max(100);

const actionSchema = z
    .object({
        type: z.enum(FIELD_RULE_ACTION_TYPES, { error: 'Unknown action.' }),
        fields: z.array(fieldKey).max(100),
        value: z.string().max(500).optional(),
        lock: z.boolean().optional(),
        clear: z.boolean().optional(),
        options: z.array(z.string().max(200)).max(200).optional(),
        op: z.enum(FIELD_RULE_COMPARE_OPS).optional(),
        compareField: fieldKey.optional(),
        compareValue: z.string().max(200).optional(),
        message: z.string().trim().max(MAX_RULE_MESSAGE).optional(),
    })
    .strict();

const ruleSchema = z
    .object({
        id: z.string().trim().min(1).max(64),
        name: z.string().trim().max(MAX_RULE_NAME),
        enabled: z.boolean(),
        when: conditionGroupSchema,
        actions: z.array(actionSchema).max(MAX_RULE_ACTIONS),
    })
    .strict();

/** The stored shape (the fields it names are checked by `assertValidFieldRules`). */
export const fieldRulesSchema: z.ZodType<FieldRule[]> = z.array(ruleSchema).max(MAX_FIELD_RULES) as z.ZodType<FieldRule[]>;

/** A form's rules from the configuration (none when the setting was never saved). */
export function moduleFieldRules(configs: Pick<FormConfigsPayload, 'moduleSettings'>, module: CrmModuleKey): FieldRule[] {
    return storedFieldRules(configs.moduleSettings[module]?.[FIELD_RULES_SETTING_KEY]);
}

/**
 * 400 VALIDATION_ERROR listing every problem of the rules for the module's current fields, each with its path under
 * `value` (e.g. `['value', '0', 'actions', '1']`), so the Field Rules tab can mark the rule.
 */
export function assertValidFieldRules(configs: FormConfigsPayload, module: CrmModuleKey, rules: readonly FieldRule[]): void {
    const fields = (configs.fieldsByModule[module] ?? []).filter((f) => !f.isDeleted);
    const dropdowns = configs.categories.map((c) => ({ key: c.key, options: c.options }));
    const problems = validateFieldRules(rules, fieldRuleConditionFields(fields, dropdowns), fieldRuleTargets(fields, dropdowns));
    if (problems.length === 0) return;
    const named = (path: (string | number)[]) => {
        const rule = typeof path[0] === 'number' ? rules[path[0]] : undefined;
        return rule?.name?.trim() ? `${rule.name.trim()}: ` : '';
    };
    const errors = problems.map((p) => ({ message: `${named(p.path)}${p.message}`, path: ['value', ...p.path.map(String)] }));
    throw new HttpError(errors[0].message, 400, { code: 'VALIDATION_ERROR', errors });
}

/**
 * Opportunities: Advance Amount (CRM-387, CRM-388) shows from Sales Stage Advance Received (and stays shown at Closed
 * Won), is required at Advance Received, and can't be more than the opportunity's Actual (Before Tax). Seeded by
 * migration `20270225090000_field_rules_advance_amount`.
 */
export const ADVANCE_AMOUNT_RULES: FieldRule[] = [
    {
        id: 'advance-amount-shown',
        name: 'Advance Amount from Advance Received',
        enabled: true,
        when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Advance Received', 'Closed Won'] }] },
        actions: [{ type: 'show', fields: ['advanceAmount'] }],
    },
    {
        id: 'advance-amount-required',
        name: 'Advance Amount needed at Advance Received',
        enabled: true,
        when: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Advance Received'] }] },
        actions: [{ type: 'require', fields: ['advanceAmount'] }],
    },
    {
        id: 'advance-amount-within-value',
        name: 'Advance Amount within the before-tax value',
        enabled: true,
        when: { match: 'all', conditions: [] },
        actions: [{ type: 'check', fields: ['advanceAmount'], op: 'lte', compareField: 'actualBeforeTax' }],
    },
];

const when = (field: string, values: string[]): FieldRule['when'] => ({ match: 'all', conditions: [{ field, op: 'in', values }] });

/** Lead Source CA / Reference asks who referred the record; Partner names the Partner Company (leads, opportunities, organizations). */
const LEAD_SOURCE_RULES: FieldRule[] = [
    {
        id: 'referred-by-for-ca-reference',
        name: 'Referred By for CA and Reference',
        enabled: true,
        when: when('leadSource', ['CA', 'Reference']),
        actions: [
            { type: 'show', fields: ['referredBy'], clear: true },
            { type: 'require', fields: ['referredBy'] },
        ],
    },
    {
        id: 'partner-company-for-partner',
        name: 'Partner Company for Partner',
        enabled: true,
        when: when('leadSource', ['Partner']),
        actions: [
            { type: 'show', fields: ['partnerCompany'], clear: true },
            { type: 'require', fields: ['partnerCompany'] },
        ],
    },
];

/**
 * The registration types that carry a GST Number (CRM-573 added Composition Scheme): migration
 * `20270323090000_gst_number_everywhere` adds it to a stored rule an admin hasn't changed.
 */
export const GST_REGISTRATION_TYPES = ['Registered', 'Composition Scheme', 'Special Economic Zone (SEZ)'];

/** Registration Type Registered, Composition Scheme or SEZ needs the GST Number; other types store none (leads, organizations). */
const GST_RULE: FieldRule = {
    id: 'gst-number-when-registered',
    name: 'GST Number when registered',
    enabled: true,
    when: when('registrationType', GST_REGISTRATION_TYPES),
    actions: [
        { type: 'show', fields: ['gstNumber'], clear: true },
        { type: 'require', fields: ['gstNumber'] },
    ],
};

/**
 * The conditional fields that were coded into the forms until CRM-410, as editable rules. Seeded by migration
 * `20270226090000_field_rules_built_in`. Add Document Yes still keeps the opportunity's document. Commission Type
 * follows the amount through the later rules of `MOVED_FORM_RULES` (CRM-607).
 */
export const BUILT_IN_FORM_RULES: Partial<Record<CrmModuleKey, FieldRule[]>> = {
    leads: [...LEAD_SOURCE_RULES, GST_RULE],
    organizations: [
        {
            id: 'nature-of-partner-for-partner',
            name: 'Nature of Partner for partners',
            enabled: true,
            when: when('customerType', ['Partner']),
            actions: [
                { type: 'show', fields: ['natureOfPartner'], clear: true },
                { type: 'require', fields: ['natureOfPartner'] },
            ],
        },
        GST_RULE,
    ],
    opportunities: [
        ...LEAD_SOURCE_RULES,
        {
            id: 'commission-details',
            name: 'Commission Amount when Commission is Yes',
            enabled: true,
            when: when('commission', ['Yes']),
            actions: [
                { type: 'show', fields: ['commissionAmount', 'commissionType'], clear: true },
                { type: 'require', fields: ['commissionAmount'] },
                { type: 'check', fields: ['commissionAmount'], op: 'gt', compareValue: '0', message: 'Enter a Commission Amount above 0.' },
            ],
        },
        {
            id: 'payee-bank-for-other',
            name: 'Payee bank details for Commission Type Other',
            enabled: true,
            when: when('commissionType', ['Other']),
            actions: [
                { type: 'show', fields: ['accountName', 'accountNo', 'bankName', 'ifscCode', 'panNumber'], clear: true },
                { type: 'require', fields: ['accountName', 'accountNo', 'bankName', 'ifscCode', 'panNumber'] },
            ],
        },
        {
            id: 'document-at-po',
            name: 'Add Document at Sales Stage PO',
            enabled: true,
            when: when('salesStage', ['PO']),
            actions: [{ type: 'set_value', fields: ['addDocument'], value: 'Yes', lock: true, message: 'Add Document must be Yes when Sales Stage is PO.' }],
        },
        {
            id: 'document-details',
            name: 'Document details when Add Document is Yes',
            enabled: true,
            when: when('addDocument', ['Yes']),
            actions: [
                { type: 'show', fields: ['documentNo', 'documentDate', 'documentFile'], clear: true },
                { type: 'require', fields: ['documentFile'] },
            ],
        },
    ],
};

/**
 * Organizations (CRM-657): Lead Source works as on leads, through the same rules (Referred By for CA / Reference,
 * Partner Company for Partner). Seeded by migration `20270415090000_organization_lead_source`.
 */
export const ORGANIZATION_LEAD_SOURCE_RULES: FieldRule[] = LEAD_SOURCE_RULES;

/**
 * Products (CRM-537): Tally Serial Required and Multiple Tally Serials only mean something while Show Tally Serial No is
 * Yes, so they show (and are reset while hidden) only then. Seeded by migration `20270321090000_show_tally_serial`.
 */
export const PRODUCT_TALLY_SERIAL_RULES: FieldRule[] = [
    {
        id: 'tally-serial-options-when-shown',
        name: 'Tally Serial options when Show Tally Serial No is Yes',
        enabled: true,
        when: when('showTallySerial', ['Yes']),
        actions: [{ type: 'show', fields: ['tallySerialRequired', 'multipleTallySerials'], clear: true }],
    },
];

/**
 * Products (CRM-669): Maximum Discount (%) is the product's own permissible discount, so it shows (emptied while hidden)
 * and is needed only while Maximum Discount is Own limit. Seeded by migration `20270418090000_product_max_discount`.
 */
export const PRODUCT_MAX_DISCOUNT_RULES: FieldRule[] = [
    {
        id: 'max-discount-percent-for-own-limit',
        name: 'Maximum Discount (%) when Maximum Discount is Own limit',
        enabled: true,
        when: when('maxDiscount', ['Own limit']),
        actions: [
            { type: 'show', fields: ['maxDiscountPercent'], clear: true },
            { type: 'require', fields: ['maxDiscountPercent'] },
        ],
    },
];

/**
 * Contracts (CRM-603): Allocated Visits only means something for Contract Type "No of Visit", so it shows (and is
 * emptied while hidden) only then. A database whose admin made this rule before the field was built in keeps its own
 * (migration `20270401090000_custom_fields_built_in` renames the field in it).
 */
export const CONTRACT_VISITS_RULES: FieldRule[] = [
    {
        id: 'allocated-visits-for-no-of-visit',
        name: 'Allocated Visits for No of Visit',
        enabled: true,
        when: when('contractType', ['No of Visit']),
        actions: [{ type: 'show', fields: ['allocatedVisits'], clear: true }],
    },
];

/** Commission Amounts up to this start on Commission Type Self; larger ones on Other (the seeded rules' limit). */
export const SMALL_COMMISSION_LIMIT = 1000;

const ALL = 'all' as const;

/**
 * The conditional behaviour that was still coded in forms and validators until CRM-607, as editable rules. Seeded by
 * migration `20270403090000_field_rules_from_code`. Commission Type follows the Commission Amount (Self up to 1,000,
 * Other above) through locked fill-ins, which the API also writes into saves that leave the field out (Convert Lead,
 * imports).
 */
export const MOVED_FORM_RULES: Partial<Record<CrmModuleKey, FieldRule[]>> = {
    opportunities: [
        {
            id: 'commission-type-self',
            name: 'Commission Type Self up to 1,000',
            enabled: true,
            when: {
                match: ALL,
                conditions: [
                    { field: 'commission', op: 'in', values: ['Yes'] },
                    { field: 'commissionAmount', op: 'gt', value: '0' },
                    { field: 'commissionAmount', op: 'lte', value: String(SMALL_COMMISSION_LIMIT) },
                ],
            },
            actions: [{ type: 'set_value', fields: ['commissionType'], value: 'Self', lock: true }],
        },
        {
            id: 'commission-type-other',
            name: 'Commission Type Other above 1,000',
            enabled: true,
            when: {
                match: ALL,
                conditions: [
                    { field: 'commission', op: 'in', values: ['Yes'] },
                    { field: 'commissionAmount', op: 'gt', value: String(SMALL_COMMISSION_LIMIT) },
                ],
            },
            actions: [{ type: 'set_value', fields: ['commissionType'], value: 'Other', lock: true }],
        },
    ],
    'development-projects': [
        {
            id: 'advance-amount-when-received',
            name: 'Advance Amount when Advance Received is Yes',
            enabled: true,
            when: when('advanceReceived', ['Yes']),
            actions: [
                { type: 'show', fields: ['advanceAmount'], clear: true },
                { type: 'require', fields: ['advanceAmount'] },
            ],
        },
        {
            id: 'advance-within-project-amount',
            name: 'Advance Amount within the Project Amount',
            enabled: true,
            when: { match: ALL, conditions: [] },
            actions: [{ type: 'check', fields: ['advanceAmount'], op: 'lte', compareField: 'projectAmount', message: 'Advance Amount cannot be more than the Project Amount.' }],
        },
    ],
    products: [
        {
            id: 'contract-title-for-contract-create',
            name: 'Contract Title when Contract Create is Yes',
            enabled: true,
            when: when('contractCreate', ['Yes']),
            actions: [
                { type: 'show', fields: ['contractTitle'], clear: true },
                { type: 'require', fields: ['contractTitle'] },
            ],
        },
        {
            id: 'msp-within-mrp',
            name: 'MSP within MRP',
            enabled: true,
            when: { match: ALL, conditions: [] },
            actions: [{ type: 'check', fields: ['msp'], op: 'lte', compareField: 'mrp', message: 'MSP (minimum selling price) cannot exceed MRP.' }],
        },
    ],
    contracts: [
        {
            id: 'end-date-after-start-date',
            name: 'Contract End Date on or after the Start Date',
            enabled: true,
            when: { match: ALL, conditions: [] },
            actions: [{ type: 'check', fields: ['endDate'], op: 'gte', compareField: 'startDate', message: 'Contract End Date cannot be before the Contract Start Date.' }],
        },
    ],
    quotations: [
        {
            id: 'valid-until-after-quotation-date',
            name: 'Valid Until on or after the Quotation Date',
            enabled: true,
            when: { match: ALL, conditions: [] },
            actions: [{ type: 'check', fields: ['validUntil'], op: 'gte', compareField: 'quotationDate', message: 'Valid Until cannot be before the Quotation Date.' }],
        },
    ],
};

/** Every rule a new database starts with, per form (an admin may change or delete them). */
export const DEFAULT_FIELD_RULES: Partial<Record<CrmModuleKey, FieldRule[]>> = {
    leads: BUILT_IN_FORM_RULES.leads,
    organizations: [...(BUILT_IN_FORM_RULES.organizations ?? []), ...ORGANIZATION_LEAD_SOURCE_RULES],
    opportunities: [...ADVANCE_AMOUNT_RULES, ...(BUILT_IN_FORM_RULES.opportunities ?? []), ...(MOVED_FORM_RULES.opportunities ?? [])],
    quotations: MOVED_FORM_RULES.quotations,
    products: [...PRODUCT_TALLY_SERIAL_RULES, ...(MOVED_FORM_RULES.products ?? []), ...PRODUCT_MAX_DISCOUNT_RULES],
    contracts: [...CONTRACT_VISITS_RULES, ...(MOVED_FORM_RULES.contracts ?? [])],
    'development-projects': MOVED_FORM_RULES['development-projects'],
};

/**
 * Rewrites a form's stored rules with `rename` (a renamed custom field key or dropdown option), in the caller's
 * transaction. Returns whether the rules changed. The caller drops the form configuration caches after the commit.
 */
export async function rewriteStoredFieldRules(
    tx: TransactionClient,
    module: string,
    rename: (rules: FieldRule[]) => FieldRule[] | null,
): Promise<boolean> {
    const where = { module_key: { module, key: FIELD_RULES_SETTING_KEY } };
    const row = await tx.moduleSetting.findUnique({ where });
    if (!row) return false;
    let stored: FieldRule[];
    try {
        stored = storedFieldRules(JSON.parse(row.valueJson));
    } catch {
        return false;
    }
    const next = rename(stored);
    if (!next) return false;
    await tx.moduleSetting.update({ where, data: { valueJson: JSON.stringify(next), version: { increment: 1 } } });
    return true;
}
