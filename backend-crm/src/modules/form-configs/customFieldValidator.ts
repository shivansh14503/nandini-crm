import { AsyncLocalStorage } from 'node:async_hooks';
import { StatusCodes } from 'http-status-codes';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { ENV } from '../../config/env.js';
import { businessNow } from '../../validators/notInPast.js';
import type { ConditionField } from '../conditions/core/conditions.js';
import {
    FIELD_RULES_SETTING_KEY,
    NO_FIELD_RULE_EFFECTS,
    conditionKeysOf,
    fieldRuleConditionFields,
    fieldRuleEffects,
    fieldRuleIssues,
    fieldRuleTargets,
    fieldRuleValue,
    isRuleValueEmpty,
    storedFieldRules,
    type FieldRule,
    type FieldRuleIssue,
    type RuleTargetField,
} from '../conditions/core/fieldRules.js';
import type { CrmModuleKey } from './formConfig.defaults.js';
import { activeFieldChecks, applyCaseChecks, fieldCheckIssue } from './checks/fieldChecks.js';
// Type-only: the service (and with it the Prisma client and env checks) is loaded on first use, so the pure checks
// below import cleanly in unit tests.
import type { FormConfigsPayload, FormFieldDefinitionDto } from './formConfig.service.js';

/**
 * Server-side enforcement of the admin form configuration (Settings → Form customization), so the rules the
 * frontend applies in `validateConfiguredFields` (frontend-crm/src/utils/formConfig.ts) also hold for API clients,
 * stale tabs and imports:
 *
 *  • `isRequired` on active, visible fields: custom fields (`customFields.*`) and built-in fields an admin made
 *    mandatory. Checkboxes must be checked. Hidden and archived fields are never required, matching the form.
 *  • Custom field formats per `fieldType` (same patterns as the frontend), and the field's checks (Form Builder ›
 *    Validations, CRM-449: length, starts with, allowed characters, ranges…) on every field, built-in included. A
 *    case check converts the value instead of refusing it.
 *  • Select / multi-select custom fields: values must be active options of the linked dropdown. A value already
 *    stored on the record stays valid after its option is archived, so old records remain editable.
 *  • `customFields` keys that aren't a custom field of the module are dropped. Values of archived custom fields
 *    are kept untouched (the configuration keeps archived fields so stored values still render).
 *  • Field rules (Form Builder › Field Rules, CRM-407), the same shared engine as the form: a field a rule hides is
 *    never required, a field a rule requires is, a limited dropdown takes only the options it offers, and a rule's
 *    check (e.g. Advance Amount at most Actual (Before Tax)) must pass.
 *
 * Errors use the form's RHF paths (`['customFields', 'region']`, `['designation']`) so the field is highlighted.
 */

const CUSTOM_FIELDS_KEY = 'customFields';

export interface ModuleFieldConfig {
    module: CrmModuleKey;
    /** The module's fields, archived included, built-in tombstones excluded. */
    fields: readonly FormFieldDefinitionDto[];
    /** Active option values by dropdown category id. */
    activeOptions: ReadonlyMap<string, ReadonlySet<string>>;
    /** Active options by dropdown category id: lower-cased value and label → stored value (imports match typed text). */
    optionLookup?: ReadonlyMap<string, ReadonlyMap<string, string>>;
    /** The form's field rules (CRM-407), with the fields their conditions test and their actions are on. */
    fieldRules?: { rules: readonly FieldRule[]; conditionFields: readonly ConditionField[]; targets: readonly RuleTargetField[] };
}

