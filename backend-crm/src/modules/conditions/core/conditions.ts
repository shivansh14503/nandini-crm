/**
 * Condition engine (admin plan F-02, docs/system-design.md §3.9): one condition language for every rule an admin
 * builds (layout and validation rules, assignment, workflows, SLAs, approvals, duplicate rules, report filters).
 *
 * The model is the Filter dialog's (field, operator, value), so a rule reads like a filter: the same operator names
 * for the same tests, grouped with ALL (and) / ANY (or), nested up to MAX_DEPTH. Rules add a few operators filters
 * don't need: negations, empty / not empty, and "changed" tests that compare the record with its previous version.
 *
 * Pure and dependency-free: the frontend gets an exact copy (frontend-crm/src/lib/conditions, written by
 * `npm run sync:conditions`; contractSync.test.ts fails while the copies differ), so a rule shows the same answer in
 * the app (layout rules, "Test on a record") as on the server (validation, workflows).
 *
 * Inputs: a day is `YYYY-MM-DD`; an ISO timestamp with a zone (`2026-12-01T05:30:00Z`) is read on the business
 * calendar of `context.timeZone`; numbers may arrive as numeric strings ("12,500.00", "18%").
 */

// ─── Model ──────────────────────────────────────────────────────────────────────

/** How a field is tested (the Filter dialog's kinds). `days` is a whole number of days, such as a lead's age. */
export const CONDITION_FIELD_KINDS = ['options', 'text', 'number', 'days', 'date', 'boolean'] as const;
export type ConditionFieldKind = (typeof CONDITION_FIELD_KINDS)[number];

/**
 * Every operator. The first block are the Filter dialog's (backend FILTER_OPERATORS, same meaning); the rest are rule
 * operators.
 */
