/**
 * Registration types that carry a GSTIN: 'Registered' and 'Special Economic Zone (SEZ)'. Leads and organizations
 * of these types must have a valid GSTIN; every other type stores none. Mirrors `isGstRegistrationType` in
 * frontend-crm/src/config/constants.ts.
 */

/** Trimmed, lower-cased registration types that carry a GSTIN. */
const GST_TYPES_EXACT = ['registered', 'sez', 'special economic zone'] as const;
/** …and any type containing this (lower-cased), e.g. "Special Economic Zone (SEZ)". */
const GST_TYPE_CONTAINS = '(sez)';

export function isGstRegistrationType(registrationType?: string | null): boolean {
    const value = (registrationType ?? '').trim().toLowerCase();
    return (GST_TYPES_EXACT as readonly string[]).includes(value) || value.includes(GST_TYPE_CONTAINS);
}

/**
 * `isGstRegistrationType` as a SQL predicate on `column` (a trusted identifier, e.g. `o.[registrationType]`), built
 * from the same lists so the two can't drift. The duplicate finder's GSTIN scan (DAT-02) uses it to group only the
 * GSTINs an organization's duplicate check would compare (`subjectValues`).
 */
export function gstinRegistrationSql(column: string): string {
    const value = `LOWER(LTRIM(RTRIM(ISNULL(${column}, N''))))`;
    const exact = GST_TYPES_EXACT.map((t) => `N'${t}'`).join(', ');
    return `(${value} IN (${exact}) OR ${value} LIKE N'%${GST_TYPE_CONTAINS}%')`;
}
