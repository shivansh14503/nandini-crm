import { isValidPhoneNumber, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from 'libphonenumber-js';
import { DEFAULT_PHONE_COUNTRY_ISO2, PHONE_COUNTRIES, getPhoneCountry, type PhoneCountry } from '@/data/countryPhoneCodes';

/** ITU-T E.164: `+`, non-zero first digit, 7-15 digits total. */
export const E164_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * National number lengths the CRM allows above libphonenumber's own metadata. India (+91): mobile and landline
 * numbers (STD code + subscriber number) are always 10 digits; the longer 1800 / 1860 service numbers are not
 * accepted. Keep in sync with `NATIONAL_MAX_DIGITS` in backend-crm/src/validators/common.ts.
 */
export const NATIONAL_MAX_DIGITS: Readonly<Record<string, number>> = { IN: 10 };

const INDIA_DIAL_CODE = '+91';

/** True when the CRM's own length rule allows this E.164 value (India: exactly 10 national digits). */
const withinCrmLength = (value: string): boolean =>
    !value.startsWith(INDIA_DIAL_CODE) || value.length - INDIA_DIAL_CODE.length === NATIONAL_MAX_DIGITS.IN;

export const isValidE164 = (value: string): boolean =>
    E164_REGEX.test(value) && withinCrmLength(value) && isValidPhoneNumber(value);

export interface SplitPhone {
    country: PhoneCountry;
    /** Digits only, without the country code. */
    national: string;
}

const fallbackCountry = (): PhoneCountry => getPhoneCountry(DEFAULT_PHONE_COUNTRY_ISO2) ?? PHONE_COUNTRIES[0];

/** Dial codes longest-first so '+1242' (Bahamas) wins over '+1'. */
const countriesByDialLength = [...PHONE_COUNTRIES].sort((a, b) => b.dialCode.length - a.dialCode.length);

/**
 * Splits a stored value into country + national digits. Legacy values without a '+' (10-digit Indian numbers,
 * "91..." or "0...") are treated as India. Empty or unparseable input yields `defaultIso2`.
 */
export function splitPhone(value: unknown, defaultIso2: string = DEFAULT_PHONE_COUNTRY_ISO2): SplitPhone {
    const base = getPhoneCountry(defaultIso2) ?? fallbackCountry();
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return { country: base, national: '' };

    if (raw.startsWith('+')) {
        const parsed = parsePhoneNumberFromString(raw);
        const iso2 = parsed?.country;
        const country =
            (iso2 && getPhoneCountry(iso2)) ||
            (parsed && countriesByDialLength.find((c) => c.dialCode === `+${parsed.countryCallingCode}`)) ||
            undefined;
        if (parsed && country) return { country, national: parsed.nationalNumber };
        // Incomplete while typing: match the longest known dial code prefix.
        const digits = raw.replace(/\D/g, '');
        const match = countriesByDialLength.find((c) => digits.startsWith(c.dialCode.slice(1)));
        if (match) return { country: match, national: digits.slice(match.dialCode.length - 1) };
        return { country: base, national: digits };
    }

    // Legacy national-only data -> India.
    const india = fallbackCountry();
    let digits = raw.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    return { country: india, national: digits };
}

/**
 * Reads a pasted phone number that carries its country code (e.g. '+91 98112 34567' copied from a list or
 * drawer, '0091…', '91 98112 34567', '098112 34567') or is a complete Indian number ('98112 34567').
 * Returns its country + national digits, or null when the text isn't a recognisable full number (then the
 * paste is left to the input's normal digit filtering).
 */
export function parsePastedPhone(text: string, current: PhoneCountry): SplitPhone | null {
    const trimmed = (text ?? '').trim();
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return null;
    if (trimmed.startsWith('+')) return splitPhone(`+${digits}`, current.iso2);
    if (digits.startsWith('00')) return splitPhone(`+${digits.slice(2)}`, current.iso2);
    if (current.iso2 === 'IN') {
        const india = current;
        if (digits.length === 12 && digits.startsWith('91')) return { country: india, national: digits.slice(2) };
        if (digits.length === 11 && digits.startsWith('0')) return { country: india, national: digits.slice(1) };
        if (digits.length === 10) return { country: india, national: digits };
    }
    return null;
}

/** Combines country + national digits into E.164; '' when there are no digits. */
export function joinPhone(country: PhoneCountry, national: string): string {
    const digits = national.replace(/\D/g, '');
    return digits ? `${country.dialCode}${digits}` : '';
}

const maxDigitsCache = new Map<string, number>();

/**
 * Longest national number the phone input accepts for a country: the CRM's own limit (India: 10), else the
 * longest length libphonenumber allows for that country, never more than E.164's 15 digits minus the dial code.
 * The input stops taking digits at this length, on typing, paste and country switch.
 */
export function maxNationalDigits(country: PhoneCountry): number {
    const cached = maxDigitsCache.get(country.iso2);
    if (cached !== undefined) return cached;
    const e164Max = 15 - (country.dialCode.length - 1);
    let max = NATIONAL_MAX_DIGITS[country.iso2];
    if (max === undefined) {
        max = e164Max;
        try {
            // Walk down from the E.164 limit to the first length the country's metadata doesn't call too long.
            while (max > 1 && validatePhoneNumberLength('9'.repeat(max), country.iso2 as CountryCode) === 'TOO_LONG') max--;
        } catch {
            max = e164Max; // country without metadata: keep the E.164 limit
        }
    }
    max = Math.min(max, e164Max);
    maxDigitsCache.set(country.iso2, max);
    return max;
}

/** Display form: country code, then the national digits with no spaces, e.g. '+91 9811234567'. */
export function formatPhoneDisplay(value: unknown): string {
    if (typeof value !== 'string' || !value.trim()) return '';
    const { country, national } = splitPhone(value);
    if (!national) return '';
    return `${country.dialCode} ${national}`;
}
/**
 * Phone text for copy buttons: always with its country code ('+91 9811234567'), including legacy numbers
 * stored without one, so it pastes back into a phone field (or WhatsApp) complete.
 */
export const phoneForCopy = (value: string): string => formatPhoneDisplay(value) || value;

/**
 * Normalizes any phone input to E.164 for validation/submit: separators dropped, '+'/'00' kept as the
 * international prefix, legacy national numbers (10 digits, 91+10, 0+10) treated as India (+91).
 * Blank stays ''; unrecognised input is returned digits-only so validation rejects it.
 */
export function normalizeToE164(value: string): string {
    const trimmed = (value ?? '').trim();
    if (!trimmed) return '';
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return '';
    if (trimmed.startsWith('+')) return `+${digits}`;
    if (digits.startsWith('00')) return `+${digits.slice(2)}`;
    if (digits.length === 10) return `+91${digits}`;
    if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
    return digits;
}
/**
 * Validation message for an E.164 candidate, or null when valid. Names the country so users can tell
 * "wrong length for this country" from "not a number at all".
 */
export function phoneIssue(e164: string): string | null {
    if (!e164) return 'Phone number is required.';
    if (isValidE164(e164)) return null;
    if (!E164_REGEX.test(e164)) return 'Enter a valid phone number (digits only, with country code).';
    const { country } = splitPhone(e164);
    return `Enter a valid ${country.name} (${country.dialCode}) phone number.`;
}