export const CONDITION_OPERATORS = [
    'in',
    'contains',
    'equals',
    'before',
    'after',
    'between',
    'today',
    'yesterday',
    'tomorrow',
    'this_week',
    'this_month',
    'last_7_days',
    'last_30_days',
    'next_7_days',
    'gte',
    'lte',
    'is',
    // Rule operators
    'not_in',
    'not_contains',
    'not_equals',
    'empty',
    'not_empty',
    /** Number / days: more than, less than (`gte` / `lte` include the value itself). */
    'gt',
    'lt',
    /** Date: from today up to N days ahead (value = N). */
    'within_next_days',
    /** Date: from N days ago up to today (value = N). */
    'within_last_days',
    /** Date: more than N days ago (value = N). */
    'older_than_days',
    /** The value differs from the previous version of the record (an update; never true on create). */
    'changed',
    /** Changed, and the new value matches `values` (options) or `value`. */
    'changed_to',
    /** Changed, and the old value matched `values` (options) or `value`. */
    'changed_from',
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export interface ConditionRule {
    field: string;
    op: ConditionOperator;
    /** Options operators: the picked option values. */
    values?: string[];
    /** Text, a number, a day (YYYY-MM-DD), a number of days, or yes / no. */
    value?: string;
    /** Upper end of `between`. */
    value2?: string;
}

export interface ConditionGroup {
    /** `all` = every condition holds (AND); `any` = at least one does (OR). */
    match: 'all' | 'any';
    conditions: ConditionNode[];
}

export type ConditionNode = ConditionRule | ConditionGroup;

export const isConditionGroup = (node: ConditionNode): node is ConditionGroup =>
    typeof node === 'object' && node !== null && Array.isArray((node as ConditionGroup).conditions);

export interface ConditionOption {
    value: string;
    label: string;
}

/**
 * What a `number` field counts, so the value box can say it (CRM-668): `amount` money in the record's own currency,
 * `rupees` money in ₹, `percent` a percentage. None: a plain number.
 */
export type ConditionFieldUnit = 'amount' | 'rupees' | 'percent';

/** The unit of a Form Builder field type (Amount and Percentage fields); undefined for the rest. */
export const conditionUnitOf = (fieldType: string): ConditionFieldUnit | undefined =>
    fieldType === 'amount' ? 'amount' : fieldType === 'percentage' ? 'percent' : undefined;

/** A field rules can test. `key` is how `getValue` finds it on a record (a form field key, or a pseudo field). */
export interface ConditionField {
    key: string;
    label: string;
    kind: ConditionFieldKind;
    /** `number` fields: what the number counts. */
    unit?: ConditionFieldUnit;
    /** Phone numbers: text matched on digits only. */
    digitsOnly?: boolean;
    /** `options` fields: what a picker offers (values are matched case-insensitively). */
    options?: readonly ConditionOption[];
}

export const MAX_DEPTH = 3;
export const MAX_RULES = 50;

/** Which operators each kind of field takes, in the order a picker lists them. */
export const OPERATORS_BY_KIND: Readonly<Record<ConditionFieldKind, readonly ConditionOperator[]>> = {
    options: ['in', 'not_in', 'empty', 'not_empty', 'changed', 'changed_to', 'changed_from'],
    text: ['contains', 'not_contains', 'equals', 'not_equals', 'empty', 'not_empty', 'changed', 'changed_to', 'changed_from'],
    number: ['equals', 'not_equals', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'not_empty', 'changed'],
    days: ['equals', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'not_empty'],
    date: [
        'equals',
        'before',
        'after',
        'between',
        'today',
        'yesterday',
        'tomorrow',
        'this_week',
        'this_month',
        'last_7_days',
        'last_30_days',
        'next_7_days',
        'within_next_days',
        'within_last_days',
        'older_than_days',
        'empty',
        'not_empty',
        'changed',
    ],
    boolean: ['is', 'changed'],
};

export const OPERATOR_LABELS: Readonly<Record<ConditionOperator, string>> = {
    in: 'is any of',
    not_in: 'is none of',
    contains: 'contains',
    not_contains: 'does not contain',
    equals: 'is',
    not_equals: 'is not',
    before: 'is before',
    after: 'is after',
    between: 'is between',
    today: 'is today',
    yesterday: 'is yesterday',
    tomorrow: 'is tomorrow',
    this_week: 'is this week',
    this_month: 'is this month',
    last_7_days: 'is in the last 7 days',
    last_30_days: 'is in the last 30 days',
    next_7_days: 'is in the next 7 days',
    within_next_days: 'is within the next … days',
    within_last_days: 'is within the last … days',
    older_than_days: 'is more than … days ago',
    gt: 'is more than',
    gte: 'is at least',
    lt: 'is less than',
    lte: 'is at most',
    is: 'is',
    empty: 'is empty',
    not_empty: 'is not empty',
    changed: 'changed',
    changed_to: 'changed to',
    changed_from: 'changed from',
};

/** Operators that take no value. */
const NO_VALUE: ReadonlySet<ConditionOperator> = new Set([
    'today',
    'yesterday',
    'tomorrow',
    'this_week',
    'this_month',
    'last_7_days',
    'last_30_days',
    'next_7_days',
    'empty',
    'not_empty',
    'changed',
]);
const DAY_COUNT_OPS: ReadonlySet<ConditionOperator> = new Set(['within_next_days', 'within_last_days', 'older_than_days']);
const CHANGE_OPS: ReadonlySet<ConditionOperator> = new Set(['changed', 'changed_to', 'changed_from']);

// ─── Fields from Form Builder ──────────────────────────────────────────────────

/** The parts of a Form Builder field the engine needs (backend FormFieldDefinitionDto / frontend the same type). */
export interface FormFieldLike {
    fieldKey: string;
    label: string;
    fieldType: string;
    isActive: boolean;
    dropdownCategoryKey?: string | null;
    /** The form section; names fields that share a label ("Country (Billing Address)"). */
    sectionLabel?: string | null;
}

/** The parts of a dropdown the engine needs. */
export interface DropdownLike {
    key: string;
    options: readonly { value: string; label?: string | null; isActive?: boolean }[];
}

/** Fields holding a CRM username; tested as options over `users` (the same as the Filter dialog). */
export const USER_FIELD_KEYS: ReadonlySet<string> = new Set(['assignedTo', 'leadGivenBy', 'createdBy']);
const TEXT_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'email', 'uppercase', 'pincode', 'phone', 'lookup']);
const NUMBER_TYPES: ReadonlySet<string> = new Set(['number', 'amount', 'percentage']);

