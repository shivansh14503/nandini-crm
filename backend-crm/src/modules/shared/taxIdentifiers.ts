import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { taxIdHoldersViaRules, type TaxIdHolderVerdict } from '../duplicates/duplicate.adapters.js';

/**
 * GSTIN / PAN holders. One GSTIN or PAN identifies one business, so within each kind of record it is checked: two
 * organizations, two partner companies or two open leads sharing one get a duplicate warning (the duplicate rules
 * `<module>.gstin` / `.pan`, which enforce it on save). Across kinds it may repeat (a lead for an existing customer
 * carries that organization's GSTIN; quotations copy their customer's).
 */
export type TaxIdOwner = 'organization' | 'partnerCompany' | 'lead';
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
 * The forms' live check (GET /api/lookups/tax-id-holders, deprecated): which of these GSTIN / PAN values another record
 * of `owner` already holds, with the rule's action and whether `user` may open that record. Answered by the duplicate
 * rules `<owner>.gstin` / `.pan` (modules/duplicates, DAT-01), which also run the authoritative check on save. No locks.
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
