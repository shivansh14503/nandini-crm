import { z } from 'zod';
import { isValidPhoneNumber } from 'libphonenumber-js';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits.js';
import { formatPersonName } from '../utils/personName.js';
import { normalizeFormattedText } from '../modules/pdf/document/formattedText.js';

/**
 * Zod primitives ported from frontend-crm/src/validations/common.ts so the API enforces exactly what the forms
 * do (same rules, limits and messages). Optional text resolves to `undefined` when blank.
 */

// ── Regexes ──────────────────────────────────────────────────────────────────

/** ITU-T E.164: +, non-zero country code digit, 7-15 digits total. */
export const E164_REGEX = /^\+[1-9]\d{6,14}$/;
export const PHONE_REGEX = E164_REGEX;
export const PIN_CODE_REGEX = /^\d{6}$/;
export const INTL_POSTAL_CODE_REGEX = /^[A-Za-z0-9\s-]{2,12}$/;
const POSTAL_CODE_CHARS_REGEX = /^[A-Za-z0-9\s-]*$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** GST state codes (the first two digits): 01 to 38 (states and union territories, older ones included), 97 Other Territory, 99 Centre Jurisdiction. */
const GST_STATE_CODE_REGEX = /^(0[1-9]|[12][0-9]|3[0-8]|97|99)/;
const GST_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const GST_FORMAT_MESSAGE = 'Must be a valid 15-character GST Number (e.g. 27AAPFU0939F1ZV).';
export const GST_STATE_CODE_MESSAGE = 'Must start with a valid GST state code (01 to 38, 97 or 99).';
export const GST_CHECK_DIGIT_MESSAGE = "The last character doesn't match the rest of the GST Number. Please check it for typing mistakes.";

/** The check digit (15th character) of a GST Number's first 14 characters: the GST Network's mod-36 checksum. */
export function gstCheckDigit(first14: string): string {
    let sum = 0;
    for (let i = 0; i < 14; i++) {
        const product = GST_CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
        sum += Math.floor(product / 36) + (product % 36);
    }
    return GST_CHARS[(36 - (sum % 36)) % 36];
}

/**
 * What is wrong with a GST Number (trimmed and uppercased), or null when it is valid (CRM-573): its 15-character
 * format, its state code, then its check digit, which catches most typing mistakes.
 */
export function gstNumberProblem(value: string): string | null {
    if (!GST_REGEX.test(value)) return GST_FORMAT_MESSAGE;
    if (!GST_STATE_CODE_REGEX.test(value)) return GST_STATE_CODE_MESSAGE;
    if (gstCheckDigit(value) !== value[14]) return GST_CHECK_DIGIT_MESSAGE;
    return null;
}

// ── Text ─────────────────────────────────────────────────────────────────────

const maxMessage = (field: string, max: number) => ({ message: `${field} cannot exceed ${max} characters.` });

export const requiredText = (field: string, max: number) =>
    z
        .string({ error: `${field} is required.` })
        .trim()
        .min(1, { message: `${field} is required.` })
        .max(max, maxMessage(field, max));

/** Trimmed text; '' / null / missing become undefined. */
export const optionalText = (field: string, max: number) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z.string().trim().max(max, maxMessage(field, max)).optional(),
    );

/** Required text stored uppercase (organization names). */
export const requiredUpperText = (field: string, max: number) => requiredText(field, max).transform((value) => value.toUpperCase());

/** Required person name, stored name-cased with titles like CA kept uppercase (see formatPersonName). */
export const requiredPersonName = (field: string, max: number) => requiredText(field, max).transform(formatPersonName);

/**
 * Long text (descriptions, remarks, notes, terms, reasons): no character limit. Stored in NVARCHAR(MAX) columns; the
 * request body size limit is the only cap. Trimmed; '' / null / missing become undefined.
 */
export const optionalLongText = () =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z.string().trim().optional(),
    );

/**
 * Optional formatted long text (CRM-383: quotation Payment Terms / Terms & Condition descriptions): no character limit,
 * the editor's HTML subset sanitized (anything else stripped), plain text as sent; empty → undefined.
 */
