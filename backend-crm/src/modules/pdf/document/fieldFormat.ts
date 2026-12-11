/**
 * How a printed field is shown (CRM-418): a date pattern, decimals and currency display for numbers and amounts, letter
 * case, a prefix and suffix, and a fallback for a record without a value. A field without a format prints the text the
 * record context holds. Dates and numbers are re-formatted from the context's `raw` values (`RawFieldValue`).
 */

export const DATE_PATTERNS = ['DD-MMM-YYYY', 'DD MMM YYYY', 'D MMMM YYYY', 'DD/MM/YYYY', 'DD-MM-YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'MMMM YYYY'] as const;
export type DatePattern = (typeof DATE_PATTERNS)[number];

export const CURRENCY_DISPLAYS = ['symbol', 'code', 'none'] as const;
export const TEXT_CASES = ['upper', 'lower', 'title'] as const;

export interface FieldFormat {
    date?: DatePattern;
    /** Decimal places of a number or amount (0 to 4). */
    decimals?: number;
    /** An amount with its symbol (₹), its code (INR) or as a bare number. */
    currency?: (typeof CURRENCY_DISPLAYS)[number];
    case?: (typeof TEXT_CASES)[number];
    prefix?: string;
    suffix?: string;
    /** Printed when the record has no value (the prefix and suffix are left out). */
    fallback?: string;
}

/** A field's value before formatting, kept in the record context under `raw[<path>]`. */
export type RawFieldValue = { kind: 'date'; value: string } | { kind: 'amount' | 'number' | 'percent'; value: number };

export interface FieldFormatEnv {
    /** Grouping of thousands: `en-IN` (12,34,567) or `en-US`. */
    locale: string;
    /** The record's currency code. */
    currency: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A `YYYY-MM-DD` day in a pattern; '' when the day isn't one. */
export function formatDay(day: string, pattern: DatePattern): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if (!match) return '';
    const [, year, month, date] = match;
    const name = MONTHS[Number(month) - 1];
    if (!name) return '';
    switch (pattern) {
        case 'DD-MMM-YYYY':
            return `${date}-${name.slice(0, 3)}-${year}`;
        case 'DD MMM YYYY':
            return `${date} ${name.slice(0, 3)} ${year}`;
        case 'D MMMM YYYY':
            return `${Number(date)} ${name} ${year}`;
        case 'DD/MM/YYYY':
            return `${date}/${month}/${year}`;
        case 'DD-MM-YYYY':
            return `${date}-${month}-${year}`;
        case 'MM/DD/YYYY':
            return `${month}/${date}/${year}`;
        case 'YYYY-MM-DD':
            return day;
        case 'MMMM YYYY':
            return `${name} ${year}`;
    }
}

function formatRawNumber(raw: Extract<RawFieldValue, { value: number }>, format: FieldFormat, env: FieldFormatEnv): string {
    const digits = format.decimals ?? 2;
    const plain = new Intl.NumberFormat(env.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(raw.value);
    if (raw.kind === 'percent') return `${plain}%`;
    if (raw.kind === 'number') return plain;
    const display = format.currency ?? 'symbol';
    if (display === 'none') return plain;
    if (display === 'code') return `${env.currency} ${plain}`;
    return new Intl.NumberFormat(env.locale, { style: 'currency', currency: env.currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(raw.value);
}

const titleCase = (text: string): string => text.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_all, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);

/**
 * The text a field prints. `text` is the record context's own (already formatted) text, `raw` its value before
 * formatting when it is a date or a number.
 */
export function formatFieldValue(text: string, raw: RawFieldValue | undefined, format: FieldFormat | undefined, env: FieldFormatEnv): string {
    if (!format) return text;
    let value = text;
    if (text !== '' && raw) {
        if (raw.kind === 'date' && format.date) value = formatDay(raw.value, format.date) || text;
        else if (raw.kind !== 'date' && (format.decimals !== undefined || format.currency !== undefined)) value = formatRawNumber(raw, format, env);
    }
    if (value === '') return format.fallback ?? '';
    if (format.case === 'upper') value = value.toUpperCase();
    else if (format.case === 'lower') value = value.toLowerCase();
    else if (format.case === 'title') value = titleCase(value);
    return `${format.prefix ?? ''}${value}${format.suffix ?? ''}`;
}

/** Whether a format changes anything (an empty one is not stored). */
export const isBlankFormat = (format: FieldFormat | undefined): boolean => !format || Object.values(format).every((value) => value === undefined || value === '');
