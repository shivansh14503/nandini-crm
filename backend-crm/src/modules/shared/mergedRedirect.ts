import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { canAccessRecord } from './accessControl.js';
import type { MergeModel } from './mergedRecords.js';

/**
 * The merged-record redirect (admin plan DAT-02, system-design §3.12): a lead, contact or organization merged into
 * another is soft-deleted with `mergedIntoId`. When `getById` misses a live row, it follows `mergedIntoId` (a merge of a
 * survivor that was merged in turn makes a chain) up to `MAX_MERGE_HOPS` to a live record. If the caller may view that
 * record the 404 says so: `code: 'RECORD_MERGED'` and `merged: { module, id, code, fromCode }`, so an old link, bookmark
 * or recent view opens the survivor. Otherwise the plain 404. The status stays 404, so the mass runner ("Already
 * deleted") and every other caller behave as before. Only `getById` follows a merge; search and imports don't (owner
 * decision Q-codes).
 */

export const MAX_MERGE_HOPS = 5;

type Db = TransactionClient | typeof prisma;

/** One row as the redirect reads it. */
export interface MergedRow {
    id: string;
    code: string;
    isDeleted: boolean;
    mergedIntoId: string | null;
    assignedTo: string | null;
    createdBy: string;
}

/** Reads one row of the model by id, whatever its state (null when there is none). */
export type MergedRowReader = (id: string) => Promise<MergedRow | null>;

const MODULE_OF: Record<MergeModel, 'leads' | 'contacts' | 'organizations'> = { lead: 'leads', contact: 'contacts', organization: 'organizations' };

/** The Prisma reader of `model`. */
export function mergedRowReader(db: Db, model: MergeModel): MergedRowReader {
    const base = { id: true, isDeleted: true, mergedIntoId: true, assignedTo: true, createdBy: true } as const;
    switch (model) {
        case 'lead':
            return async (id) => {
                const row = await db.lead.findUnique({ where: { id }, select: { ...base, leadCode: true } });
                return row && { ...row, code: row.leadCode };
            };
        case 'contact':
            return async (id) => {
                const row = await db.contact.findUnique({ where: { id }, select: { ...base, contactCode: true } });
                return row && { ...row, code: row.contactCode };
            };
        case 'organization':
            return async (id) => {
                const row = await db.organization.findUnique({ where: { id }, select: { ...base, accountCode: true } });
                return row && { ...row, code: row.accountCode };
            };
    }
}

/**
 * The requested row and the live record its merge chain ends at (`target`), or null when the row isn't a merged one, the
 * chain is longer than `MAX_MERGE_HOPS`, loops, or ends at a deleted record.
 */
export async function resolveMergedTarget(read: MergedRowReader, id: string): Promise<{ from: MergedRow; target: MergedRow } | null> {
    const from = await read(id);
    if (!from || !from.isDeleted || !from.mergedIntoId) return null;
    const seen = new Set([from.id]);
    let next: string | null = from.mergedIntoId;
    for (let hop = 0; next && hop < MAX_MERGE_HOPS; hop++) {
        if (seen.has(next)) return null;
        seen.add(next);
        const row = await read(next);
        if (!row) return null;
        if (!row.isDeleted) return { from, target: row };
        next = row.mergedIntoId;
    }
    return null;
}

/** 404 RECORD_MERGED with the pointer to the survivor. */
export function recordMergedError(model: MergeModel, from: Pick<MergedRow, 'code'>, target: Pick<MergedRow, 'id' | 'code'>): HttpError {
    return new HttpError(`${from.code} was merged into ${target.code}.`, StatusCodes.NOT_FOUND, {
        code: 'RECORD_MERGED',
        merged: { module: MODULE_OF[model], id: target.id, code: target.code, fromCode: from.code },
    });
}

/**
 * For a `getById` whose live lookup missed: throws 404 RECORD_MERGED when `id` was merged into a live record the user
 * may view, else returns `notFound` for the caller to throw.
 */
export async function mergedOrNotFound(read: MergedRowReader, model: MergeModel, id: string, user: AuthUser, notFound: HttpError): Promise<HttpError> {
    const found = await resolveMergedTarget(read, id);
    if (found && canAccessRecord(user, found.target, MODULE_OF[model], 'view')) return recordMergedError(model, found.from, found.target);
    return notFound;
}
