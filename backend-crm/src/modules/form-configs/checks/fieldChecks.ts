/**
 * Per-field validations (Form Builder › field › Validations, Jira CRM-449): the checks an admin adds to a field, such as
 * exact length, starts with, digits only, number range or date window, each with its own error message. Stored on the
 * field as `validationRules.checks` (a list, run in order; the first failing check's message is shown).
 *
 * This file is pure and dependency-free: the frontend gets an exact copy (frontend-crm/src/lib/field-checks, written by
 * `npm run sync:field-checks`), so the form, the Form Builder's "Try a value" box and the server (checkModulePayload:
 * forms, API, imports, web forms, mass update) give the same answer with the same message.
 *
 * - Checks never run on an empty value (Required is its own switch) nor, on the server, on a value a save leaves
 *   unchanged, so a stricter check never blocks editing an older record.
 * - A field that never had checks saved takes its defaults (`DEFAULT_FIELD_CHECKS`, e.g. Tally Serial No: digits only,
 *   exactly 9, starts with 7). Once an admin saves the list, the saved list is what runs (an empty list included).
 * - Formats the system depends on (GST Number, PAN, IFSC, email, phone, PIN) stay coded; see `LOCKED_FORMATS`.
 */

export const FIELD_CHECK_TYPES = [
    'exact_length',
    'min_length',
    'max_length',
    'starts_with',
    'ends_with',
    'contains',
    'not_contains',
    'allowed_chars',
    'not_one_of',
    'case',
    'pattern',
    'min_value',
    'max_value',
    'whole_number',
    'max_decimals',
    'date_min',
    'date_max',
    'not_past',
    'not_future',
    'within_days',
    'email_domains',
    'email_blocked_domains',
    'phone_countries',
    'min_selections',
    'max_selections',
] as const;
export type FieldCheckType = (typeof FIELD_CHECK_TYPES)[number];

export interface FieldCheck {
    /** Stable id (unique in the field's list). */
    id: string;
    type: FieldCheckType;
    /** One value: a count, number, date (`YYYY-MM-DD`), days, text, regex, or a preset (allowed characters, case). */
    value?: string;
    /** Several values: starts with, ends with, doesn't contain, not one of, email domains, phone country codes. */
    values?: string[];
    /** The admin's error message; empty → a sentence written from the field's label and the check. */
    message?: string;
    /** Off: kept, but does nothing. */
    enabled: boolean;
}

/** What a check's value is, which decides its input in the Form Builder. */
export type FieldCheckInput = 'none' | 'count' | 'number' | 'date' | 'days' | 'text' | 'list' | 'chars' | 'case' | 'pattern';

export interface FieldCheckSpec {
    label: string;
    input: FieldCheckInput;
    /** Placeholder for the value box. */
    example?: string;
}

export const FIELD_CHECK_SPECS: Readonly<Record<FieldCheckType, FieldCheckSpec>> = {
    exact_length: { label: 'Exact length', input: 'count', example: '9' },
    min_length: { label: 'Minimum length', input: 'count', example: '3' },
    max_length: { label: 'Maximum length', input: 'count', example: '50' },
    starts_with: { label: 'Starts with', input: 'list', example: '7' },
    ends_with: { label: 'Ends with', input: 'list', example: '.com' },
    contains: { label: 'Contains', input: 'text', example: '-' },
    not_contains: { label: "Doesn't contain", input: 'list', example: 'test' },
    allowed_chars: { label: 'Allowed characters', input: 'chars' },
    not_one_of: { label: 'Not one of', input: 'list', example: 'NA' },
    case: { label: 'Letter case', input: 'case' },
    pattern: { label: 'Pattern (regular expression)', input: 'pattern', example: '[A-Z]{3}-\\d{4}' },
    min_value: { label: 'Minimum', input: 'number', example: '0' },
    max_value: { label: 'Maximum', input: 'number', example: '100' },
    whole_number: { label: 'Whole numbers only', input: 'none' },
    max_decimals: { label: 'Maximum decimal places', input: 'count', example: '2' },
    date_min: { label: 'Earliest date', input: 'date' },
    date_max: { label: 'Latest date', input: 'date' },
    not_past: { label: 'Not in the past', input: 'none' },
    not_future: { label: 'Not in the future', input: 'none' },
    within_days: { label: 'Within days of today', input: 'days', example: '90' },
    email_domains: { label: 'Allowed domains', input: 'list', example: 'nandiniinfosys.com' },
    email_blocked_domains: { label: 'Blocked domains', input: 'list', example: 'gmail.com' },
    phone_countries: { label: 'Allowed country codes', input: 'list', example: '+91' },
    min_selections: { label: 'Minimum selections', input: 'count', example: '1' },
    max_selections: { label: 'Maximum selections', input: 'count', example: '3' },
};

