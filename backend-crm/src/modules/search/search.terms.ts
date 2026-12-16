import type { EntityCodePrefix } from '../../utils/codeGenerator.js';
import { detectEntityCode, gstSearchPrefix, panSearch, phoneSearch, phoneWhere, type PhoneSearch } from '../shared/searchTerms.js';

/**
 * What a global search text is (a record number, phone number, GST Number start, PAN or free text), and the small
 * helpers the searched fields of every module share (search.catalog.ts).
 */

/** The field that matched, when it is not already visible in the title / subtitle (e.g. `PAN Number · AAACR1234A`). */
export interface GlobalSearchMatch {
    label: string;
    value: string;
}

const NUMERIC = /^\+?[\d\s().-]+$/;
/** Identifier columns (GST Number, PAN, CIN) are only searched with a long enough single token, to keep noise down. */
export const MIN_IDENTIFIER_TOKEN = 5;

export interface Terms {
    q: string;
    lower: string;
    /** A legacy entity code (`OPP-0042`): only that entity's number column is searched. */
    code: { prefix: EntityCodePrefix; code: string } | null;
    /** A phone number (complete or 7+ digits). */
    phone: PhoneSearch | null;
    /** The start of a GST Number (`27AAACR…`). */
    gst: string | null;
    /** A complete PAN (`AAACR1234A`). */
    pan: string | null;
    /** The bare digits (`minDigits`+) when the text is a number or part of one: phone, bank account, HSN, running number. */
    digits: string | null;
    /** Single alphanumeric token, uppercased, for identifier columns. */
    token: string | null;
    /** Free text: names, emails, record numbers and the rest. */
    text: boolean;
    /** The search index's three-letter pieces of the text, when the index can narrow this search (see `indexCandidates`). */
    grams: string[] | null;
}

export function analyze(q: string, minDigits: number): Terms {
    const code = detectEntityCode(q);
    const phone = code ? null : phoneSearch(q);
    const gst = code || phone ? null : gstSearchPrefix(q);
    const pan = code || phone || gst ? null : panSearch(q);
    const numeric = NUMERIC.test(q) ? q.replace(/\D/g, '') : '';
    const token = /^[a-z0-9]+$/i.test(q) && q.length >= MIN_IDENTIFIER_TOKEN ? q.toUpperCase() : null;
    const text = !code && !phone && !gst && !pan;
    const digits = !code && numeric.length >= minDigits ? numeric : null;
    return {
        q,
        lower: q.toLowerCase(),
        code,
        phone,
        gst,
        pan,
        digits,
        token,
        text,
        grams: text && !digits ? searchGrams(q) : null,
    };
}

/**
 * Text the search index serves: printable ASCII without LIKE's wildcard characters (`%`, `_`, `[`), at least 3
 * characters. For such text a LIKE match is plain case-insensitive containment in every collation the CRM runs on, so
 * a record can match only if it has each three-letter piece of it.
 */
const INDEXED_TEXT = /^[A-Za-z0-9 !"#$&'()*+,./:;<=>?@\\^`{|}~-]{3,}$/;

/** The distinct lowercased three-letter pieces of `q` (as dbo.searchGrams cuts stored text), or null when the index can't serve it. */
export function searchGrams(q: string): string[] | null {
    if (!INDEXED_TEXT.test(q)) return null;
    const lower = q.toLowerCase();
    const grams = new Set<string>();
    for (let i = 0; i + 3 <= lower.length; i++) grams.add(lower.slice(i, i + 3));
    return [...grams];
}

/** Clauses on phone columns: exact / partial for phone-shaped text, `contains` for shorter numbers. */
export function phoneClauses<F extends string>(t: Terms, fields: readonly F[]): Partial<Record<F, unknown>>[] {
    if (t.phone) return phoneWhere(t.phone, fields);
    if (t.digits) return fields.map((field) => ({ [field]: { contains: t.digits } }) as Partial<Record<F, { contains: string }>>);
    return [];
}

/** True when `value` contains the search text (for numbers: its digits, with or without the country code). */
export function hits(t: Terms, value: string | null | undefined): boolean {
    if (!value) return false;
    if (t.code) return value.toUpperCase().startsWith(t.code.code);
    if (value.toLowerCase().includes(t.lower)) return true;
    if (t.digits) {
        const digits = value.replace(/\D/g, '');
        if (!digits) return false;
        return digits.includes(t.digits) || (t.digits.length > 10 && digits.endsWith(t.digits.slice(-10)));
    }
    return false;
}

/** A field value a result may show as its match: label, value, and how to show the value (masked, with a note). */
export type Candidate = [label: string, value: string | null | undefined, display?: (value: string) => string];

/** The first candidate field that matched, unless the match is already visible in the result's title or subtitle. */
export function findMatch(t: Terms, visible: (string | null | undefined)[], candidates: Candidate[]): GlobalSearchMatch | undefined {
    if (visible.some((v) => hits(t, v))) return undefined;
    for (const [label, value, display] of candidates) {
        if (value && hits(t, value)) return { label, value: display ? display(value) : value };
    }
    return undefined;
}

/** Bank account numbers are shown by their last 4 digits only. */
export const maskAccount = (value: string) => (value.length > 4 ? `•••• ${value.slice(-4)}` : value);

export const joinParts = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' • ');

/**
 * The text a custom field (Admin › Global Search) is matched with: the search text as typed, or for a phone number its
 * digits (the last 10 when there are more, so `+91 98112 34567` finds `9811234567` and `+919811234567`).
 */
export function customFieldText(t: Terms): string {
    if (!t.phone) return t.q;
    const digits = t.q.replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
}