export const optionalFormattedText = () =>
    z.preprocess((value) => {
        if (value === null || value === undefined) return undefined;
        if (typeof value !== 'string') return value;
        const clean = normalizeFormattedText(value.trim());
        return clean === '' ? undefined : clean;
    }, z.string().optional());

/** Required long text (e.g. a ticket's Problem Reported): no character limit. */
export const requiredLongText = (field: string) =>
    z.string({ error: `${field} is required.` }).trim().min(1, { message: `${field} is required.` });

/** "Add Description": optional (the form configuration decides), but at least 3 characters when given; no upper limit. */
export const optionalDescription = (field: string) =>
    optionalLongText().refine((value) => value === undefined || value.length >= 3, {
        message: `${field} must be at least 3 characters.`,
    });

/** Optional text stored uppercase (codes such as CIN, TAN, MSME). */
export const optionalUpperText = (field: string, max: number) =>
    optionalText(field, max).transform((value) => value?.toUpperCase());

/** One of `values`, or blank (→ undefined). */
export const optionalEnum = <const T extends readonly [string, ...string[]]>(field: string, values: T) =>
    z.preprocess(
        (value) => (value === null || value === '' ? undefined : value),
        z.enum(values, { error: `${field} must be one of: ${values.join(', ')}.` }).optional(),
    );

/** One of `values` with a default when blank / missing. */
export const enumWithDefault = <const T extends readonly [string, ...string[]]>(field: string, values: T, fallback: T[number]) =>
    z.preprocess(
        (value) => (value === null || value === '' ? undefined : value),
        z.enum(values, { error: `${field} must be one of: ${values.join(', ')}.` }).default(fallback),
    );

// ── Contact channels ─────────────────────────────────────────────────────────

/**
 * Normalizes a phone input to E.164 (`+919811234567`). Separators are dropped; a leading `+` (or `00`) is kept
 * as the international prefix. Legacy national-only values are treated as India (+91): 10 digits, 91 + 10
 * digits, or a 0 trunk prefix + 10 digits. Anything else is passed through for validation to reject.
 */
export function normalizePhone(value: unknown): unknown {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    if (!/^\+?[\d\s().-]+$/.test(trimmed)) return trimmed;
    const digits = trimmed.replace(/\D/g, '');
    if (trimmed.startsWith('+')) return `+${digits}`;
    if (digits.startsWith('00')) return `+${digits.slice(2)}`;
    if (digits.length === 10) return `+91${digits}`;
    if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
    return digits;
}

const PHONE_MESSAGE = (field: string) => `${field} must be a valid phone number with country code (e.g. +919811234567).`;

/**
 * National number lengths the CRM enforces on top of libphonenumber. India (+91): mobile and landline numbers
 * are always 10 digits (the longer 1800 / 1860 service numbers are not accepted). Keep in sync with
 * `NATIONAL_MAX_DIGITS` in frontend-crm/src/utils/phone.ts, where the phone input stops at this length.
 */
export const NATIONAL_MAX_DIGITS: Readonly<Record<string, number>> = { IN: 10 };

const INDIA_DIAL_CODE = '+91';

/** True when `value` is an E.164 string that libphonenumber considers valid (India: exactly 10 national digits). */
export const isValidE164 = (value: string): boolean =>
    E164_REGEX.test(value) &&
    (!value.startsWith(INDIA_DIAL_CODE) || value.length - INDIA_DIAL_CODE.length === NATIONAL_MAX_DIGITS.IN) &&
    isValidPhoneNumber(value);

export const phone = (field: string) =>
    z.preprocess(
        normalizePhone,
        z.string({ error: `${field} is required.` }).refine(isValidE164, { message: PHONE_MESSAGE(field) }),
    );

/**
 * A phone that must be given (the user Mobile, CRM-482): blank, null and missing all read "<field> is required.".
 * Add `.optional()` for a PATCH body, so a key left out stays unchanged while a blank value is still refused.
 */
export const requiredPhone = (field: string) =>
    z.preprocess((value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value), phone(field));

export const optionalPhone = (field: string) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : normalizePhone(value)),
        z.string().refine(isValidE164, { message: PHONE_MESSAGE(field) }).optional(),
    );