/** Allowed characters presets. */
export const ALLOWED_CHARS = {
    digits: 'Digits only',
    letters: 'Letters only',
    letters_digits: 'Letters and digits only',
    no_spaces: 'No spaces',
} as const;
export type AllowedChars = keyof typeof ALLOWED_CHARS;

const ALLOWED_CHARS_TEST: Readonly<Record<AllowedChars, RegExp>> = {
    digits: /^\d*$/,
    letters: /^[\p{L} ]*$/u,
    letters_digits: /^[\p{L}\d]*$/u,
    no_spaces: /^\S*$/,
};

/** Letter case styles: the value is converted (never refused). */
export const CASE_STYLES = {
    upper: 'UPPER CASE',
    lower: 'lower case',
    title: 'Title Case',
} as const;
export type CaseStyle = keyof typeof CASE_STYLES;

const TEXT_CHECKS: readonly FieldCheckType[] = [
    'exact_length',
    'min_length',
    'max_length',
    'starts_with',
    'ends_with',
    'contains',
    'not_contains',
    'allowed_chars',
    'not_one_of',
    'case',
    'pattern',
];
const NUMBER_CHECKS: readonly FieldCheckType[] = ['min_value', 'max_value', 'whole_number', 'max_decimals'];
const DATE_CHECKS: readonly FieldCheckType[] = ['date_min', 'date_max', 'not_past', 'not_future', 'within_days'];

/**
 * The checks a field type offers. Long text has no maximum length (owner rule: long text has no limit). Select,
 * checkbox, record link, lookup and file fields have none: their options are limited through Field Rules.
 */
export function checkTypesFor(fieldType: string): readonly FieldCheckType[] {
    switch (fieldType) {
        case 'text':
            return TEXT_CHECKS;
        case 'uppercase':
            return TEXT_CHECKS.filter((t) => t !== 'case');
        case 'textarea':
            return ['min_length', 'not_contains'];
        case 'pincode':
            return ['starts_with', 'not_one_of'];
        case 'number':
        case 'amount':
        case 'percentage':
            return NUMBER_CHECKS;
        case 'date':
        case 'datetime':
            return DATE_CHECKS;
        case 'email':
            return ['email_domains', 'email_blocked_domains', 'max_length'];
        case 'phone':
            return ['phone_countries'];
        case 'multiselect':
            return ['min_selections', 'max_selections'];
        default:
            return [];
    }
}

/** Checks a built-in field has until an admin saves its own list (keyed by field key, built-in fields only). */
export const DEFAULT_FIELD_CHECKS: Readonly<Record<string, readonly FieldCheck[]>> = {
    tallySerialNo: [
        { id: 'tally-digits', type: 'allowed_chars', value: 'digits', enabled: true },
        { id: 'tally-length', type: 'exact_length', value: '9', enabled: true },
        { id: 'tally-starts', type: 'starts_with', values: ['7'], enabled: true },
    ],
    // Contracts: at least one visit.
    allocatedVisits: [
        { id: 'visits-whole', type: 'whole_number', enabled: true },
        { id: 'visits-min', type: 'min_value', value: '1', enabled: true },
    ],
};

