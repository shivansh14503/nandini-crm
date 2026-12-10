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
 * The rules a form starts with (seeded once on a database without the setting; an admin may change or delete them).
 * Opportunities: Advance Amount (CRM-387, CRM-388) shows from Sales Stage Advance Received (and stays shown at Closed
 * Won), is required at Advance Received, and can't be more than the opportunity's Actual (Before Tax).
 */
export const DEFAULT_FIELD_RULES: Partial<Record<CrmModuleKey, FieldRule[]>> = {
    opportunities: [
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
    ],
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
