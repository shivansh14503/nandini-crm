import { companyNameKey } from '../duplicates/match/normalise.js';

/**
 * An organization's stored name keys (DAT-02): `nameKey` = `companyNameKey(organizationName)`, `tradeNameKey` =
 * `companyNameKey(tradeName)` (null without a trade name), the duplicate rules' own company-name key ("abc private
 * limited" for "ABC Pvt Ltd"), so the duplicate finder groups "Same company name" in SQL. Written by
 * `toOrganizationData` (every create, update and import) and by `npm run orgs:namekeys` for rows saved before; re-run
 * that whenever `canonicalizeOrgName` (utils/organizationName.ts) changes, since stored keys then go stale. Pure.
 *
 * A key can be longer than its name ("&" → " and ", "Tech" → "technologies"), so each is cut to `ORG_NAME_KEY_MAX`
 * characters, the columns' width. The finder only compares stored keys with each other, and the backfill recomputes them
 * with this same function, so the cut is the same everywhere (two names sharing their first 450 key characters group).
 */
/** The NVARCHAR width of `Organization.nameKey` / `tradeNameKey` (UTF-16 code units, as NVARCHAR counts length). */
export const ORG_NAME_KEY_MAX = 450;

const capKey = (key: string): string => (key.length > ORG_NAME_KEY_MAX ? key.slice(0, ORG_NAME_KEY_MAX).trimEnd() : key);

export function organizationNameKeys(organizationName: string | null | undefined, tradeName: string | null | undefined): { nameKey: string | null; tradeNameKey: string | null } {
    return {
        nameKey: organizationName?.trim() ? capKey(companyNameKey(organizationName)) : null,
        tradeNameKey: tradeName?.trim() ? capKey(companyNameKey(tradeName)) : null,
    };
}