/**
 * The field whose checks also apply to the Tally Serial Nos typed on opportunity products (line items have no Form
 * Builder field of their own). The Form Builder applies a Tally Serial No change to every form's field by default.
 */
export const TALLY_SERIAL_FIELD = { module: 'contracts', fieldKey: 'tallySerialNo', label: 'Tally Serial No', fieldType: 'text' } as const;

/**
 * Formats that are always checked and can't be removed, because other parts of the system rely on them (GST lookups,
 * tax documents, email, calls). Built-in fields by key, then any field by type. Admins can only add checks on top.
 */
const LOCKED_FORMATS_BY_KEY: Readonly<Record<string, string>> = {
    gstNumber: 'must be a valid 15-character GST Number, with a real state code and check digit',
    panNumber: 'must be a valid 10-character PAN',
    ifscCode: 'must be a valid 11-character IFSC code',
    website: 'must be a valid web address',
};
const LOCKED_FORMATS_BY_TYPE: Readonly<Record<string, string>> = {
    email: 'must be a valid email address',
    phone: 'must be a valid phone number with country code (India: exactly 10 digits)',
    pincode: 'must be a valid PIN / postal code (India: 6 digits)',
    number: 'must be a number',
    amount: 'must be an amount of at most 2 decimals, not negative',
    percentage: 'must be between 0 and 100',
    date: 'must be a valid date',
    datetime: 'must be a valid date and time',
};

/** The locked format sentence shown for a field ("Always checked: …"), if it has one. */
export function lockedFormatOf(field: { fieldKey: string; fieldType: string; isSystem?: boolean }): string | undefined {
    return (field.isSystem ? LOCKED_FORMATS_BY_KEY[field.fieldKey] : undefined) ?? LOCKED_FORMATS_BY_TYPE[field.fieldType];
}

// ── Stored checks ────────────────────────────────────────────────────────────

export const MAX_FIELD_CHECKS = 20;
/** Longest regex an admin may save; longer ones are refused (and ignored if stored). */
export const MAX_PATTERN_LENGTH = 200;
const MAX_LIST_VALUES = 50;
const MAX_VALUE_LENGTH = 100;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCheckType = (value: unknown): value is FieldCheckType => typeof value === 'string' && (FIELD_CHECK_TYPES as readonly string[]).includes(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined);

/** One stored check, shaped (unknown types and keys dropped). */
function parseCheck(raw: unknown, index: number): FieldCheck | null {
    if (!isRecord(raw) || !isCheckType(raw.type)) return null;
    const check: FieldCheck = { id: typeof raw.id === 'string' && raw.id ? raw.id : `check-${index + 1}`, type: raw.type, enabled: raw.enabled !== false };
    const value = text(raw.value);
    if (value !== undefined) check.value = value;
    if (Array.isArray(raw.values)) check.values = raw.values.map(text).filter((v): v is string => v !== undefined);
    if (typeof raw.message === 'string' && raw.message.trim()) check.message = raw.message;
    return check;
}

/** Checks set with the keys that came before the list (`min`, `max`, `minLength`, `maxLength`, `pattern`). */
function legacyChecks(fieldType: string, rules: Record<string, unknown>): FieldCheck[] {
    const out: FieldCheck[] = [];
    const add = (id: string, type: FieldCheckType, value: unknown, message?: unknown) => {
        const v = text(value);
        if (v === undefined || v === '') return;
        out.push({ id, type, value: v, enabled: true, ...(typeof message === 'string' && message ? { message } : {}) });
    };
    const isDate = fieldType === 'date' || fieldType === 'datetime';
    const isSelections = fieldType === 'multiselect';
    add('legacy-min', isDate ? 'date_min' : 'min_value', isDate && typeof rules.min === 'string' ? rules.min.slice(0, 10) : rules.min);
    add('legacy-max', isDate ? 'date_max' : 'max_value', isDate && typeof rules.max === 'string' ? rules.max.slice(0, 10) : rules.max);
    add('legacy-min-length', isSelections ? 'min_selections' : 'min_length', rules.minLength);
    add('legacy-max-length', isSelections ? 'max_selections' : 'max_length', rules.maxLength);
    add('legacy-pattern', 'pattern', rules.pattern, rules.patternMessage);
    return out;
}