export interface PayloadCheckOptions {
    /**
     * Keys the caller actually submitted. When given (updates, imports), `isRequired` is only enforced for those
     * built-in keys, and for custom fields only when `customFields` was submitted, so a partial update (e.g. a
     * kanban stage change) isn't blocked by a field made required after the record was created. Formats, rules and
     * options are always checked. Omit it on create, where every required field is enforced.
     */
    submittedKeys?: ReadonlySet<string>;
    /** Built-in keys this save leaves empty on purpose (e.g. the follow-up of a closed opportunity): not required. */
    notRequired?: ReadonlySet<string>;
    /**
     * The record's stored custom field values (updates). Unchanged values skip the format / rule / option checks
     * (stored values pass, as in the form), and values of since-archived options stay valid.
     */
    previousCustomFields?: Record<string, unknown>;
    /**
     * Accept custom date values before today. Imports load historical data and set this; forms and the API don't,
     * so users can't pick a date that has already passed (stored values pass unchanged, see above).
     */
    allowPastDates?: boolean;
    /** Business-timezone wall clock (`YYYY-MM-DDTHH:mm`) to compare dates with; defaults to now (tests pin it). */
    now?: string;
    /**
     * Built-in keys the form hides for this record (e.g. the schedule of an activity that is a Note): never required
     * and not checked, like a hidden field. Needed on create too, where there are no `submittedKeys`.
     */
    notApplicableKeys?: ReadonlySet<string>;
    /**
     * The parsed input the caller stores (Field Rules, CRM-410): built-in fields a "clear" rule hides are emptied in it
     * (null, an empty list, or false for a checkbox), so the save stores no value for them, and built-in values a
     * case check converts (CRM-449) are written back converted. Custom fields such a rule
     * hides are always left out of the returned custom fields.
     */
    clearInto?: Record<string, unknown>;
    /**
     * Updates only: a required custom field is enforced only when this write changes its value (against
     * `previousCustomFields`), so a write that sets one custom field isn't blocked by another required custom field the
     * record has always left empty. Defaults to on inside `runWithChangedCustomFieldsRequired` (mass updates, DAT-03).
     */
    changedCustomFieldsOnly?: boolean;
}

const changedOnlyScope = new AsyncLocalStorage<true>();

/**
 * Runs `fn` with `changedCustomFieldsOnly` on for every update it makes (every await inside it included). A mass update
 * (DAT-03) sets one custom field on records through their module's normal service, which sends the record's whole
 * custom field bag: only the field being set must then pass its required check.
 */
export function runWithChangedCustomFieldsRequired<T>(fn: () => T): T {
    return changedOnlyScope.run(true, fn);
}

const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

// ── Configuration ────────────────────────────────────────────────────────────

export function buildModuleFieldConfig(configs: FormConfigsPayload, module: CrmModuleKey): ModuleFieldConfig {
    const fields = (configs.fieldsByModule[module] ?? []).filter((f) => !f.isDeleted);
    const activeOptions = new Map<string, Set<string>>();
    const optionLookup = new Map<string, Map<string, string>>();
    for (const category of configs.categories) {
        const active = category.options.filter((o) => o.isActive);
        activeOptions.set(category.id, new Set(active.map((o) => o.value)));
        const lookup = new Map<string, string>();
        // Labels first, so a value spelled like another option's label still resolves to itself.
        for (const o of active) lookup.set(o.label.trim().toLowerCase(), o.value);
        for (const o of active) lookup.set(o.value.trim().toLowerCase(), o.value);
        optionLookup.set(category.id, lookup);
    }
    const rules = storedFieldRules(configs.moduleSettings?.[module]?.[FIELD_RULES_SETTING_KEY]).filter((r) => r.enabled);
    const dropdowns = configs.categories.map((c) => ({ key: c.key, options: c.options }));
    const fieldRules = rules.length
        ? { rules, conditionFields: fieldRuleConditionFields(fields, dropdowns), targets: fieldRuleTargets(fields, dropdowns) }
        : undefined;
    return { module, fields, activeOptions, optionLookup, fieldRules };
}

/**
 * The module's configuration from `formConfigService`'s cache (archived rows included, so archived custom field
 * values can be told apart from unknown keys). Load it before opening a transaction: on a cache miss it queries
 * through the shared client, which shouldn't wait on a pool connection while the transaction holds one.
 */
