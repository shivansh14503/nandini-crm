import { canonicalizeOrgName, normalizeOrgText } from '../../../utils/organizationName.js';
import { isValidE164, normalizePhone } from '../../../validators/common.js';
import type { ValueType } from '../core/catalog.js';
import type { DuplicateRule, MatchMethod } from '../core/rules.js';

/**
 * Duplicate rules (DAT-01): how a value becomes the key it is matched and locked on. Server only and pure. Search keeps
 * its own `phoneVariants` (shared/searchTerms.ts); the rules use `phoneMatchVariants`, which has no last-10-digits rule
 * outside +91, so +1 and +91 numbers that share their last ten digits no longer collide.
 */

/** How one hit matched: the stored value as typed, another stored form, the same legal name written differently, or a similar name. */
export type MatchKind = 'exact' | 'variant' | 'canonical' | 'fuzzy';

/** One value of a field: what the user sees (`value`, e.g. the E.164 number) and what it is matched / locked on (`key`). */
export interface NormalisedValue {
    value: string;
    key: string;
}

/** The strings of a raw field value: a string, a list of strings or a list of `{ email }` (emails). */
export function rawStrings(raw: unknown): string[] {
    if (typeof raw === 'string') return [raw];
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    for (const item of raw) {
        if (typeof item === 'string') out.push(item);
        else if (item && typeof item === 'object' && typeof (item as { email?: unknown }).email === 'string') out.push((item as { email: string }).email);
    }
    return out;
}

/** The company-name key: canonical legal name ("abc private limited" for "ABC Pvt Ltd"), else the lower-cased text. */
export const companyNameKey = (name: string): string => canonicalizeOrgName(name.trim()) || name.trim().toLowerCase();

/** One string of a field for `method`, or null when it gives no key (blank, an invalid phone number). */
function normaliseOne(method: MatchMethod, raw: string): NormalisedValue | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    switch (method) {
        case 'phone': {
            const e164 = normalizePhone(trimmed);
            return typeof e164 === 'string' && isValidE164(e164) ? { value: e164, key: e164 } : null;
        }
        case 'email': {
            const email = trimmed.toLowerCase();
            return { value: email, key: email };
        }
        case 'gstNumber':
        case 'pan': {
            const id = trimmed.replace(/\s+/g, '').toUpperCase();
            return id ? { value: id, key: id } : null;
        }
        case 'companyName':
            return { value: trimmed, key: companyNameKey(trimmed) };
        case 'exact':
            // The SQL collation compares case-insensitively; the key is lower-cased so edits of case alone compare equal.
            return { value: trimmed, key: trimmed.toLowerCase() };
        case 'fuzzyName': {
            const text = normalizeOrgText(trimmed);
            return text ? { value: trimmed, key: text } : null;
        }
        case 'value':
            // Text value (`normaliseFieldValues` handles the other kinds of `value` fields).
            return { value: trimmed, key: trimmed.toLowerCase() };
    }
}

// ── "Same value" fields (CRM-462) ────────────────────────────────────────────

/** A stored or typed scalar as text: strings, numbers, booleans, dates and Decimals (`toString`). */
function scalarText(raw: unknown): string | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'string') return raw;
    if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : null;
    if (typeof raw === 'boolean') return raw ? 'true' : 'false';
    if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString();
    if (typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as { toFixed?: unknown }).toFixed === 'function') return String(raw);
    return null;
}

/** A list value: an array, or a JSON array as text (how list columns are stored). */
function listOf(raw: unknown): unknown[] | null {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.trim().startsWith('[')) {
        try {
            const parsed: unknown = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : null;
        } catch {
            return null;
        }
    }
    return null;
}