/**
 * How a Form Builder field type is tested, the same way the Filter dialog does (frontend TableFilter/filterFields.ts):
 * dropdowns are options (a select without a dropdown is text), dates and date-times are dates, a checkbox is yes / no,
 * lookups and text types are text, amounts and percentages are numbers. Uploaded files can't be tested (undefined).
 */
export function conditionKindOf(fieldType: string, hasDropdown: boolean): ConditionFieldKind | undefined {
    if (fieldType === 'select' || fieldType === 'multiselect') return hasDropdown ? 'options' : 'text';
    if (fieldType === 'date' || fieldType === 'datetime') return 'date';
    if (fieldType === 'checkbox') return 'boolean';
    if (TEXT_TYPES.has(fieldType)) return 'text';
    if (NUMBER_TYPES.has(fieldType)) return 'number';
    return undefined;
}

/** "BILLING ADDRESS" → "Billing Address"; a section label already in mixed case stays as it is. */
const sectionTitle = (label: string): string =>
    label === label.toUpperCase() ? label.toLowerCase().replace(/(^|[\s/(-])\p{L}/gu, (m) => m.toUpperCase()) : label;

/**
 * Labels that tell a list of form fields apart: a label two fields share gets the field's section,
 * "Country (Billing Address)" and "Country (Shipping Address)"; the rest stay as they are. By field key. Field pickers
 * (rule conditions, workflow and mass update "Set a field") use it so the same name never shows twice.
 */
export function distinctFieldLabels(fields: readonly Pick<FormFieldLike, 'fieldKey' | 'label' | 'sectionLabel'>[]): Map<string, string> {
    const count = new Map<string, number>();
    for (const f of fields) count.set(f.label.trim().toLowerCase(), (count.get(f.label.trim().toLowerCase()) ?? 0) + 1);
    return new Map(
        fields.map((f) => {
            const section = f.sectionLabel?.trim();
            const shared = (count.get(f.label.trim().toLowerCase()) ?? 0) > 1;
            return [f.fieldKey, shared && section ? `${f.label} (${sectionTitle(section)})` : f.label];
        }),
    );
}

/**
 * The fields a module's rules can test: its active Form Builder fields (custom fields included), then the record
 * fields every module has (Date Created, Date Modified, Created By, Age, Unmodified Since). `users` are the options
 * of user fields (Assigned To, Created By); without them those fields are text. The caller's `getValue` resolves
 * `ageDays` / `unmodifiedDays` (whole days since createdAt / updatedAt). Fields that share a label (the Country of the
 * billing and of the shipping address) carry their section in it: "Country (Billing Address)".
 */
export function conditionFieldsFromForm(
    fields: readonly FormFieldLike[],
    dropdowns: readonly DropdownLike[],
    users?: readonly ConditionOption[],
): ConditionField[] {
    const byKey = new Map(dropdowns.map((d) => [d.key, d]));
    const out: ConditionField[] = [];
    const userField = (key: string, label: string): ConditionField =>
        users ? { key, label, kind: 'options', options: users } : { key, label, kind: 'text' };
    for (const f of fields) {
        if (!f.isActive) continue;
        if (USER_FIELD_KEYS.has(f.fieldKey)) {
            out.push(userField(f.fieldKey, f.label));
            continue;
        }
        const dropdown = f.dropdownCategoryKey ? byKey.get(f.dropdownCategoryKey) : undefined;
        const kind = conditionKindOf(f.fieldType, Boolean(dropdown));
        if (!kind) continue;
        const field: ConditionField = { key: f.fieldKey, label: f.label, kind };
        if (kind === 'text' && f.fieldType === 'phone') field.digitsOnly = true;
        const unit = conditionUnitOf(f.fieldType);
        if (kind === 'number' && unit) field.unit = unit;
        if (kind === 'options' && dropdown) {
            field.options = dropdown.options.filter((o) => o.isActive !== false).map((o) => ({ value: o.value, label: o.label || o.value }));
        }
        out.push(field);
    }
    const listed = new Set(out.map((f) => f.key));
    const labels = distinctFieldLabels(fields.filter((f) => listed.has(f.fieldKey)));
    for (const f of out) f.label = labels.get(f.key) ?? f.label;
    const has = new Set(out.map((f) => f.key));
    const record: ConditionField[] = [
        { key: 'createdAt', label: 'Date Created', kind: 'date' },
        { key: 'updatedAt', label: 'Date Modified', kind: 'date' },
        userField('createdBy', 'Created By'),
        { key: 'ageDays', label: 'Age (Days)', kind: 'days' },
        { key: 'unmodifiedDays', label: 'Unmodified Since (Days)', kind: 'days' },
    ];
    return [...out, ...record.filter((f) => !has.has(f.key))];
}

// ─── Validation ────────────────────────────────────────────────────────────────

export interface ConditionProblem {
    /** Where in the tree: indexes from the root group, e.g. [1, 0] = the first condition of the second entry. */
    path: number[];
    message: string;
}

const isDay = (v: string | undefined): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
/** A day the calendar has, in a year somebody means: a date field makes the year 26 of a typed "26", and no clock counts from there. */
const isPickedDay = (v: string | undefined) => isDay(v) && /^(19|2\d)/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
/** Counted back from today, more days than this lead out of the calendar. */
const MOST_DAYS_OLD = 100_000;
const isNumber = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v));
const isWholeDays = (v: string | undefined): v is string => isNumber(v) && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 3650;