export async function loadModuleFieldConfig(module: CrmModuleKey): Promise<ModuleFieldConfig> {
    const { formConfigService } = await import('./formConfig.service.js');
    return buildModuleFieldConfig(await formConfigService.getAllConfigs(true), module);
}

// ── Value checks ─────────────────────────────────────────────────────────────

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PATTERN = /^\+[1-9]\d{6,14}$/;
const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/;
const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;
const PINCODE_PATTERN = /^[A-Za-z0-9\s-]{2,12}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const MAX_TEXT = 500;

export function isEmptyValue(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    // A list is empty when every entry is: e.g. email rows whose addresses are all blank.
    if (Array.isArray(value)) return value.every(isEmptyListEntry);
    // A "Record link" value (`{ id, label }`, CRM-395) with no record picked.
    if (typeof value === 'object' && 'id' in value) return isEmptyValue((value as { id?: unknown }).id);
    return false;
}

/** A list entry with no value: a blank string, or a row object (e.g. an email row) whose `email` is blank. */
function isEmptyListEntry(entry: unknown): boolean {
    if (entry && typeof entry === 'object' && 'email' in entry) return isEmptyValue((entry as { email?: unknown }).email);
    return isEmptyValue(entry);
}

const isScalar = (value: unknown): value is string | number | boolean =>
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const asText = (value: unknown) => (typeof value === 'string' ? value.trim() : String(value));

/** Format check for a filled custom field value, mirroring the frontend's `validateCustomValue`. */
function formatError(field: FormFieldDefinitionDto, value: unknown): string | undefined {
    const { label } = field;
    if (field.fieldType === 'multiselect') {
        return Array.isArray(value) && value.every((v) => typeof v === 'string') ? undefined : `${label} must be a list of options.`;
    }
    if (field.fieldType === 'checkbox') return typeof value === 'boolean' ? undefined : `${label} must be checked or unchecked.`;
    if (field.fieldType === 'recordlink') return isRecordLinkValue(value) ? undefined : `${label} must be a record picked from the list.`;
    if (!isScalar(value)) return `${label} has an invalid value.`;

    const text = asText(value);
    switch (field.fieldType) {
        case 'email':
            return EMAIL_PATTERN.test(text) ? undefined : `${label} must be a valid email address.`;
        case 'phone':
            return E164_PATTERN.test(text) ? undefined : `${label} must be a valid phone number with country code.`;
        case 'number':
            return NUMBER_PATTERN.test(text) ? undefined : `${label} must be a number.`;
        case 'amount':
            return AMOUNT_PATTERN.test(text) ? undefined : `${label} must be a non-negative amount with up to 2 decimals.`;
        case 'percentage': {
            const n = Number(text);
            return NUMBER_PATTERN.test(text) && n >= 0 && n <= 100 ? undefined : `${label} must be between 0 and 100.`;
        }
        case 'pincode':
            return PINCODE_PATTERN.test(text) ? undefined : `${label} must be a valid PIN / postal code.`;
        case 'date':
            return DATE_PATTERN.test(text) && !Number.isNaN(Date.parse(text)) ? undefined : `${label} must be a valid date.`;
        case 'text':
        case 'uppercase':
        case 'select':
            return text.length > MAX_TEXT ? `${label} cannot exceed ${MAX_TEXT} characters.` : undefined;
        // Long text has no character limit (an admin's own Max Length rule still applies).
        case 'textarea':
            return undefined;
        default:
            return undefined;
    }
}

/** The admin's checks on the field (Form Builder › Validations, CRM-449): the first failing one's message. */
function checksError(field: FormFieldDefinitionDto, value: unknown, today: string): string | undefined {
    return fieldCheckIssue(field, activeFieldChecks(field), value, { today });
}