export const optionalEmail = z.preprocess(
    (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
    z
        .string()
        .trim()
        .toLowerCase()
        .max(L.email, maxMessage('Email', L.email))
        .pipe(z.email({ message: 'Invalid email format.' }))
        .optional(),
);

// ── Indian tax identifiers (uppercased) ──────────────────────────────────────

const optionalIdentifier = (pattern: RegExp, message: string) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z
            .string()
            .trim()
            .transform((value) => value.toUpperCase())
            .refine((value) => pattern.test(value), { message })
            .optional(),
    );

export const optionalPan = optionalIdentifier(PAN_REGEX, 'Must be a valid 10-character Indian PAN (e.g. ABCDE1234F).');
/** Optional GST Number: blank (→ undefined) or a valid one (`gstNumberProblem`), uppercased. */
export const optionalGst = z.preprocess(
    (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
    z
        .string()
        .trim()
        .transform((value) => value.toUpperCase())
        .superRefine((value, ctx) => {
            const problem = gstNumberProblem(value);
            if (problem) ctx.addIssue({ code: 'custom', message: problem });
        })
        .optional(),
);
export const optionalIfsc = optionalIdentifier(IFSC_REGEX, 'Must be a valid 11-character IFSC code (e.g. SBIN0001234).');

// ── Tally Serial No ──────────────────────────────────────────────────────────

/**
 * Optional Tally Serial No: blank (→ undefined) or trimmed text up to the column width. Its format (by default 9
 * digits starting with 7) is the field's checks in the Form Builder (CRM-449), run by checkModulePayload.
 */
export const optionalTallySerialNo = (field: string) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z.string().trim().max(L.tallySerialNo, { message: `${field} cannot exceed ${L.tallySerialNo} characters.` }).optional(),
    );

// ── Postal codes (country-aware) ─────────────────────────────────────────────

const POSTAL_CODE_REQUIRED_MESSAGE = 'Postal / PIN Code is required.';
const INDIAN_PIN_MESSAGE = 'Must be a valid 6-digit Indian PIN code (e.g. 110001).';
const INTL_POSTAL_MESSAGE = 'Must be a valid postal / ZIP code (2–12 alphanumeric characters).';

/** Countries stored as ISO2 ('IN'), ISO3 or legacy names; blank means India (the CRM default). */
export function isIndia(country: string | undefined | null): boolean {
    const value = country?.trim().toLowerCase() ?? '';
    return value === '' || value === 'in' || value === 'ind' || value === 'india';
}

