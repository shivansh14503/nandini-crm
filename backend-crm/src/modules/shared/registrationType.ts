/**
 * Registration types that carry a GST Number: 'Registered', 'Composition Scheme' (CRM-573) and 'Special Economic Zone
 * (SEZ)'. Only these count in a GST Number duplicate check. Whether a form shows and requires the GST Number for them is
 * a starting Field Rule (CRM-410).
 */

/** Trimmed, lower-cased registration types that carry a GST Number. */
const GST_TYPES_EXACT = ['registered', 'composition scheme', 'sez', 'special economic zone'] as const;
/** …and any type containing this (lower-cased), e.g. "Special Economic Zone (SEZ)". */
const GST_TYPE_CONTAINS = '(sez)';

export function isGstRegistrationType(registrationType?: string | null): boolean {
    const value = (registrationType ?? '').trim().toLowerCase();
    return (GST_TYPES_EXACT as readonly string[]).includes(value) || value.includes(GST_TYPE_CONTAINS);
}

/**
 * `isGstRegistrationType` as a SQL predicate on `column` (a trusted identifier, e.g. `o.[registrationType]`), built
 * from the same lists so the two can't drift. The duplicate finder's GST Number scan (DAT-02) uses it to group only the
 * GST Numbers an organization's duplicate check would compare (`subjectValues`).
 */
export function gstRegistrationSql(column: string): string {
    const value = `LOWER(LTRIM(RTRIM(ISNULL(${column}, N''))))`;
    const exact = GST_TYPES_EXACT.map((t) => `N'${t}'`).join(', ');
    return `(${value} IN (${exact}) OR ${value} LIKE N'%${GST_TYPE_CONTAINS}%')`;
}