/** Select / multi-select values must be active options, or values the record already stored. */
function optionError(field: FormFieldDefinitionDto, value: unknown, previous: unknown, config: ModuleFieldConfig): string | undefined {
    if (!field.dropdownCategoryId) return undefined;
    const options = config.activeOptions.get(field.dropdownCategoryId);
    // A deleted category has no options to check against; the stored value is kept as-is.
    if (!options) return undefined;
    const asOptions = (v: unknown) => (Array.isArray(v) ? v : [v]).filter(isScalar).map(String);
    const kept = new Set(asOptions(previous));
    const invalid = asOptions(value).filter((v) => !options.has(v) && !kept.has(v));
    if (invalid.length === 0) return undefined;
    return field.fieldType === 'multiselect'
        ? `${field.label}: "${invalid.join('", "')}" ${invalid.length === 1 ? 'is not an available option' : 'are not available options'}.`
        : `${field.label}: "${invalid[0]}" is not an available option.`;
}

/** A "Record link" value (CRM-395): the picked record's id and the name shown for it. */
export interface RecordLinkValue {
    id: string;
    label: string;
}

const RECORD_ID_MAX = 64;

function isRecordLinkValue(value: unknown): value is RecordLinkValue {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const { id, label } = value as Record<string, unknown>;
    return typeof id === 'string' && id.trim() !== '' && id.length <= RECORD_ID_MAX && typeof label === 'string' && label.length <= MAX_TEXT;
}

/** Normalizes a valid value to the shape its control produces. */
function normalizeValue(field: FormFieldDefinitionDto, value: unknown): unknown {
    if (field.fieldType === 'uppercase' && typeof value === 'string') return value.toUpperCase();
    // Only the id and the name are kept; an emptied picker stores nothing.
    if (field.fieldType === 'recordlink') return isRecordLinkValue(value) ? { id: value.id.trim(), label: value.label.trim() } : null;
    return value;
}

// ── Entry points ─────────────────────────────────────────────────────────────

/**
 * Checks a payload against a module's configuration. `payload` is the record in form shape (the request body on
 * create, stored record merged with the patch on update); `customFields` is the parsed custom field bag.
 * Returns the custom fields to store (unknown keys dropped); throws 400 `VALIDATION_ERROR` listing every issue.
 */
