/**
 * GSTIN / PAN owners and fields. The as-you-type check now runs on the duplicate rules (DAT-01,
 * `useTaxIdDuplicateCheck` over POST /api/duplicates/check); GET /api/lookups/tax-id-holders is deprecated and no
 * longer called by the app.
 */

/** Which kind of record a GSTIN / PAN belongs to (mirrors the backend's `TaxIdOwner`). */
export type TaxIdOwner = 'organization' | 'partnerCompany' | 'lead';
export type TaxIdField = 'gstNumber' | 'panNumber';
