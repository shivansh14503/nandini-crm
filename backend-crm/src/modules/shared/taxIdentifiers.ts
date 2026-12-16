import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { taxIdHoldersViaRules, type TaxIdHolderVerdict } from '../duplicates/duplicate.adapters.js';

/**
 * GST Number / PAN holders. One GST Number or PAN identifies one business, so it is checked by the duplicate rules
 * `<module>.gstNumber` / `.pan` on save: two organizations, or a lead and an open lead or an organization (CRM-357),
 * sharing one get a duplicate warning (Save anyway allowed). Quotations copy their customer's and aren't checked.
 */
export type TaxIdOwner = 'organization' | 'lead';
export type TaxIdField = 'gstNumber' | 'panNumber';

export interface TaxIds {
    gstNumber?: string | null;
    panNumber?: string | null;
}

export interface TaxIdHolder {
    field: TaxIdField;
    value: string;
    /** e.g. `organization "Acme Pvt Ltd"`. */
    holder: string;
    message: string;
}

/**
 * The forms' live check (GET /api/lookups/tax-id-holders, deprecated): which of these GST Number / PAN values another record
 * of `owner` already holds, with the rule's action and whether `user` may open that record. Answered by the duplicate
 * rules `<owner>.gstNumber` / `.pan` (modules/duplicates, DAT-01), which also run the authoritative check on save. No locks.
 */
export function findTaxIdHolders(
    db: TransactionClient | typeof prisma,
    owner: TaxIdOwner,
    ids: TaxIds,
    excludeId: string | undefined,
    user: AuthUser,
): Promise<TaxIdHolderVerdict[]> {
    return taxIdHoldersViaRules(db, owner, ids, excludeId, user);
}
