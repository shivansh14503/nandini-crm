import { DEFAULT_COUNTRY_CODE, getCountryNameByCode, resolveCountryIso2 } from '@/data/countryMaster';

/**
 * Stored country value → ISO2 code. Empty becomes India; legacy names ('India', 'United States') become codes;
 * values the master doesn't know (e.g. legacy 'Other') are kept as-is rather than silently changed.
 */
export function normalizeCountryValue(country?: string | null): string {
    const raw = (country ?? '').trim();
    if (!raw) return DEFAULT_COUNTRY_CODE;
    return resolveCountryIso2(raw) || raw;
}

/**
 * One-line postal-style address for read-only views: street, city, state, postal code, country name.
 * Empty parts are skipped.
 */
export function formatAddressLine(parts: {
    street?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    country?: string | null;
}): string {
    return [
        parts.street,
        parts.city,
        parts.state,
        parts.postalCode,
        parts.country ? getCountryNameByCode(parts.country) : '',
    ]
        .map((p) => (p ?? '').toString().trim())
        .filter(Boolean)
        .join(', ');
}