/** True when the field's rules hold a saved check list (even an empty one). */
export const hasSavedChecks = (rules: Record<string, unknown> | null | undefined): boolean => Array.isArray(rules?.checks);

export interface CheckedField {
    fieldKey: string;
    fieldType: string;
    isSystem?: boolean;
    validationRules?: Record<string, unknown> | null;
}

/**
 * The field's checks as stored (off ones included): the saved list, else the keys that came before it, else the
 * built-in field's defaults. Checks its type doesn't offer are left out.
 */
export function storedFieldChecks(field: CheckedField): FieldCheck[] {
    const rules = field.validationRules ?? null;
    const offered = new Set(checkTypesFor(field.fieldType));
    let checks: FieldCheck[];
    if (rules && Array.isArray(rules.checks)) checks = rules.checks.map(parseCheck).filter((c): c is FieldCheck => c !== null);
    else {
        checks = rules ? legacyChecks(field.fieldType, rules) : [];
        if (checks.length === 0 && field.isSystem) checks = (DEFAULT_FIELD_CHECKS[field.fieldKey] ?? []).map((c) => ({ ...c, values: c.values ? [...c.values] : undefined }));
    }
    return checks.filter((c) => offered.has(c.type));
}

/** The checks that run (switched on). */
export const activeFieldChecks = (field: CheckedField): FieldCheck[] => storedFieldChecks(field).filter((c) => c.enabled);

/**
 * The rules JSON to store for `checks`: the field's other keys kept (a Record link's module), the keys that came
 * before the list dropped.
 */
export function rulesWithChecks(rules: Record<string, unknown> | null | undefined, checks: readonly FieldCheck[]): Record<string, unknown> {
    const { min: _min, max: _max, minLength: _minLength, maxLength: _maxLength, pattern: _pattern, patternMessage: _patternMessage, checks: _checks, ...rest } = rules ?? {};
    return { ...rest, checks: checks.map((c) => ({ ...c })) };
}

// ── Running checks ───────────────────────────────────────────────────────────

export interface CheckTarget {
    label: string;
    fieldType: string;
}

export interface CheckContext {
    /** Business-timezone today, `YYYY-MM-DD`. */
    today: string;
}