/** The canonical text of a number (as SQL `FORMAT(…, 'G29')` writes it: no trailing zeros, no grouping). */
export function numberKey(text: string): string | null {
    const cleaned = text.trim().replace(/,/g, '');
    if (!cleaned || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    const fixed = n.toFixed(10).replace(/\.?0+$/, '');
    return fixed === '-0' ? '0' : fixed;
}

const TRUTHY = new Set(['true', 'yes', '1', 'on']);

/** One scalar of a `value` field, or null when it has no value to compare (blank, unticked, not a number…). */
function normaliseScalar(valueType: ValueType, raw: unknown): NormalisedValue | null {
    if (valueType === 'record') {
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            const { id, label } = raw as { id?: unknown; label?: unknown };
            if (typeof id !== 'string' || !id.trim()) return null;
            return { value: typeof label === 'string' && label.trim() ? label.trim() : id.trim(), key: id.trim().toLowerCase() };
        }
        const id = scalarText(raw)?.trim();
        return id ? { value: id, key: id.toLowerCase() } : null;
    }
    const text = scalarText(raw)?.trim();
    if (!text) return null;
    switch (valueType) {
        case 'number': {
            const key = numberKey(text);
            return key === null ? null : { value: key, key };
        }
        case 'date': {
            const day = /^\d{4}-\d{2}-\d{2}/.exec(text)?.[0];
            return day ? { value: day, key: day } : null;
        }
        case 'yesNo':
            return TRUTHY.has(text.toLowerCase()) ? { value: 'Yes', key: 'yes' } : null;
        case 'phone': {
            const e164 = normalizePhone(text);
            return typeof e164 === 'string' && isValidE164(e164) ? { value: e164, key: e164 } : null;
        }
        default:
            return { value: text, key: text.toLowerCase() };
    }
}

/** Separates the picked options of a multi-select key (`optionsKey`). */
export const OPTIONS_SEPARATOR = '|';

/** The key of a set of picked options: each trimmed and lower-cased, de-duplicated, sorted, joined. */
export function optionsKey(options: readonly string[]): string {
    return [...new Set(options.map((o) => o.trim().toLowerCase()).filter(Boolean))].sort().join(OPTIONS_SEPARATOR);
}

/**
 * The values of a `value` rule's field (CRM-462), de-duplicated by key. A multi-select is one value (its set of
 * picked options); a Yes / No box counts only when ticked; other lists give one value per item. Blank → [].
 */
export function normaliseFieldValues(valueType: ValueType, raw: unknown): NormalisedValue[] {
    const list = listOf(raw);
    if (valueType === 'options') {
        const options = (list ?? [raw]).map(scalarText).filter((o): o is string => typeof o === 'string' && o.trim() !== '');
        if (options.length === 0) return [];
        const shown = [...new Set(options.map((o) => o.trim()))];
        return [{ value: shown.join(', '), key: optionsKey(options) }];
    }
    const seen = new Set<string>();
    const out: NormalisedValue[] = [];
    for (const item of list ?? [raw]) {
        const one = normaliseScalar(valueType, item);
        if (!one || seen.has(one.key)) continue;
        seen.add(one.key);
        out.push(one);
    }
    return out;
}

/** The values of a rule's field: by its method, or for a `value` rule by its field's kind (`fieldSpec`). */
export function ruleValues(rule: Pick<DuplicateRule, 'method' | 'fieldSpec'>, raw: unknown): NormalisedValue[] {
    return rule.method === 'value' ? normaliseFieldValues(rule.fieldSpec?.valueType ?? 'text', raw) : normaliseValues(rule.method, raw);
}

/** The values of one raw field value for `method`, de-duplicated by key, in input order. Blank → []. */
export function normaliseValues(method: MatchMethod, raw: unknown): NormalisedValue[] {
    const seen = new Set<string>();
    const out: NormalisedValue[] = [];
    for (const text of rawStrings(raw)) {
        const one = normaliseOne(method, text);
        if (!one || seen.has(one.key)) continue;
        seen.add(one.key);
        out.push(one);
    }
    return out;
}

/** The canonical keys of one value (one per address for an email list). Blank → []. */
export function normaliseFor(method: MatchMethod, raw: unknown): string[] {
    return normaliseValues(method, raw).map((v) => v.key);
}