export function checkModulePayload(
    config: ModuleFieldConfig,
    payload: Record<string, unknown>,
    customFields: Record<string, unknown> | undefined,
    options: PayloadCheckOptions = {},
): Record<string, unknown> {
    const { submittedKeys, notRequired, previousCustomFields, allowPastDates, notApplicableKeys } = options;
    const changedCustomOnly = previousCustomFields !== undefined && (options.changedCustomFieldsOnly ?? changedOnlyScope.getStore() === true);
    const today = (options.now ?? businessNow()).slice(0, 10);
    const input = customFields ?? {};
    const issues: ApiFieldError[] = [];
    const customDefs = new Map<string, FormFieldDefinitionDto>();

    // Field rules see the record as the form does: built-in values at the top, custom ones under `customFields`. The
    // record is a copy, so the values locked fill-ins write (below) are read by the checks without touching the caller's.
    const ruled = config.fieldRules;
    payload = { ...payload };
    const ruleRecord: Record<string, unknown> = { ...payload, customFields: input };
    const ruleContext = { today, timeZone: ENV.BUSINESS_TIMEZONE };
    let effects = ruleEffectsFor(config, ruleRecord, today);
    const isCustomKey = (key: string) => config.fields.some((f) => !f.isSystem && f.fieldKey === key);
    // What this write sets: everything on create; on updates the submitted built-in keys and the changed custom values.
    const touches = (key: string) =>
        !submittedKeys || (isCustomKey(key) ? submittedKeys.has(CUSTOM_FIELDS_KEY) && !sameValue(input[key], previousCustomFields?.[key]) : submittedKeys.has(key));
    // A rule acts on a field when the write touches the field or anything the rule reads (its conditions, a compared
    // field): a record saved before the rule existed still takes edits that leave all of them alone.
    const touchedByRules = (key: string) =>
        touches(key) ||
        (ruled?.rules ?? []).some(
            (rule) =>
                effects.matched.has(rule.id) &&
                rule.actions.some((a) => a.fields.includes(key)) &&
                ([...conditionKeysOf(rule.when)].some(touches) || rule.actions.some((a) => a.fields.includes(key) && a.compareField !== undefined && touches(a.compareField))),
        );

    // A locked fill-in (Field Rules "Fill in" with "can't be changed", e.g. Commission Type from the amount, CRM-607) is
    // the rule's value: a write that leaves the field out or empty (Convert Lead, imports, API patches, mass updates) gets
    // it, when it touches the field or what the rule reads. A different value the write sends itself is refused below.
    // Fills can make other rules hold (Commission Type Other shows the payee bank details), so the rules run again.
    for (let pass = 0; ruled && pass < MAX_FILL_PASSES; pass++) {
        let filled = false;
        for (const [key, value] of effects.locked) {
            const field = config.fields.find((f) => f.fieldKey === key);
            if (!field || !field.isActive) continue;
            const held = fieldRuleValue(ruleRecord, key);
            if (sameFill(field, held, value) || (touches(key) && !isRuleValueEmpty(held)) || !touchedByRules(key)) continue;
            const fill = lockedFillValue(field, value);
            if (field.isSystem) {
                payload[key] = fill;
                ruleRecord[key] = fill;
                if (options.clearInto) options.clearInto[key] = fill;
            } else {
                input[key] = fill;
            }
            filled = true;
        }
        if (!filled) break;
        effects = ruleEffectsFor(config, ruleRecord, today);
    }

    for (const field of config.fields) {
        const isCustom = !field.isSystem;
        if (isCustom) customDefs.set(field.fieldKey, field);
        if (!field.isActive || !field.isVisibleInForm) continue;
        if (field.isSystem && notApplicableKeys?.has(field.fieldKey)) continue;
        // Emptied by a "clear" rule: nothing to check.
        if (effects.cleared.has(field.fieldKey)) continue;

        const path = isCustom ? [CUSTOM_FIELDS_KEY, field.fieldKey] : [field.fieldKey];
        const raw = isCustom ? input[field.fieldKey] : payload[field.fieldKey];
        // A case check converts a value this write sets (stored converted: custom values below, built-in ones through
        // `clearInto`); a value the write leaves alone stays as stored.
        const rawUnchanged = isCustom
            ? previousCustomFields !== undefined && sameValue(raw, previousCustomFields[field.fieldKey])
            : submittedKeys !== undefined && !submittedKeys.has(field.fieldKey);
        const value = rawUnchanged ? raw : applyCaseChecks(activeFieldChecks(field), raw);
        if (value !== raw) {
            if (isCustom) input[field.fieldKey] = value;
            else if (options.clearInto && field.fieldKey in options.clearInto) options.clearInto[field.fieldKey] = value;
        }
        const requiredApplies =
            (!submittedKeys || submittedKeys.has(isCustom ? CUSTOM_FIELDS_KEY : field.fieldKey)) &&
            !(!isCustom && notRequired?.has(field.fieldKey)) &&
            !(isCustom && changedCustomOnly && sameValue(value, previousCustomFields?.[field.fieldKey]));
        // A field a rule hides is never required; one a rule requires is, when the write touches it or what the rule reads.
        const ruleRequired = effects.required.has(field.fieldKey) && !(!isCustom && notRequired?.has(field.fieldKey)) && touchedByRules(field.fieldKey);
        const required = (field.isRequired && requiredApplies && !effects.hidden.has(field.fieldKey)) || ruleRequired;

        if (required && isMissingRequired(field, value)) {
            issues.push({ path, message: field.fieldType === 'checkbox' ? `${field.label} must be checked.` : `${field.label} is required.` });
            continue;
        }
        if (isEmptyValue(value)) continue;
        // Values the write doesn't change were accepted when stored; re-checking them would block unrelated edits.
        if (rawUnchanged) continue;

        const message =
            (isCustom ? formatError(field, value) : undefined) ??
            checksError(field, value, today) ??
            (isCustom && (field.fieldType === 'select' || field.fieldType === 'multiselect')
                ? optionError(field, value, previousCustomFields?.[field.fieldKey], config)
                : undefined) ??
            (isCustom && field.fieldType === 'date' && !allowPastDates && typeof value === 'string' && value.trim().slice(0, 10) < today
                ? `${field.label} cannot be in the past.`
                : undefined);
        if (message) issues.push({ path, message });
    }

    if (ruled) {
        const flagged = new Set(issues.map((i) => i.path.join('.')));
        const skip = (key: string) => notApplicableKeys?.has(key) === true || !touchedByRules(key);
        for (const issue of fieldRuleIssues(ruled.rules, effects, ruleRecord, ruled.targets, ruleContext, skip)) {
            const path = isCustomKey(issue.field) ? [CUSTOM_FIELDS_KEY, issue.field] : [issue.field];
            if (!flagged.has(path.join('.'))) issues.push({ path, message: issue.message });
        }
    }

    throwFieldIssues(issues);

    if (options.clearInto) {
        for (const field of config.fields) {
            if (field.isSystem && effects.cleared.has(field.fieldKey) && field.fieldKey in options.clearInto) {
                options.clearInto[field.fieldKey] = clearedValue(field, options.clearInto[field.fieldKey]);
                // The linked record's id goes with the name (e.g. Referred By's referral).
                const idKey = field.recordLink?.idKey;
                if (idKey && idKey in options.clearInto) options.clearInto[idKey] = null;
            }
        }
    }
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
        const field = customDefs.get(key);
        if (!field || effects.cleared.has(key)) continue;
        sanitized[key] = field.isActive ? normalizeValue(field, value) : value;
    }
    return sanitized;
}