const NUMBER_TEXT = /^-?\d+(\.\d+)?$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}/;
/** Nested quantifiers such as `(a+)+` can take forever on some text: refused. */
const RISKY_PATTERN = /(\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)|\\[dDwWsS.][+*]|\.[+*])[+*{]/;

/** The pattern compiled, anchored so it describes the whole value; undefined when it isn't usable. */
export function compileCheckPattern(source: string | undefined): RegExp | undefined {
    if (!source || source.length > MAX_PATTERN_LENGTH || RISKY_PATTERN.test(source)) return undefined;
    try {
        return new RegExp(`^(?:${source})$`, 'u');
    } catch {
        return undefined;
    }
}

const countOf = (check: FieldCheck): number | undefined => {
    const n = Number(check.value);
    return check.value !== undefined && check.value.trim() !== '' && Number.isFinite(n) ? n : undefined;
};
const listOf = (check: FieldCheck): string[] => (check.values ?? []).map((v) => v.trim()).filter(Boolean);
const lower = (s: string) => s.toLocaleLowerCase('en');

/** Text entries of a value: a string, a number, or a list of them (email rows `{ email }` included). */
function textsOf(value: unknown): string[] {
    const one = (v: unknown): string | undefined => {
        if (typeof v === 'string') return v.trim();
        if (typeof v === 'number' && Number.isFinite(v)) return String(v);
        if (isRecord(v) && typeof v.email === 'string') return v.email.trim();
        return undefined;
    };
    if (Array.isArray(value)) return value.map(one).filter((v): v is string => Boolean(v));
    const single = one(value);
    return single ? [single] : [];
}

const quoteList = (items: readonly string[]): string => {
    const quoted = items.map((i) => `"${i}"`);
    return quoted.length <= 1 ? (quoted[0] ?? '') : `${quoted.slice(0, -1).join(', ')} or ${quoted[quoted.length - 1]}`;
};
const plainList = (items: readonly string[]): string => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`);

/** "digits" when the field also takes digits only, so "exactly 9 digits" reads like the rule people know. */
const unitOf = (checks: readonly FieldCheck[], n: number) => {
    const digits = checks.some((c) => c.enabled && c.type === 'allowed_chars' && c.value === 'digits');
    const word = digits ? 'digit' : 'character';
    return n === 1 ? word : `${word}s`;
};

const daysBetween = (a: string, b: string): number => {
    const toDay = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / 86_400_000;
    return toDay(a) - toDay(b);
};

/** The sentence a failed check shows when the admin wrote none. `entered`: the failing text, for "you entered 7". */
export function defaultCheckMessage(target: CheckTarget, check: FieldCheck, checks: readonly FieldCheck[] = [check], entered?: string): string {
    const { label } = target;
    const n = countOf(check) ?? 0;
    const list = listOf(check);
    switch (check.type) {
        case 'exact_length':
            return `${label} must be exactly ${n} ${unitOf(checks, n)}${entered !== undefined ? ` (you entered ${[...entered].length})` : ''}.`;
        case 'min_length':
            return `${label} must have at least ${n} ${unitOf(checks, n)}.`;
        case 'max_length':
            return `${label} cannot exceed ${n} ${unitOf(checks, n)}.`;
        case 'starts_with':
            return `${label} must start with ${plainList(list)}.`;
        case 'ends_with':
            return `${label} must end with ${plainList(list)}.`;
        case 'contains':
            return `${label} must contain "${check.value ?? ''}".`;
        case 'not_contains':
            return `${label} can't contain ${quoteList(list)}.`;
        case 'allowed_chars':
            switch (check.value as AllowedChars) {
                case 'digits':
                    return `${label} can contain digits only.`;
                case 'letters':
                    return `${label} can contain letters only.`;
                case 'letters_digits':
                    return `${label} can contain letters and digits only.`;
                default:
                    return `${label} can't contain spaces.`;
            }
        case 'not_one_of':
            return `${label} can't be ${quoteList(list)}.`;
        case 'case':
            return `${label} must be in ${CASE_STYLES[check.value as CaseStyle] ?? 'the right case'}.`;
        case 'pattern':
            return `${label} is not in the expected format.`;
        case 'min_value':
            return `${label} must be at least ${check.value}.`;
        case 'max_value':
            return `${label} must be at most ${check.value}.`;
        case 'whole_number':
            return `${label} must be a whole number.`;
        case 'max_decimals':
            return n === 0 ? `${label} must be a whole number.` : `${label} can have at most ${n} decimal${n === 1 ? '' : 's'}.`;
        case 'date_min':
            return `${label} cannot be before ${check.value}.`;
        case 'date_max':
            return `${label} cannot be after ${check.value}.`;
        case 'not_past':
            return `${label} cannot be in the past.`;
        case 'not_future':
            return `${label} cannot be in the future.`;
        case 'within_days':
            return `${label} must be within ${n} day${n === 1 ? '' : 's'} of today.`;
        case 'email_domains':
            return `${label} must be an address at ${plainList(list)}.`;
        case 'email_blocked_domains':
            return `${label} can't be a ${plainList(list)} address.`;
        case 'phone_countries':
            return `${label} must be a ${plainList(list)} number.`;
        case 'min_selections':
            return `Pick at least ${n} for ${label}.`;
        case 'max_selections':
            return `Pick at most ${n} for ${label}.`;
    }
}