/** What is wrong with one condition for its field (undefined = complete and valid). */
export function ruleProblem(rule: ConditionRule, field: ConditionField | undefined): string | undefined {
    if (!field) return `"${rule.field}" is not a field rules can use.`;
    if (!OPERATORS_BY_KIND[field.kind].includes(rule.op)) return `${field.label} can't use "${OPERATOR_LABELS[rule.op] ?? rule.op}".`;
    if (NO_VALUE.has(rule.op)) return undefined;
    if (DAY_COUNT_OPS.has(rule.op)) return isWholeDays(rule.value) ? undefined : `Enter a number of days (0 to 3650) for ${field.label}.`;
    switch (field.kind) {
        case 'options':
            return rule.values && rule.values.length > 0 ? undefined : `Pick at least one value for ${field.label}.`;
        case 'text':
            return rule.value?.trim() ? undefined : `Enter a value for ${field.label}.`;
        case 'number':
        case 'days':
            if (!isNumber(rule.value)) return `Enter a number for ${field.label}.`;
            if (rule.op === 'between' && !isNumber(rule.value2)) return `Enter both numbers for ${field.label}.`;
            return field.kind === 'days' && [rule.value, rule.op === 'between' ? rule.value2 : 0].some((days) => Math.abs(Number(days)) > MOST_DAYS_OLD) ? `Enter at most ${MOST_DAYS_OLD} days for ${field.label}.` : undefined;
        case 'boolean':
            return rule.value === 'yes' || rule.value === 'no' ? undefined : `Pick Yes or No for ${field.label}.`;
        case 'date': {
            const days = rule.op === 'between' ? [rule.value, rule.value2] : [rule.value];
            if (!days.every(isDay)) return `Pick ${days.length === 2 ? 'both dates' : 'a date'} for ${field.label}.`;
            return days.every(isPickedDay) ? undefined : `Pick a date between the years 1900 and 2999 for ${field.label}.`;
        }
    }
}

