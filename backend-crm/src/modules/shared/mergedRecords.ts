import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { assertDeletedRow } from './transactions.js';

/**
 * Merged records (admin plan DAT-02): a lead, contact or organization merged into another is soft-deleted and points at
 * the survivor (`mergedIntoId`). It must never come back through a plain restore (Admin › Audit Log Restore, the
 * future DAT-06 recycle bin): its related records now sit on the survivor, so only the merge's own undo may bring it
 * back. Referrals, partner companies and products can't be merged and have no such column.
 */

type Db = TransactionClient | typeof prisma;

export type MergeModel = 'lead' | 'contact' | 'organization';

/** The columns a restore reads of the row it brings back. */
export const RESTORE_SELECT = { isDeleted: true, mergedIntoId: true } as const;

/** 409 RECORD_MERGED_USE_UNDO: "This record was merged into LD-0007. Undo the merge instead." */
export function mergedRecordError(survivorCode: string | null): HttpError {
    const into = survivorCode ? `into ${survivorCode}` : 'into another record';
    return new HttpError(`This record was merged ${into}. Undo the merge instead.`, StatusCodes.CONFLICT, { code: 'RECORD_MERGED_USE_UNDO' });
}

/** The code of a record (any state), or null. */
async function codeOf(db: Db, model: MergeModel, id: string): Promise<string | null> {
    switch (model) {
        case 'lead':
            return (await db.lead.findUnique({ where: { id }, select: { leadCode: true } }))?.leadCode ?? null;
        case 'contact':
            return (await db.contact.findUnique({ where: { id }, select: { contactCode: true } }))?.contactCode ?? null;
        case 'organization':
            return (await db.organization.findUnique({ where: { id }, select: { accountCode: true } }))?.accountCode ?? null;
    }
}

/**
 * The row of a record about to be restored: 404 when there is none, 409 when it isn't deleted (`assertDeletedRow`),
 * and 409 RECORD_MERGED_USE_UNDO when it was merged into another record.
 */
export async function assertRestorableRow<T extends { isDeleted: boolean; mergedIntoId: string | null }>(db: Db, model: MergeModel, row: T | null, what: string): Promise<T> {
    const deleted = assertDeletedRow(row, what);
    if (deleted.mergedIntoId) throw mergedRecordError(await codeOf(db, model, deleted.mergedIntoId));
    return deleted;
}