/** Whether one text passes a text check (`undefined`: the check doesn't apply to text). */
function textPasses(check: FieldCheck, value: string, today: string): boolean | undefined {
    const n = countOf(check);
    const list = listOf(check);
    const length = [...value].length;
    switch (check.type) {
        case 'exact_length':
            return n === undefined || length === n;
        case 'min_length':
            return n === undefined || length >= n;
        case 'max_length':
            return n === undefined || length <= n;
        case 'starts_with':
            return list.length === 0 || list.some((p) => lower(value).startsWith(lower(p)));
        case 'ends_with':
            return list.length === 0 || list.some((p) => lower(value).endsWith(lower(p)));
        case 'contains':
            return !check.value || lower(value).includes(lower(check.value));
        case 'not_contains':
            return !list.some((p) => lower(value).includes(lower(p)));
        case 'allowed_chars': {
            const test = ALLOWED_CHARS_TEST[check.value as AllowedChars];
            return !test || test.test(value);
        }
        case 'not_one_of':
            return !list.some((p) => lower(p) === lower(value));
        case 'case':
            return value === convertCase(value, check.value);
        case 'pattern': {
            const pattern = compileCheckPattern(check.value);
            return !pattern || pattern.test(value);
        }
        case 'min_value':
        case 'max_value':
        case 'whole_number':
        case 'max_decimals': {
            if (!NUMBER_TEXT.test(value)) return true; // the type's own format check reports it
            const number = Number(value);
            if (check.type === 'whole_number') return Number.isInteger(number);
            if (check.type === 'max_decimals') return n === undefined || (value.split('.')[1]?.length ?? 0) <= n;
            const limit = Number(check.value);
            if (!Number.isFinite(limit)) return true;
            return check.type === 'min_value' ? number >= limit : number <= limit;
        }
        case 'date_min':
        case 'date_max':
        case 'not_past':
        case 'not_future':
        case 'within_days': {
            if (!DATE_TEXT.test(value)) return true;
            const day = value.slice(0, 10);
            if (check.type === 'not_past') return day >= today;
            if (check.type === 'not_future') return day <= today;
            if (check.type === 'within_days') return n === undefined || Math.abs(daysBetween(day, today)) <= n;
            const bound = (check.value ?? '').slice(0, 10);
            if (!DATE_TEXT.test(bound)) return true;
            return check.type === 'date_min' ? day >= bound : day <= bound;
        }
        case 'email_domains':
        case 'email_blocked_domains': {
            const domain = lower(value.split('@').pop() ?? '');
            const listed = list.some((d) => {
                const want = lower(d.replace(/^@/, ''));
                return domain === want || domain.endsWith(`.${want}`);
            });
            return list.length === 0 || (check.type === 'email_domains' ? listed : !listed);
        }
        case 'phone_countries': {
            const compact = value.replace(/[\s-]/g, '');
            return list.length === 0 || list.some((code) => compact.startsWith(`+${code.replace(/[^\d]/g, '')}`));
        }
        default:
            return undefined;
    }
}

/**
 * The first failing check's message for a filled value, or undefined when it passes. Empty values pass (Required is a
 * separate switch); a value of the wrong shape is left to the field type's own format check.
 */
export function fieldCheckIssue(target: CheckTarget, checks: readonly FieldCheck[], value: unknown, context: CheckContext): string | undefined {
    const active = checks.filter((c) => c.enabled);
    if (active.length === 0) return undefined;
    const isList = Array.isArray(value);
    for (const check of active) {
        if (check.type === 'min_selections' || check.type === 'max_selections') {
            if (!isList) continue;
            const n = countOf(check);
            const count = (value as unknown[]).length;
            if (count === 0 || n === undefined) continue;
            if (check.type === 'min_selections' ? count < n : count > n) return check.message?.trim() || defaultCheckMessage(target, check, active);
            continue;
        }
        const texts = textsOf(value);
        const failing = texts.find((t) => textPasses(check, t, context.today) === false);
        if (failing !== undefined) {
            if (check.message?.trim()) return check.message.trim();
            // A regex can't be put into words: the admin must write its message (the Form Builder asks for one).
            return defaultCheckMessage(target, check, active, failing);
        }
    }
    return undefined;
}