/**
 * Everything wrong with a condition tree for these fields, in tree order; empty = valid. An empty group is valid
 * (it holds for every record: "no conditions").
 */
export function validateConditions(root: ConditionGroup, fields: readonly ConditionField[]): ConditionProblem[] {
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const problems: ConditionProblem[] = [];
    let rules = 0;
    const walk = (group: ConditionGroup, path: number[], depth: number) => {
        if (group.match !== 'all' && group.match !== 'any') problems.push({ path, message: 'A group must match all or any of its conditions.' });
        if (depth > MAX_DEPTH) {
            problems.push({ path, message: `Groups can be nested at most ${MAX_DEPTH} levels deep.` });
            return;
        }
        group.conditions.forEach((node, i) => {
            const here = [...path, i];
            if (isConditionGroup(node)) {
                walk(node, here, depth + 1);
                return;
            }
            rules++;
            const message = ruleProblem(node, byKey.get(node.field));
            if (message) problems.push({ path: here, message });
        });
    };
    walk(root, [], 1);
    if (rules > MAX_RULES) problems.push({ path: [], message: `A rule can have at most ${MAX_RULES} conditions.` });
    return problems;
}

// ─── Evaluation ────────────────────────────────────────────────────────────────

export interface ConditionContext {
    /** Today on the business calendar, `YYYY-MM-DD`. */
    today: string;
    /** IANA zone of the business calendar, to read ISO timestamps as days (e.g. Asia/Kolkata). */
    timeZone: string;
    /** The record's field value by key. */
    getValue: (record: unknown, key: string) => unknown;
    /** The record before this change (updates only), for `changed` operators; absent on create. */
    previous?: unknown;
}

export interface RuleResult {
    path: number[];
    field: string;
    op: ConditionOperator;
    matched: boolean;
}

/** Whether the tree holds for the record, and how each rule came out (the "why" of a rule run). */
export interface ConditionResult {
    matched: boolean;
    rules: RuleResult[];
}

function asStrings(value: unknown): string[] {
    if (value === undefined || value === null || value === '') return [];
    if (Array.isArray(value)) return value.flatMap(asStrings);
    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        return asStrings(obj.value ?? obj.email ?? obj.name ?? obj.label);
    }
    return [String(value)];
}