/** Generic shape only; the country-specific format is checked by `refinePostalCodeForCountry`. */
export const optionalPostalCode = z.preprocess(
    (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
    z
        .string()
        .trim()
        .max(L.postalCode, { message: INTL_POSTAL_MESSAGE })
        .regex(POSTAL_CODE_CHARS_REGEX, { message: INTL_POSTAL_MESSAGE })
        .optional(),
);

export function refinePostalCodeForCountry(
    ctx: z.RefinementCtx,
    field: string,
    postalCode: string | undefined,
    country: string | undefined,
    isRequired = false,
): void {
    const value = postalCode?.trim() ?? '';
    if (!value) {
        if (isRequired) ctx.addIssue({ code: 'custom', message: POSTAL_CODE_REQUIRED_MESSAGE, path: [field] });
        return;
    }
    const india = isIndia(country);
    const valid = india ? PIN_CODE_REGEX.test(value) : INTL_POSTAL_CODE_REGEX.test(value);
    if (!valid) ctx.addIssue({ code: 'custom', message: india ? INDIAN_PIN_MESSAGE : INTL_POSTAL_MESSAGE, path: [field] });
}

// ── Numbers sent as strings (product prices) ─────────────────────────────────

const AMOUNT_PATTERN = /^\d{1,16}(\.\d{1,2})?$/;

/** Non-negative amount with up to 2 decimals, accepted as string or number; blank → undefined. */
export const optionalAmountString = (field: string) =>
    z.preprocess(
        (value) => (value === null || value === undefined || String(value).trim() === '' ? undefined : String(value).trim()),
        z.string().regex(AMOUNT_PATTERN, { message: `${field} must be a non-negative amount with up to 2 decimals.` }).optional(),
    );

/** Largest whole number an INT column holds. */
const MAX_WHOLE_NUMBER = 2_147_483_647;

/** Non-negative whole number (an INT column), accepted as string or number; blank → undefined. */
export const optionalWholeNumber = (field: string) =>
    z.preprocess(
        (value) => (value === null || value === undefined || String(value).trim() === '' ? undefined : String(value).trim()),
        z
            .string()
            .regex(/^\d{1,10}$/, { message: `${field} must be a whole number, not negative.` })
            .transform(Number)
            .refine((n) => n <= MAX_WHOLE_NUMBER, { message: `${field} is too large.` })
            .optional(),
    );

/** Percentage 0–100 with up to 2 decimals, accepted as string or number; blank → undefined. */
export const optionalPercentString = (field: string) =>
    optionalAmountString(field).refine((value) => value === undefined || Number(value) <= 100, {
        message: `${field} cannot exceed 100.`,
    });

// ── Dates ────────────────────────────────────────────────────────────────────

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` that exists on the calendar (rejects 2026-02-31). */
export const isCalendarDate = (value: string): boolean => {
    if (!DATE_ONLY_PATTERN.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Accepts `YYYY-MM-DD` or a full ISO timestamp (date part kept); blank → undefined. */
const normalizeDateInput = (value: unknown): unknown => {
    if (value === null) return undefined;
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    return /^\d{4}-\d{2}-\d{2}T/.test(trimmed) ? trimmed.slice(0, 10) : trimmed;
};

export const requiredDate = (field: string) =>
    z.preprocess(
        normalizeDateInput,
        z
            .string({ error: `${field} is required.` })
            .refine(isCalendarDate, { message: `${field} must be a valid date (YYYY-MM-DD).` }),
    );

export const optionalDate = (field: string) =>
    z.preprocess(
        normalizeDateInput,
        z.string().refine(isCalendarDate, { message: `${field} must be a valid date (YYYY-MM-DD).` }).optional(),
    );

const WALL_CLOCK_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

/** Drops seconds / milliseconds (and a trailing Z) so `2026-11-25T11:00:00.000Z` reads as `2026-11-25T11:00`. */
const trimWallClock = (value: string) => value.trim().replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(\.\d+)?)?Z?$/, '$1');

const isWallClock = (value: string): boolean => {
    const match = WALL_CLOCK_PATTERN.exec(value);
    return Boolean(match && isCalendarDate(match[1]) && Number(match[2]) < 24 && Number(match[3]) < 60);
};

/**
 * Local date-time from a `datetime-local` input (`YYYY-MM-DDTHH:mm`); seconds / milliseconds are dropped.
 * The value is a wall-clock time with no timezone.
 */
export const requiredWallClock = (field: string) =>
    z.preprocess(
        (value) => (typeof value === 'string' ? trimWallClock(value) : value),
        z.string({ error: `${field} is required.` }).refine(isWallClock, { message: `${field} must be a valid date and time.` }),
    );

/** `requiredWallClock` for an optional date-time: blank / null / missing → undefined. */
export const optionalWallClock = (field: string) =>
    z.preprocess(
        (value) => {
            if (value === null) return undefined;
            if (typeof value !== 'string') return value;
            return value.trim() === '' ? undefined : trimWallClock(value);
        },
        z.string().refine(isWallClock, { message: `${field} must be a valid date and time.` }).optional(),
    );

const INSTANT_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-](\d{2}):(\d{2}))$/i;
const NAIVE_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** True when `value` is an ISO-8601 date-time with `Z` or an explicit offset, naming a real moment. */
const isInstant = (value: string): boolean => {
    const match = INSTANT_PATTERN.exec(value);
    if (!match) return false;
    const [, day, hours, minutes, seconds, , offsetHours, offsetMinutes] = match;
    if (!isCalendarDate(day) || Number(hours) > 23 || Number(minutes) > 59 || Number(seconds ?? 0) > 59) return false;
    if (offsetHours !== undefined && (Number(offsetHours) > 14 || Number(offsetMinutes) > 59)) return false;
    return !Number.isNaN(Date.parse(value));
};

const instantSchema = (field: string) =>
    z
        .string()
        .trim()
        .superRefine((value, ctx) => {
            if (NAIVE_DATE_TIME_PATTERN.test(value)) {
                ctx.addIssue({ code: 'custom', message: `${field} must include a timezone (e.g. 2026-11-25T10:30:00+05:30).` });
            } else if (!isInstant(value)) {
                ctx.addIssue({ code: 'custom', message: `${field} must be a valid date and time.` });
            }
        })
        .transform((value) => {
            const instant = new Date(value);
            return Number.isNaN(instant.getTime()) ? value : instant.toISOString();
        });

/**
 * A moment in time (`Activity.startAt`): ISO-8601 with `Z` or an explicit offset (`2026-11-25T10:30:00+05:30`),
 * normalized to UTC (`2026-11-25T05:00:00.000Z`). A wall clock without a zone is refused: unlike the wall-clock
 * fields above, the API can't tell which zone it was meant in. Blank / null / missing → undefined.
 */
export const optionalInstant = (field: string) =>
    z.preprocess((value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value), instantSchema(field).optional());

/** `optionalInstant` that must be present. */
export const requiredInstant = (field: string) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z.string({ error: `${field} is required.` }).pipe(instantSchema(field)),
    );

/** Optional array of trimmed option strings (e.g. product categories), each bounded. */
export const stringList = (field: string, maxItems: number, maxLength: number) =>
    z
        .array(z.string().trim().min(1).max(maxLength, { message: `${field} entries cannot exceed ${maxLength} characters.` }), {
            error: `${field} must be a list.`,
        })
        .max(maxItems, { message: `${field} can have at most ${maxItems} entries.` });

// ── Request plumbing ─────────────────────────────────────────────────────────

export const idParamSchema = z.object({ id: z.string().trim().min(1).max(50) });

export const MAX_BULK_IDS = 500;

export const bulkIdsSchema = z.object({
    ids: z
        .array(z.string().trim().min(1).max(50), { error: 'ids must be an array of record ids.' })
        .min(1, { message: 'Select at least one record.' })
        .max(MAX_BULK_IDS, { message: `At most ${MAX_BULK_IDS} records can be changed at once.` })
        .transform((ids) => [...new Set(ids)]),
});

/** Body of `PUT /:id`: any object. The service merges it onto the stored record and validates the result. */
export const patchBodySchema = z.record(z.string(), z.unknown(), { error: 'Request body must be a JSON object.' });

/** `?flag=true|false|1|0` → boolean. */
export const booleanQuery = z
    .enum(['true', 'false', '1', '0'], { error: 'Must be true or false.' })
    .transform((value) => value === 'true' || value === '1')
    .optional();

/** `?status=a,b` or repeated `?status=a&status=b` → string[]. */
export const csvQuery = z
    .union([z.string(), z.array(z.string())])
    .transform((value) =>
        (Array.isArray(value) ? value : value.split(','))
            .map((item) => item.trim())
            .filter(Boolean)
            .slice(0, 50),
    )
    .optional();

/** `?createdWithinDays=7` → records created in the last N days. */
export const createdWithinDaysQuery = z.coerce.number().int().min(1).max(3650).optional();

// ── Admin-customizable dropdowns & custom fields ─────────────────────────────

/**
 * Value of an admin-customizable dropdown (options live in `DropdownOption`, so the API can't hard-code an enum):
 * any trimmed text up to `max`, with `fallback` when blank / missing.
 */
export const textWithDefault = (field: string, max: number, fallback: string) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z.string().trim().max(max, maxMessage(field, max)).default(fallback),
    );

const MAX_CUSTOM_FIELDS = 200;
const MAX_CUSTOM_FIELDS_JSON = 100_000;

/** `customFields: { [fieldKey]: value }` from admin-defined form fields; null / missing → `{}`. */
export const customFieldsSchema = z.preprocess(
    (value) => (value === null || value === undefined ? {} : value),
    z
        .record(z.string().trim().min(1).max(80), z.unknown(), { error: 'customFields must be an object.' })
        .refine((fields) => Object.keys(fields).length <= MAX_CUSTOM_FIELDS, { message: `At most ${MAX_CUSTOM_FIELDS} custom fields are allowed.` })
        .refine((fields) => JSON.stringify(fields).length <= MAX_CUSTOM_FIELDS_JSON, { message: 'Custom field values are too large.' }),
);