/**
 * The stored forms an E.164 number may have: itself, its digits and `+digits`; for +91 also the 10-digit national
 * number and the 0 + 10 digits form. No last-10-digits rule for other countries.
 */
export function phoneMatchVariants(e164: string): string[] {
    const digits = e164.replace(/\D/g, '');
    if (!digits) return [];
    const variants = new Set([e164, digits, `+${digits}`]);
    if (digits.length === 12 && digits.startsWith('91')) {
        const national = digits.slice(2);
        variants.add(national);
        variants.add(`0${national}`);
    }
    return [...variants];
}

/** Lock spaces: one per kind of key, shared by every module (a contact and a lead with one mobile queue together). */
export type DupLockSpace = 'phone' | 'email' | 'gstNumber' | 'pan' | 'org' | 'exact' | 'name' | 'value';

/** `dup:<space>:<key>`, the application lock a duplicate check takes for a value (acquireLocks adds `crm:`). */
export const dupLockKey = (space: DupLockSpace, key: string): string => `dup:${space}:${key}`;

const ORG_NAME_FIELDS = new Set(['organizationName', 'tradeName']);
const PERSON_NAME_FIELDS = new Set(['name']);

/** The lock keys of a "Same value" rule's values: one space per field, so keys of two fields never collide. */
export const valueLockKeys = (field: string, values: readonly NormalisedValue[]): string[] => values.map((v) => dupLockKey('value', `${field}:${v.key}`));

/**
 * The lock keys of a rule's value. None for `fuzzyName` (a similar name can't be locked exactly). Organization names
 * always lock on the company-name key (`exact` rules on `organizationName` / `tradeName` too), so the legal-name floor,
 * the company-name rule and the import's bulk save queue behind one another.
 */
export function lockKeysFor(rule: Pick<DuplicateRule, 'method' | 'field' | 'fieldSpec'>, raw: unknown): string[] {
    switch (rule.method) {
        case 'value':
            return valueLockKeys(rule.field, ruleValues(rule, raw));
        case 'fuzzyName':
            return [];
        case 'phone':
        case 'email':
        case 'gstNumber':
        case 'pan':
            return normaliseFor(rule.method, raw).map((key) => dupLockKey(rule.method as DupLockSpace, key));
        case 'companyName':
            return rawStrings(raw).map((s) => s.trim()).filter(Boolean).map((name) => dupLockKey('org', companyNameKey(name)));
        case 'exact': {
            const texts = rawStrings(raw).map((s) => s.trim()).filter(Boolean);
            if (ORG_NAME_FIELDS.has(rule.field)) return texts.map((name) => dupLockKey('org', companyNameKey(name)));
            const space: DupLockSpace = PERSON_NAME_FIELDS.has(rule.field) ? 'name' : 'exact';
            return texts.map((text) => dupLockKey(space, text.toLowerCase()));
        }
    }
}

/**
 * How a stored value matched the user's normalised value (`NormalisedValue.value`). A stored phone equal to the E.164
 * value is `exact`, another stored form `variant`; a company name written the same way (any case) `exact`, else
 * `canonical`.
 */
export function matchKindOf(method: MatchMethod, stored: string, input: string): MatchKind {
    switch (method) {
        case 'phone':
            return stored.trim() === input ? 'exact' : 'variant';
        case 'companyName':
            return stored.trim().toLowerCase() === input.trim().toLowerCase() ? 'exact' : 'canonical';
        case 'fuzzyName':
            return 'fuzzy';
        default:
            return 'exact';
    }
}

/** A record's keys for one rule (the DAT-02 group scan's seam). `record` maps field keys to raw values. Pure. */
export function matchKeysFor(rule: Pick<DuplicateRule, 'method' | 'field' | 'fieldSpec'>, record: Record<string, unknown>): string[] {
    return ruleValues(rule, record[rule.field]).map((v) => v.key);
}