/** `value` in the case style (`upper` / `lower` / `title`); other styles leave it as is. */
export function convertCase(value: string, style: string | undefined): string {
    switch (style) {
        case 'upper':
            return value.toLocaleUpperCase('en');
        case 'lower':
            return value.toLocaleLowerCase('en');
        case 'title':
            return value.toLocaleLowerCase('en').replace(/(^|[\s\-/(])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toLocaleUpperCase('en'));
        default:
            return value;
    }
}

/** The value with the field's case check applied (texts only; the value comes back unchanged when it has none). */
export function applyCaseChecks(checks: readonly FieldCheck[], value: unknown): unknown {
    const style = checks.find((c) => c.enabled && c.type === 'case')?.value;
    if (!style) return value;
    if (typeof value === 'string') return convertCase(value, style);
    if (Array.isArray(value)) return value.map((v) => (typeof v === 'string' ? convertCase(v, style) : v));
    return value;
}

/** What an input can do up front for these checks: stop typing at the maximum, show a digit keyboard. */
export function checkInputHints(checks: readonly FieldCheck[]): { maxLength?: number; digitsOnly: boolean } {
    const active = checks.filter((c) => c.enabled);
    const lengths = active
        .filter((c) => c.type === 'max_length' || c.type === 'exact_length')
        .map(countOf)
        .filter((n): n is number => n !== undefined && n > 0);
    return {
        ...(lengths.length > 0 ? { maxLength: Math.min(...lengths) } : {}),
        digitsOnly: active.some((c) => c.type === 'allowed_chars' && c.value === 'digits'),
    };
}

/** A short hint for the input, from its checks: "9 digits, starts with 7". Undefined when nothing fits in a hint. */
export function checksHint(checks: readonly FieldCheck[]): string | undefined {
    const active = checks.filter((c) => c.enabled);
    const parts: string[] = [];
    const digits = active.some((c) => c.type === 'allowed_chars' && c.value === 'digits');
    let unitShown = false;
    for (const check of active) {
        const n = countOf(check);
        const list = listOf(check);
        const unit = (count: number) => {
            unitShown = true;
            return unitOf(active, count);
        };
        if (check.type === 'exact_length' && n !== undefined) parts.push(`${n} ${unit(n)}`);
        else if (check.type === 'min_length' && n !== undefined) parts.push(`at least ${n} ${unit(n)}`);
        else if (check.type === 'max_length' && n !== undefined) parts.push(`up to ${n} ${unit(n)}`);
        else if (check.type === 'starts_with' && list.length) parts.push(`starts with ${plainList(list)}`);
        else if (check.type === 'ends_with' && list.length) parts.push(`ends with ${plainList(list)}`);
        else if (check.type === 'allowed_chars' && check.value !== 'digits' && check.value && check.value in ALLOWED_CHARS) {
            parts.push(ALLOWED_CHARS[check.value as AllowedChars].toLowerCase());
        }
    }
    if (digits && !unitShown) parts.unshift('digits only');
    if (parts.length === 0) return undefined;
    const hint = parts.join(', ');
    return hint.charAt(0).toUpperCase() + hint.slice(1);
}

// ── Checking what an admin saves ─────────────────────────────────────────────

export interface FieldCheckProblem {
    /** Index in the list, or -1 for the list itself. */
    index: number;
    message: string;
}

const isCount = (value: string | undefined, min = 0) => value !== undefined && /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= 100_000;

/** What is wrong with a check list an admin saves for a field of `fieldType` (empty when it is fine). */
export function fieldCheckProblems(fieldType: string, checks: readonly FieldCheck[]): FieldCheckProblem[] {
    const problems: FieldCheckProblem[] = [];
    const offered = new Set(checkTypesFor(fieldType));
    if (checks.length > MAX_FIELD_CHECKS) problems.push({ index: -1, message: `A field can have at most ${MAX_FIELD_CHECKS} checks.` });
    const ids = new Set<string>();
    checks.forEach((check, index) => {
        const add = (message: string) => problems.push({ index, message: `${FIELD_CHECK_SPECS[check.type]?.label ?? 'Check'}: ${message}` });
        if (!isCheckType(check.type) || !offered.has(check.type)) {
            problems.push({ index, message: 'This check is not offered for this kind of field.' });
            return;
        }
        if (!check.id || ids.has(check.id)) problems.push({ index, message: 'Each check needs its own id.' });
        ids.add(check.id);
        if ((check.message ?? '').length > 300) add('the message can be at most 300 characters.');
        const spec = FIELD_CHECK_SPECS[check.type];
        const value = check.value?.trim() ?? '';
        switch (spec.input) {
            case 'count':
                if (!isCount(value, check.type === 'max_decimals' ? 0 : 1)) add(check.type === 'max_decimals' ? 'enter 0 or more.' : 'enter a whole number of 1 or more.');
                break;
            case 'days':
                if (!isCount(value, 0)) add('enter a number of days.');
                break;
            case 'number':
                if (!NUMBER_TEXT.test(value)) add('enter a number.');
                break;
            case 'date':
                if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) add('pick a date.');
                break;
            case 'text':
                if (!value) add('enter the text.');
                else if (value.length > MAX_VALUE_LENGTH) add(`the text can be at most ${MAX_VALUE_LENGTH} characters.`);
                break;
            case 'list': {
                const list = listOf(check);
                if (list.length === 0) add('add at least one value.');
                if (list.length > MAX_LIST_VALUES) add(`at most ${MAX_LIST_VALUES} values.`);
                if (list.some((v) => v.length > MAX_VALUE_LENGTH)) add(`each value can be at most ${MAX_VALUE_LENGTH} characters.`);
                if (check.type === 'phone_countries' && list.some((v) => !/^\+?\d{1,4}$/.test(v))) add('enter country codes such as +91.');
                break;
            }
            case 'chars':
                if (!(value in ALLOWED_CHARS)) add('choose which characters are allowed.');
                break;
            case 'case':
                if (!(value in CASE_STYLES)) add('choose a case.');
                break;
            case 'pattern':
                if (!value) add('enter the pattern.');
                else if (value.length > MAX_PATTERN_LENGTH) add(`the pattern can be at most ${MAX_PATTERN_LENGTH} characters.`);
                else if (RISKY_PATTERN.test(value)) add('repeat groups inside repeats (such as (a+)+) are not allowed.');
                else if (!compileCheckPattern(value)) add('the pattern is not a valid regular expression.');
                if (!check.message?.trim()) add('write the message people see when the value does not match.');
                break;
            default:
                break;
        }
    });
    // Limits that can never all hold.
    const on = checks.filter((c) => c.enabled && offered.has(c.type));
    const first = (type: FieldCheckType) => on.find((c) => c.type === type);
    const num = (c: FieldCheck | undefined) => (c ? Number(c.value) : undefined);
    const conflict = (a: FieldCheckType, b: FieldCheckType, message: string) => {
        const lo = num(first(a));
        const hi = num(first(b));
        if (lo !== undefined && hi !== undefined && Number.isFinite(lo) && Number.isFinite(hi) && lo > hi) problems.push({ index: -1, message });
    };
    conflict('min_length', 'max_length', 'The minimum length is more than the maximum length.');
    conflict('min_value', 'max_value', 'The minimum is more than the maximum.');
    conflict('min_selections', 'max_selections', 'The minimum selections are more than the maximum.');
    conflict('exact_length', 'max_length', 'The exact length is more than the maximum length.');
    conflict('min_length', 'exact_length', 'The minimum length is more than the exact length.');
    const dMin = first('date_min')?.value;
    const dMax = first('date_max')?.value;
    if (dMin && dMax && dMin > dMax) problems.push({ index: -1, message: 'The earliest date is after the latest date.' });
    return problems;
}