/** How many times locked fill-ins may set off one another in one write (a guard against rules filling in a loop). */
const MAX_FILL_PASSES = 3;

/** Whether a field already holds a locked fill-in's value (a checkbox true / false for yes / no). */
function sameFill(field: FormFieldDefinitionDto, held: unknown, value: string): boolean {
    if (field.fieldType === 'checkbox') return (held === true || held === 'true' || String(held ?? '').toLowerCase() === 'yes') === (value === 'yes');
    const list = Array.isArray(held) ? held : [held];
    return list.length === 1 && String(list[0] ?? '').trim().toLowerCase() === value.trim().toLowerCase();
}

/** A locked fill-in's value shaped for the field (yes / no → a checkbox's true / false, a one-option list). */
function lockedFillValue(field: FormFieldDefinitionDto, value: string): unknown {
    if (field.fieldType === 'checkbox') return value === 'yes';
    if (field.fieldType === 'multiselect') return [value];
    return value;
}

/** The empty value a "clear" rule leaves in a built-in field (shaped like the value it replaces). */
function clearedValue(field: FormFieldDefinitionDto, current: unknown): unknown {
    if (Array.isArray(current) || field.fieldType === 'multiselect') return [];
    if (field.fieldType === 'checkbox' || typeof current === 'boolean') return false;
    return null;
}

/** What the configuration's field rules do for this record (form shape: custom values under `customFields`). */
function ruleEffectsFor(config: ModuleFieldConfig, record: Record<string, unknown>, today = businessNow().slice(0, 10)) {
    const ruled = config.fieldRules;
    if (!ruled) return NO_FIELD_RULE_EFFECTS;
    return fieldRuleEffects(ruled.rules, record, ruled.conditionFields, { today, timeZone: ENV.BUSINESS_TIMEZONE });
}

/** A required field left empty: blank, or an unchecked checkbox. */
function isMissingRequired(field: FormFieldDefinitionDto, value: unknown): boolean {
    return field.fieldType === 'checkbox' ? value !== true : isEmptyValue(value);
}

