import type {
    ConfiguredSection,
    CrmModuleKey,
    DropdownCategoryDto,
    FormConfigsPayload,
    FormFieldDefinitionDto,
    FormModuleKey,
} from '@/types/formConfig.types';
import { isVirtualFormModule } from '@/types/formConfig.types';
import { isActivityOnlyFollowupType } from '@/utils/followupTypes';
import { fmtDay, fmtMoney } from '@/utils/formats';
import { fieldRuleContext, fieldRuleFormIssues, formRuleEffects } from './fieldRules';
import { activeFieldChecks, applyCaseChecks, fieldCheckIssue } from '@/lib/field-checks/fieldChecks';

/**
 * Pure helpers over the admin form configuration, shared by hooks, the FormConfig context, form resolvers and
 * the admin builder. Archived options / fields are kept in the payload so stored values still resolve.
 */

export const CUSTOM_FIELDS_KEY = 'customFields';

/** RHF name a configured field binds to: built-in fields by key, custom fields under `customFields`. */
export const fieldFormName = (field: Pick<FormFieldDefinitionDto, 'fieldKey' | 'isSystem'>): string =>
    field.isSystem ? field.fieldKey : `${CUSTOM_FIELDS_KEY}.${field.fieldKey}`;

export function findCategory(configs: FormConfigsPayload | null | undefined, key: string | null | undefined): DropdownCategoryDto | undefined {
    if (!configs || !key) return undefined;
    return configs.categories.find((c) => c.key === key);
}