/** A number, or a numeric string ("12,500.00", "18%"); undefined when empty or not a number. */
export function toNumber(raw: unknown): number | undefined {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const n = Number(raw.replace(/[,%\s]/g, ''));
    return Number.isFinite(n) ? n : undefined;
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** The business-calendar day of a stored day, wall clock or ISO timestamp; undefined when it isn't a date. */
export function toDay(value: unknown, timeZone: string): string | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : toDay(value.toISOString(), timeZone);
    if (typeof value !== 'string' || !value) return undefined;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    if (/T.*(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return undefined;
        let fmt = dayFormatters.get(timeZone);
        if (!fmt) {
            fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
            dayFormatters.set(timeZone, fmt);
        }
        return fmt.format(d);
    }
    const head = value.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : undefined;
}

/** `day` moved by whole days (calendar arithmetic, no time zone). */
export function addDays(day: string, days: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

/** Inclusive [from, to] of a date operator ('' = open end); undefined when its inputs are missing. */
export function dateRange(rule: Pick<ConditionRule, 'op' | 'value' | 'value2'>, today: string): [string, string] | undefined {
    const n = Number(rule.value);
    switch (rule.op) {
        case 'equals':
            return isDay(rule.value) ? [rule.value, rule.value] : undefined;
        case 'before':
            return isDay(rule.value) ? ['', addDays(rule.value, -1)] : undefined;
        case 'after':
            return isDay(rule.value) ? [addDays(rule.value, 1), ''] : undefined;
        case 'between': {
            if (!isDay(rule.value) || !isDay(rule.value2)) return undefined;
            return rule.value > rule.value2 ? [rule.value2, rule.value] : [rule.value, rule.value2];
        }
        case 'today':
            return [today, today];
        case 'yesterday':
            return [addDays(today, -1), addDays(today, -1)];
        case 'tomorrow':
            return [addDays(today, 1), addDays(today, 1)];
        case 'this_week': {
            // Monday-to-Sunday week.
            const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
            const monday = addDays(today, -((weekday + 6) % 7));
            return [monday, addDays(monday, 6)];
        }
        case 'this_month': {
            const first = `${today.slice(0, 7)}-01`;
            const nextFirst = new Date(`${first}T00:00:00Z`);
            nextFirst.setUTCMonth(nextFirst.getUTCMonth() + 1);
            return [first, addDays(nextFirst.toISOString().slice(0, 10), -1)];
        }
        case 'last_7_days':
            return [addDays(today, -6), today];
        case 'last_30_days':
            return [addDays(today, -29), today];
        case 'next_7_days':
            return [today, addDays(today, 6)];
        case 'within_next_days':
            return isWholeDays(rule.value) ? [today, addDays(today, n)] : undefined;
        case 'within_last_days':
            return isWholeDays(rule.value) ? [addDays(today, -n), today] : undefined;
        case 'older_than_days':
            return isWholeDays(rule.value) ? ['', addDays(today, -n - 1)] : undefined;
        default:
            return undefined;
    }
}

const digits = (s: string) => s.replace(/\D/g, '');
const lower = (s: string) => s.trim().toLowerCase();
const truthy = (raw: unknown) => raw === true || raw === 1 || (typeof raw === 'string' && ['true', 'yes', '1'].includes(lower(raw)));

function isEmpty(field: ConditionField, raw: unknown): boolean {
    if (field.kind === 'number' || field.kind === 'days') return toNumber(raw) === undefined;
    if (field.kind === 'boolean') return raw === undefined || raw === null || raw === '';
    return asStrings(raw).every((v) => !v.trim());
}

/** A comparable form of a value, for "changed" (options as a sorted set, numbers as numbers, dates as days). */
function comparable(field: ConditionField, raw: unknown, timeZone: string): string {
    switch (field.kind) {
        case 'number':
        case 'days':
            return String(toNumber(raw) ?? '');
        case 'boolean':
            return isEmpty(field, raw) ? '' : String(truthy(raw));
        case 'date':
            return toDay(raw, timeZone) ?? '';
        case 'options':
            return JSON.stringify([...new Set(asStrings(raw).map(lower))].sort());
        case 'text':
            return lower(asStrings(raw).join(' '));
    }
}

/** The value test of a rule, without "changed" (used for the current and, for changed_from, the previous value). */
function valueMatches(field: ConditionField, rule: ConditionRule, raw: unknown, context: ConditionContext): boolean {
    switch (rule.op) {
        case 'empty':
            return isEmpty(field, raw);
        case 'not_empty':
            return !isEmpty(field, raw);
        default:
            break;
    }
    switch (field.kind) {
        case 'options': {
            const wanted = new Set((rule.values ?? []).map(lower));
            const any = asStrings(raw).some((v) => wanted.has(lower(v)));
            return rule.op === 'not_in' ? !any : any;
        }
        case 'text': {
            const values = asStrings(raw);
            const q = lower(rule.value ?? '');
            if (rule.op === 'equals' || rule.op === 'not_equals' || rule.op === 'changed_to' || rule.op === 'changed_from') {
                const same = values.some((v) => (field.digitsOnly && digits(q) ? digits(v) === digits(q) : lower(v) === q));
                return rule.op === 'not_equals' ? !same : same;
            }
            const found = values.some((v) => (field.digitsOnly && digits(q) ? digits(v).includes(digits(q)) : lower(v).includes(q)));
            return rule.op === 'not_contains' ? !found : found;
        }
        case 'number':
        case 'days': {
            const value = toNumber(raw);
            const n = Number(rule.value);
            if (value === undefined) return rule.op === 'not_equals';
            switch (rule.op) {
                case 'gt':
                    return value > n;
                case 'gte':
                    return value >= n;
                case 'lt':
                    return value < n;
                case 'lte':
                    return value <= n;
                case 'between': {
                    const [lo, hi] = [n, Number(rule.value2)].sort((a, b) => a - b);
                    return value >= lo && value <= hi;
                }
                case 'not_equals':
                    return value !== n;
                default:
                    return value === n;
            }
        }
        case 'boolean':
            return rule.value === 'yes' ? truthy(raw) : !truthy(raw);
        case 'date': {
            const range = dateRange(rule, context.today);
            const day = toDay(raw, context.timeZone);
            if (!range || !day) return false;
            const [from, to] = range;
            return (!from || day >= from) && (!to || day <= to);
        }
    }
}

function ruleMatches(field: ConditionField, rule: ConditionRule, record: unknown, context: ConditionContext): boolean {
    const raw = context.getValue(record, rule.field);
    if (!CHANGE_OPS.has(rule.op)) return valueMatches(field, rule, raw, context);
    if (context.previous === undefined) return false;
    const before = context.getValue(context.previous, rule.field);
    if (comparable(field, raw, context.timeZone) === comparable(field, before, context.timeZone)) return false;
    if (rule.op === 'changed') return true;
    // changed_to / changed_from test like "is any of" (options) or "is" (text).
    const asIs: ConditionRule = { ...rule, op: field.kind === 'options' ? 'in' : 'equals' };
    return valueMatches(field, asIs, rule.op === 'changed_to' ? raw : before, context);
}

/**
 * Evaluates a condition tree against a record. A rule on an unknown field, or one that isn't complete, counts as not
 * matched (validate trees with `validateConditions` before saving them). An empty group matches.
 */
export function evaluateConditions(root: ConditionGroup, record: unknown, fields: readonly ConditionField[], context: ConditionContext): ConditionResult {
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const rules: RuleResult[] = [];
    const walk = (group: ConditionGroup, path: number[], depth: number): boolean => {
        if (depth > MAX_DEPTH) return false;
        // Every rule is evaluated (no short circuit) so the result explains all of them.
        const outcomes = group.conditions.map((node, i) => {
            const here = [...path, i];
            if (isConditionGroup(node)) return walk(node, here, depth + 1);
            const field = byKey.get(node.field);
            const matched = Boolean(field) && !ruleProblem(node, field) && ruleMatches(field!, node, record, context);
            rules.push({ path: here, field: node.field, op: node.op, matched });
            return matched;
        });
        if (outcomes.length === 0) return true;
        return group.match === 'any' ? outcomes.some(Boolean) : outcomes.every(Boolean);
    };
    return { matched: walk(root, [], 1), rules };
}

/** A plain-English line for a rule ("Status is any of New, In Process"); labels come from the field list. */
export function describeRule(rule: ConditionRule, fields: readonly ConditionField[]): string {
    const field = fields.find((f) => f.key === rule.field);
    const label = field?.label ?? rule.field;
    const op = OPERATOR_LABELS[rule.op] ?? rule.op;
    if (NO_VALUE.has(rule.op)) return `${label} ${op}`;
    if (DAY_COUNT_OPS.has(rule.op)) return `${label} ${op.replace('…', rule.value ?? '…')}`;
    if (rule.values && rule.values.length > 0) {
        const labels = rule.values.map((v) => field?.options?.find((o) => o.value.toLowerCase() === v.toLowerCase())?.label ?? v);
        return `${label} ${op} ${labels.join(', ')}`;
    }
    if (rule.op === 'between') return `${label} ${op} ${rule.value ?? '…'} and ${rule.value2 ?? '…'}`;
    if (field?.kind === 'boolean') return `${label} ${op} ${rule.value === 'yes' ? 'Yes' : 'No'}`;
    return `${label} ${op} ${rule.value ?? '…'}`;
}