/**
 * The required fields (active, visible, `isRequired`, built-in and custom) a stored record leaves empty, in form
 * configuration order: the `isRequired` part of `checkModulePayload`, without throwing. `notRequired` / `notApplicableKeys` are
 * built-in keys left out, as there. Used where a record must be complete before something is made from it (an
 * opportunity's Create Quote, CRM-279).
 */
export function missingRequiredFields(
    config: ModuleFieldConfig,
    payload: Record<string, unknown>,
    customFields: Record<string, unknown> | undefined,
    options: Pick<PayloadCheckOptions, 'notRequired' | 'notApplicableKeys'> = {},
): FormFieldDefinitionDto[] {
    const effects = ruleEffectsFor(config, { ...payload, customFields: customFields ?? {} });
    return config.fields.filter((field) => {
        const required = (field.isRequired && !effects.hidden.has(field.fieldKey)) || effects.required.has(field.fieldKey);
        if (!required || !field.isActive || !field.isVisibleInForm) return false;
        if (field.isSystem && (options.notRequired?.has(field.fieldKey) || options.notApplicableKeys?.has(field.fieldKey))) return false;
        return isMissingRequired(field, field.isSystem ? payload[field.fieldKey] : customFields?.[field.fieldKey]);
    });
}

/**
 * What a stored record's values break of its form's field rules (a locked value it doesn't hold, a failed check, an
 * option outside a limit), without throwing: the rule part of `checkModulePayload` for the whole record. Used with
 * `missingRequiredFields` where a record must be complete before something is made from it.
 */
export function fieldRuleProblems(config: ModuleFieldConfig, payload: Record<string, unknown>, customFields: Record<string, unknown> | undefined): FieldRuleIssue[] {
    const ruled = config.fieldRules;
    if (!ruled) return [];
    const record = { ...payload, customFields: customFields ?? {} };
    const today = businessNow().slice(0, 10);
    return fieldRuleIssues(ruled.rules, ruleEffectsFor(config, record, today), record, ruled.targets, { today, timeZone: ENV.BUSINESS_TIMEZONE });
}

/**
 * `isRequired` of a module's built-in fields when another form collects them (e.g. Convert Lead creating an
 * organization and an opportunity). `paths` maps each built-in `fieldKey` to that form's field name; `values` are
 * keyed by `fieldKey`. Hidden and archived fields are never required, as in the module's own form.
 */
export function configuredRequiredIssues(
    config: ModuleFieldConfig,
    values: Record<string, unknown>,
    paths: Record<string, string>,
): ApiFieldError[] {
    const issues: ApiFieldError[] = [];
    const effects = ruleEffectsFor(config, values);
    for (const [fieldKey, path] of Object.entries(paths)) {
        const field = config.fields.find((f) => f.isSystem && f.fieldKey === fieldKey);
        const required = Boolean(field) && ((field!.isRequired && !effects.hidden.has(fieldKey)) || effects.required.has(fieldKey));
        if (!field || !field.isActive || !field.isVisibleInForm || !required) continue;
        if (isEmptyValue(values[fieldKey])) issues.push({ path: [path], message: `${field.label} is required.` });
    }
    return issues;
}

export function throwFieldIssues(issues: ApiFieldError[]): void {
    if (issues.length > 0) {
        throw new HttpError(issues[0].message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors: issues });
    }
}

/**
 * Loads the module's cached configuration and checks the payload (see `checkModulePayload`). Pass a preloaded
 * `config` when calling inside a transaction or once per row of a bulk write.
 */
export async function validateModulePayload(
    module: CrmModuleKey,
    payload: Record<string, unknown>,
    customFields: Record<string, unknown> | undefined,
    options: PayloadCheckOptions & { config?: ModuleFieldConfig } = {},
): Promise<Record<string, unknown>> {
    const config = options.config ?? (await loadModuleFieldConfig(module));
    return checkModulePayload(config, payload, customFields, options);
}

/** Request bodies arrive as `unknown`; anything but a plain object reads as `{}` (the schema already rejected it). */
export const asPayload = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
