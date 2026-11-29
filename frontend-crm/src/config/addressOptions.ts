import { COUNTRY_OPTIONS, DEFAULT_COUNTRY_CODE, getSubdivisionsByCountry, toPlainName } from '../data/addressMaster';

// ── Address lists (derived from the ISO 3166 address master) ──────────────────
// Kept out of ./constants so importing APP_CONFIG and friends never loads the address master (249 countries,
// 5,046 states); only screens that use these lists pay for it.
// Kept for backward compatibility while forms move to the country-aware helpers in src/data/addressMaster.ts.
// Values stay plain ASCII so they keep matching existing saved records.

/**
 * Indian states and union territories, alphabetical, without diacritics.
 * @deprecated Use getStateOptionLabelsForCountry(country) from '@/data/addressMaster'.
 */
export const INDIAN_STATES: string[] = getSubdivisionsByCountry(DEFAULT_COUNTRY_CODE).map((s) =>
    toPlainName(s.subdivisionName)
);

/**
 * Country display names (India first), plus the legacy 'Other' option that older records may hold.
 * @deprecated Use COUNTRY_OPTIONS from '@/data/addressMaster' and store iso2Code.
 */
export const COUNTRIES: string[] = [...COUNTRY_OPTIONS.map((c) => c.countryName), 'Other'];
