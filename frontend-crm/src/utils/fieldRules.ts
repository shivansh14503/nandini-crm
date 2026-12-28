import {
    FIELD_RULES_SETTING_KEY,
    NO_FIELD_RULE_EFFECTS,
    fieldRuleConditionFields,
    fieldRuleEffects,
    fieldRuleIssues,
    fieldRuleTargets,
    storedFieldRules,
    type FieldRule,
    type FieldRuleContext,
    type FieldRuleEffects,
    type RuleTargetField,
} from '@/lib/conditions/fieldRules';
import type { ConditionField } from '@/lib/conditions/conditions';
import type { CrmModuleKey, FormConfigsPayload, FormFieldDefinitionDto } from '@/types/formConfig.types';
import { businessToday } from './businessClock';
import { getBusinessTimeZone } from './formats';
import { fieldFormName, moduleFields } from './formConfig';

/**
 * Form Builder › Field Rules (CRM-407) in the app: the form's rules from the configuration and what they do for a
 * form's values, through the shared engine (lib/conditions/fieldRules, the server's exact copy). Forms apply the
 * effects through FormConfigProvider (show / hide / require / limit / fill in / clear / lock), validation through
 * validateConfiguredFields, drawers through useLayoutCtx.
 */

export interface FormFieldRules {
    /** The form's enabled rules. */
    rules: readonly FieldRule[];
    conditionFields: readonly ConditionField[];
    targets: readonly RuleTargetField[];
}

/** A form's rules as stored (disabled ones included), for the Field Rules tab. */
export function storedModuleFieldRules(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey): FieldRule[] {
    return storedFieldRules(configs?.moduleSettings?.[module]?.[FIELD_RULES_SETTING_KEY]);
}

/** The fields a form's rules can test and act on, read from the configuration (dropdown options included). */
export function fieldRuleFieldsOf(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey): Pick<FormFieldRules, 'conditionFields' | 'targets'> {
    const fields = moduleFields(configs, module);
    const dropdowns = (configs?.categories ?? []).map((c) => ({ key: c.key, options: c.options }));
    return { conditionFields: fieldRuleConditionFields(fields, dropdowns), targets: fieldRuleTargets(fields, dropdowns) };
}

const cache = new WeakMap<FormConfigsPayload, Map<CrmModuleKey, FormFieldRules | null>>();

/** A form's enabled rules with their fields, or null when it has none (memoized per configuration). */
export function formFieldRules(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey): FormFieldRules | null {
    if (!configs) return null;
    let byModule = cache.get(configs);
    if (!byModule) {
        byModule = new Map();
        cache.set(configs, byModule);
    }
    if (byModule.has(module)) return byModule.get(module)!;
    const rules = storedModuleFieldRules(configs, module).filter((r) => r.enabled);
    const value = rules.length ? { rules, ...fieldRuleFieldsOf(configs, module) } : null;
    byModule.set(module, value);
    return value;
}

/** Today on the business calendar, which date conditions read. What a component shows passes its `useBusinessToday`. */
export function fieldRuleContext(today = businessToday()): FieldRuleContext {
    return { today, timeZone: getBusinessTimeZone() };
}

/** What a form's rules do for these values (form shape: built-in fields at the top, custom ones under `customFields`). */
export function formRuleEffects(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey, values: unknown, today?: string): FieldRuleEffects {
    const ruled = formFieldRules(configs, module);
    return ruled ? fieldRuleEffects(ruled.rules, values, ruled.conditionFields, fieldRuleContext(today)) : NO_FIELD_RULE_EFFECTS;
}

/** Failed checks and options outside a limit, at the form's field names. */
export function fieldRuleFormIssues(
    configs: FormConfigsPayload | null | undefined,
    module: CrmModuleKey,
    values: unknown,
    effects: FieldRuleEffects,
): { path: string; message: string }[] {
    const ruled = formFieldRules(configs, module);
    if (!ruled) return [];
    const byKey = new Map(moduleFields(configs, module).map((f) => [f.fieldKey, f]));
    return fieldRuleIssues(ruled.rules, effects, values, ruled.targets, fieldRuleContext()).map((issue) => {
        const field = byKey.get(issue.field);
        return { path: field ? fieldFormName(field) : issue.field, message: issue.message };
    });
}

/** Whether two effects show, hide, require, clear, lock and limit the same fields (so a form need not re-render). */
export function sameRuleEffects(a: FieldRuleEffects, b: FieldRuleEffects): boolean {
    const sameSet = (x: ReadonlySet<string>, y: ReadonlySet<string>) => x.size === y.size && [...x].every((v) => y.has(v));
    if (!sameSet(a.hidden, b.hidden) || !sameSet(a.required, b.required) || !sameSet(a.cleared, b.cleared) || a.allowedOptions.size !== b.allowedOptions.size) return false;
    if (a.locked.size !== b.locked.size || [...a.locked].some(([key, value]) => b.locked.get(key) !== value)) return false;
    for (const [key, values] of a.allowedOptions) {
        const other = b.allowedOptions.get(key);
        if (!other || other.length !== values.length || values.some((v, i) => v !== other[i])) return false;
    }
    return true;
}

/** A filled-in rule value in the shape the field's control holds (a checkbox a boolean, a multi-select a list). */
export function ruleFillValue(field: Pick<FormFieldDefinitionDto, 'fieldType'> | undefined, value: string): unknown {
    if (field?.fieldType === 'checkbox') return value === 'yes';
    if (field?.fieldType === 'multiselect') return [value];
    return value;
}

/** The empty value of a field a rule clears, in the shape its control holds (a list, a checkbox, a file, text). */
export function ruleClearValue(current: unknown): unknown {
    if (Array.isArray(current)) return [];
    if (typeof current === 'boolean') return false;
    if (current !== null && typeof current === 'object') return null;
    return '';
}

/** Whether a field's value is already empty, so clearing it changes nothing. */
export function isRuleClearedValue(value: unknown): boolean {
    return value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && value.length === 0);
}

/** Options a rule limits a dropdown to, applied to the options it would offer (case-insensitive, its own order). */
export function limitOptions(options: string[] | undefined, allowed: readonly string[] | undefined): string[] | undefined {
    if (!options || !allowed) return options;
    const keep = new Set(allowed.map((v) => v.trim().toLowerCase()));
    return options.filter((o) => keep.has(o.trim().toLowerCase()));
}