/** Active option values in admin order; `fallback` while the configuration hasn't loaded (or the key is unknown). */
export function activeOptionValues(category: DropdownCategoryDto | undefined, fallback: readonly string[] = []): string[] {
    if (!category) return [...fallback];
    return category.options
        .filter((o) => o.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((o) => o.value);
}

/**
 * Customer Response has the same key (`customerResponse`) and label on Leads, Opportunities and Activities, but it is
 * NOT one shared field: each module has its own list, configured on its own in the Form Builder. Mirrors backend
 * CUSTOMER_RESPONSE_CATEGORY_KEYS (formConfig.defaults.ts).
 */
export const CUSTOMER_RESPONSE_CATEGORIES = {
    leads: 'lead_customer_response',
    opportunities: 'opportunity_customer_response',
    activities: 'activity_customer_response',
} as const;

/**
 * The list an activity's Customer Response uses: an activity related to a lead or an opportunity records that
 * record's response (its follow-up activities carry it), so it offers that module's list; any other activity offers
 * the Activities list.
 */
export function activityResponseCategory(relatedModule: string | null | undefined): string {
    if (relatedModule === 'leads') return CUSTOMER_RESPONSE_CATEGORIES.leads;
    if (relatedModule === 'opportunities') return CUSTOMER_RESPONSE_CATEGORIES.opportunities;
    return CUSTOMER_RESPONSE_CATEGORIES.activities;
}

/** The Followup Type list leads, opportunities and activities share. */
export const FOLLOWUP_TYPE_CATEGORY_KEY = 'shared_followup_type';

/**
 * Built-in fields an admin can't make Required (backend formConfig.defaults.ts NEVER_REQUIRED_FIELDS): whether they can
 * be filled in depends on the record (P3-1 Video meeting: the activity's type and the owner's company calendar).
 */
export const NEVER_REQUIRED_FIELDS: Readonly<Partial<Record<string, readonly string[]>>> = {
    activities: ['videoMeeting'],
};
/**
 * Built-in fields a new record never asks for, whatever the Form Builder's Required says (backend formConfig.defaults.ts
 * NOT_REQUIRED_ON_CREATE): Customer Response reports on a follow-up, and a new lead or opportunity has none yet, so its
 * create form doesn't show it. Required applies to edits (follow-ups) only.
 */
export const NOT_REQUIRED_ON_CREATE: Readonly<Partial<Record<string, readonly string[]>>> = {
    leads: ['customerResponse'],
    opportunities: ['customerResponse'],
};

export const isNeverRequiredField = (module: string, fieldKey: string): boolean => NEVER_REQUIRED_FIELDS[module]?.includes(fieldKey) ?? false;

/**
 * The options a module's form offers from a dropdown. Task and Note of the shared Followup Type list are offered on
 * Activities only: leads and opportunities share the list but not those two (their APIs refuse them too). Every
 * other list, and every list when no module is given, is returned unchanged.
 */
export function optionsForModule(categoryKey: string | null | undefined, values: string[], module: CrmModuleKey | null | undefined): string[] {
    if (categoryKey !== FOLLOWUP_TYPE_CATEGORY_KEY || !module || module === 'activities') return values;
    return values.filter((value) => !isActivityOnlyFollowupType(value));
}

/** Values an admin marked as default (active options only, in admin order). Empty → the field starts empty. */
export function defaultOptionValues(category: DropdownCategoryDto | undefined): string[] {
    if (!category) return [];
    return category.options
        .filter((o) => o.isActive && o.isDefault)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((o) => o.value);
}

/**
 * Initial values of a module's built-in dropdown fields on a new record, from the admin's default options:
 * the first default for a single choice, all of them for a multi-select (an array in `base`), and empty when the
 * dropdown has none so the placeholder shows. Only keys `base` holds as text or a list are returned.
 */
/**
 * A built-in address Country field (`primaryCountry`, `billingCountry`, …). It picks from the fixed ISO country list,
 * so the form builder offers only its default country (stored as the ISO2 code), never new options.
 */
export function isBuiltInCountryField(field: Pick<FormFieldDefinitionDto, 'isSystem' | 'fieldKey' | 'dropdownCategoryKey'>): boolean {
    return field.isSystem && !field.dropdownCategoryKey && /Country$/.test(field.fieldKey);
}

export function builtInDropdownDefaults(
    configs: FormConfigsPayload | null | undefined,
    module: CrmModuleKey,
    base: Record<string, unknown>,
): Record<string, string | string[]> {
    const result: Record<string, string | string[]> = {};
    if (!configs) return result;
    for (const field of moduleFields(configs, module)) {
        // Admin's default country for an address block; the block's State belongs to the old country, so it resets.
        if (isBuiltInCountryField(field)) {
            const country = field.defaultValue?.trim().toUpperCase();
            if (!country || typeof base[field.fieldKey] !== 'string' || base[field.fieldKey] === country) continue;
            result[field.fieldKey] = country;
            const stateKey = field.fieldKey.replace(/Country$/, 'State');
            if (typeof base[stateKey] === 'string' && base[stateKey]) result[stateKey] = '';
            continue;
        }
        if (!field.isSystem || !field.dropdownCategoryKey) continue;
        const category = findCategory(configs, field.dropdownCategoryKey);
        // Deleted dropdown: keep the form's own default.
        if (!category) continue;
        const current = base[field.fieldKey];
        const values = defaultOptionValues(category);
        if (Array.isArray(current)) result[field.fieldKey] = values;
        else if (typeof current === 'string') result[field.fieldKey] = values[0] ?? '';
    }
    return result;
}

/** value → display label for every option (archived included), only where the label differs from the value. */
export function optionLabelMap(category: DropdownCategoryDto | undefined): Record<string, string> | undefined {
    if (!category) return undefined;
    const map: Record<string, string> = {};
    for (const option of category.options) if (option.label && option.label !== option.value) map[option.value] = option.label;
    return Object.keys(map).length > 0 ? map : undefined;
}

/** A module's live fields in form order (a module without a form: its fixed fields, CRM-476). */
export function moduleFields(configs: FormConfigsPayload | null | undefined, module: FormModuleKey): FormFieldDefinitionDto[] {
    const fields = isVirtualFormModule(module) ? configs?.virtualFieldsByModule?.[module] : configs?.fieldsByModule[module];
    return [...(fields ?? [])].filter((f) => !f.isDeleted).sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Like moduleFields, but keeps deleted (tombstoned) built-in fields, so the hand-built forms know to hide them. */
export function allModuleFieldsIncludingDeleted(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey): FormFieldDefinitionDto[] {
    return [...(configs?.fieldsByModule[module] ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Groups fields into sections (in order of each section's first field), optionally for one tab. */
export function groupSections(fields: FormFieldDefinitionDto[], tabKey?: string): ConfiguredSection[] {
    const sections = new Map<string, ConfiguredSection>();
    for (const field of [...fields].sort((a, b) => a.sortOrder - b.sortOrder)) {
        if (tabKey && field.tabKey !== tabKey) continue;
        const key = `${field.tabKey}::${field.sectionKey}`;
        let section = sections.get(key);
        if (!section) {
            section = { sectionKey: field.sectionKey, sectionLabel: field.sectionLabel, tabKey: field.tabKey, fields: [] };
            sections.set(key, section);
        }
        section.fields.push(field);
    }
    return [...sections.values()];
}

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

function readPath(values: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined), values);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PATTERN = /^\+[1-9]\d{6,14}$/;
const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/;

/** Format check for a filled custom field value; returns an error message or undefined. */
export function validateCustomValue(field: FormFieldDefinitionDto, value: unknown): string | undefined {
    if (isEmptyValue(value)) return undefined;
    const text = typeof value === 'string' ? value.trim() : String(value);
    switch (field.fieldType) {
        case 'email':
            return EMAIL_PATTERN.test(text) ? undefined : `${field.label} must be a valid email address.`;
        case 'phone':
            return E164_PATTERN.test(text) ? undefined : `${field.label} must be a valid phone number with country code.`;
        case 'number':
            return NUMBER_PATTERN.test(text) ? undefined : `${field.label} must be a number.`;
        case 'amount':
            return /^\d+(\.\d{1,2})?$/.test(text) ? undefined : `${field.label} must be a non-negative amount with up to 2 decimals.`;
        case 'percentage': {
            const n = Number(text);
            return NUMBER_PATTERN.test(text) && n >= 0 && n <= 100 ? undefined : `${field.label} must be between 0 and 100.`;
        }
        case 'pincode':
            return /^[A-Za-z0-9\s-]{2,12}$/.test(text) ? undefined : `${field.label} must be a valid PIN / postal code.`;
        case 'text':
        case 'uppercase':
            return text.length > 500 ? `${field.label} cannot exceed 500 characters.` : undefined;
        // Long text has no character limit (docs/system-design.md §8.11).
        default:
            return undefined;
    }
}

const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

/**
 * The values with every field's case check applied (Form Builder › Validations, CRM-449: UPPER / lower / Title Case
 * convert the value instead of refusing it), as the server stores them. Returns `values` itself when nothing changes.
 */
export function applyConfiguredCase<T>(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey, values: T): T {
    let out: T = values;
    for (const field of moduleFields(configs, module)) {
        if (!field.isActive || !field.isVisibleInForm) continue;
        const checks = activeFieldChecks(field);
        if (!checks.some((c) => c.type === 'case')) continue;
        const path = fieldFormName(field);
        const value = readPath(out, path);
        const converted = applyCaseChecks(checks, value);
        if (converted === value || sameValue(converted, value)) continue;
        out = writePath(out, path, converted);
    }
    return out;
}

/** A copy of `values` with `value` at the dotted path (`customFields.region`). */
function writePath<T>(values: T, path: string, value: unknown): T {
    const keys = path.split('.');
    const root = { ...(values as Record<string, unknown>) };
    let node = root;
    for (const key of keys.slice(0, -1)) {
        const next = node[key];
        node[key] = next && typeof next === 'object' && !Array.isArray(next) ? { ...(next as Record<string, unknown>) } : {};
        node = node[key] as Record<string, unknown>;
    }
    node[keys[keys.length - 1]] = value;
    return root as T;
}

export interface ConfigValidationIssue {
    /** RHF path, e.g. `customFields.region` or `designation`. */
    path: string;
    message: string;
}

/**
 * Admin rules on top of a form's zod schema: required custom fields, required built-in fields the admin made
 * mandatory, custom field formats, and every field's checks (Form Builder › Validations, CRM-449). Hidden and
 * archived fields are never required (stored values pass).
 * The form's field rules (Form Builder › Field Rules, CRM-407) apply too: a field they hide is never required, a
 * field they require is, and their checks and option limits must pass (the server runs the same engine on save).
 * `initial`: the values the form opened with; a value still equal to it isn't checked again (the server lets an
 * unchanged value save too), so a stricter check never blocks editing an older record.
 */
export function validateConfiguredFields(
    configs: FormConfigsPayload | null | undefined,
    module: CrmModuleKey,
    values: unknown,
    initial?: unknown,
): ConfigValidationIssue[] {
    const issues: ConfigValidationIssue[] = [];
    const effects = formRuleEffects(configs, module, values);
    const context = fieldRuleContext();
    for (const field of moduleFields(configs, module)) {
        if (!field.isActive || !field.isVisibleInForm) continue;
        const path = fieldFormName(field);
        const value = readPath(values, path);
        const required = (field.isRequired && !effects.hidden.has(field.fieldKey)) || effects.required.has(field.fieldKey);
        if (required) {
            const isCheckbox = field.fieldType === 'checkbox';
            if (isCheckbox ? value !== true : isEmptyValue(value)) {
                issues.push({ path, message: isCheckbox ? `${field.label} must be checked.` : `${field.label} is required.` });
                continue;
            }
        }
        if (isEmptyValue(value)) continue;
        const unchanged = initial !== undefined && sameValue(value, readPath(initial, path));
        const message = (field.isSystem ? undefined : validateCustomValue(field, value)) ?? (unchanged ? undefined : fieldCheckIssue(field, activeFieldChecks(field), value, context));
        if (message) issues.push({ path, message });
    }
    const flagged = new Set(issues.map((i) => i.path));
    for (const issue of fieldRuleFormIssues(configs, module, values, effects)) if (!flagged.has(issue.path)) issues.push(issue);
    return issues;
}

/**
 * `isRequired` of built-in fields of other modules that a form collects under its own names (e.g. Convert Lead
 * creating an organization and an opportunity). Hidden and archived fields are never required.
 */
export function validateBorrowedFields(
    configs: FormConfigsPayload | null | undefined,
    fields: readonly { module: CrmModuleKey; fieldKey: string; name: string }[],
    values: unknown,
): ConfigValidationIssue[] {
    const issues: ConfigValidationIssue[] = [];
    for (const { module, fieldKey, name } of fields) {
        const field = moduleFields(configs, module).find((f) => f.isSystem && f.fieldKey === fieldKey);
        if (!field || !field.isActive || !field.isVisibleInForm || !field.isRequired) continue;
        if (isEmptyValue(readPath(values, name))) issues.push({ path: name, message: `${field.label} is required.` });
    }
    return issues;
}

/**
 * Whether the form asks for the built-in field `fieldKey` with these values: active, shown and required, by the
 * configuration (`isRequired`) or a field rule, as `validateConfiguredFields` decides (the server's `isFieldRequired`).
 * Until the configuration loads the field counts as required (the built-in default). Used where a form checks the
 * field itself, e.g. the next follow-up's date and time (CRM-604).
 */
export function isConfiguredFieldRequired(configs: FormConfigsPayload | null | undefined, module: CrmModuleKey, fieldKey: string, values: unknown): boolean {
    if (!configs) return true;
    const field = moduleFields(configs, module).find((f) => f.isSystem && f.fieldKey === fieldKey);
    if (!field || !field.isActive || !field.isVisibleInForm) return false;
    const effects = formRuleEffects(configs, module, values);
    return (field.isRequired && !effects.hidden.has(fieldKey)) || effects.required.has(fieldKey);
}

/**
 * Parses a custom field's stored default (`defaultValue` is text) into the control's value shape. A select /
 * multi-select field without one falls back to its dropdown's default options (`category`).
 */
export function parseDefaultValue(field: FormFieldDefinitionDto, category?: DropdownCategoryDto): unknown {
    const raw = field.defaultValue?.trim();
    if (!raw) {
        const values = field.fieldType === 'select' || field.fieldType === 'multiselect' ? defaultOptionValues(category) : [];
        if (values.length === 0) return undefined;
        return field.fieldType === 'multiselect' ? values : values[0];
    }
    if (field.fieldType === 'checkbox') return raw === 'true' || raw === 'Yes' || raw === '1';
    if (field.fieldType === 'multiselect') return raw.split(',').map((v) => v.trim()).filter(Boolean);
    if (field.fieldType === 'date' && raw.toLowerCase() === 'today') return new Date().toISOString().slice(0, 10);
    return raw;
}

/** Display text for a custom field value in drawers / read-only views (dates and amounts in the company formats). */
export function formatCustomValue(field: FormFieldDefinitionDto, value: unknown, labels?: Record<string, string>): string {
    if (isEmptyValue(value)) return '';
    const label = (v: string) => labels?.[v] ?? v;
    if (Array.isArray(value)) return value.map((v) => label(String(v))).join(', ');
    if (field.fieldType === 'checkbox') return value === true || value === 'true' ? 'Yes' : 'No';
    if (field.fieldType === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return fmtDay(value, { legacy: 'DD MMM YYYY' });
    }
    if (field.fieldType === 'amount' && value !== '' && Number.isFinite(Number(value))) {
        return fmtMoney(Number(value), { minDecimals: 0, maxDecimals: 2 });
    }
    if (field.fieldType === 'percentage') return `${String(value)}%`;
    // A "Record link" shows the linked record's name (CRM-395).
    if (field.fieldType === 'recordlink') return recordLinkValueOf(value)?.label ?? '';
    return label(String(value));
}

/** A "Record link" custom field's value (CRM-395): the picked record's id and name. */
export interface RecordLinkValue {
    id: string;
    label: string;
}

/** The `{ id, label }` of a "Record link" value, or null when nothing is picked. */
export function recordLinkValueOf(value: unknown): RecordLinkValue | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const { id, label } = value as Record<string, unknown>;
    return typeof id === 'string' && id.trim() ? { id, label: typeof label === 'string' ? label : '' } : null;
}

const labelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toUpperCase();

/** 'BILLING' → 'Billing'; mixed-case text is kept. */
function capitalizeWords(text: string): string {
    if (text !== text.toUpperCase()) return text;
    return text.toLowerCase().replace(/(^|[\s\-/(&])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/**
 * Prefix for a field whose label repeats in the form, from its section: 'Billing Address' → 'Billing', so the two
 * City fields read Billing City and Shipping City. Falls back to the field key's first word (`shippingCity` →
 * 'Shipping') when the section label is empty or only says "Address".
 */
function sectionPrefix(field: FormFieldDefinitionDto): string {
    const section = (field.sectionLabel || '')
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/\s*\b(address|details|information|info)$/i, '')
        .trim();
    if (section) return capitalizeWords(section);
    const firstWord = field.fieldKey.match(/^[a-z]+/)?.[0] ?? '';
    return firstWord && firstWord !== field.fieldKey ? firstWord[0].toUpperCase() + firstWord.slice(1) : '';
}

/**
 * A label per form field that no other field (or `reserved` label) shares: a repeated label gets its section
 * prefix (City → Billing City / Shipping City); if that still clashes, the tab name, then a number. Fields in
 * `skip` get no label and claim none. Used for table columns and filter fields, so neither lists two "City"s.
 */
export function distinctFieldLabels(
    fields: FormFieldDefinitionDto[],
    options: { reserved?: Iterable<string>; skip?: ReadonlySet<string> } = {}
): Map<string, string> {
    const count = new Map<string, number>();
    for (const f of fields) count.set(labelKey(f.label), (count.get(labelKey(f.label)) ?? 0) + 1);
    const taken = new Set([...(options.reserved ?? [])].map(labelKey));

    const labels = new Map<string, string>();
    for (const f of fields) {
        if (options.skip?.has(f.fieldKey)) continue;
        const base = f.label.trim().replace(/\s+/g, ' ');
        let label = base;
        if ((count.get(labelKey(base)) ?? 0) > 1 || taken.has(labelKey(base))) {
            const prefix = sectionPrefix(f);
            if (prefix && !labelKey(base).startsWith(`${labelKey(prefix)} `)) label = `${prefix} ${base}`;
        }
        if (taken.has(labelKey(label))) label = `${label} (${capitalizeWords(f.tabLabel || f.tabKey.replace(/_/g, ' '))})`;
        const stem = label;
        for (let n = 2; taken.has(labelKey(label)); n += 1) label = `${stem} ${n}`;
        taken.add(labelKey(label));
        labels.set(f.fieldKey, label);
    }
    return labels;
}
