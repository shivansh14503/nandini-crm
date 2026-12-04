import { canonicalizeOrgName, normalizeOrgText } from '../../../utils/organizationName.js';
import { isValidE164, normalizePhone } from '../../../validators/common.js';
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
        case 'gstin':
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
    }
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
export type DupLockSpace = 'phone' | 'email' | 'gstin' | 'pan' | 'org' | 'exact' | 'name';

/** `dup:<space>:<key>`, the application lock a duplicate check takes for a value (acquireLocks adds `crm:`). */
export const dupLockKey = (space: DupLockSpace, key: string): string => `dup:${space}:${key}`;

const ORG_NAME_FIELDS = new Set(['organizationName', 'tradeName']);
const PERSON_NAME_FIELDS = new Set(['name']);

/**
 * The lock keys of a rule's value. None for `fuzzyName` (a similar name can't be locked exactly). Organization names
 * always lock on the company-name key (`exact` rules on `organizationName` / `tradeName` too), so the legal-name floor,
 * the company-name rule and the import's bulk save (`organizationNameLockKey`) queue behind one another.
 */
export function lockKeysFor(rule: Pick<DuplicateRule, 'method' | 'field'>, raw: unknown): string[] {
    switch (rule.method) {
        case 'fuzzyName':
            return [];
        case 'phone':
        case 'email':
        case 'gstin':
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
export function matchKeysFor(rule: Pick<DuplicateRule, 'method' | 'field'>, record: Record<string, unknown>): string[] {
    return normaliseFor(rule.method, record[rule.field]);
}
