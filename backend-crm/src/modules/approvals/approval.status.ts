import { prisma, type TransactionClient } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { runInTransaction } from '../shared/transactions.js';
import { APPROVAL_ENTITY_TYPES, APPROVAL_STATUS_FIELD, isApprovalModule, MODULE_HOLDS, type ApprovalModule, type ApprovalStatusValue, type HoldAction } from './approval.constants.js';
import { gateOfStatus, parseHolds, type GateState } from './approval.core.js';

/**
 * A record's Approval Status (CRM-652): one `ApprovalStatus` row per record an approval process applies to, written by
 * the approvals engine whenever where the record stands changes (a request made, decided, recalled or cancelled; a
 * save that makes a process apply or stop applying). A change is written to the record's own history as a status
 * change of `approvalStatus`, so its record event lets workflow rules react to "Approval Status changed to Approved".
 * Lists filter and reports group by it through `approvalStatusSql`; list rows and workflow records carry it.
 */

type Db = TransactionClient | typeof prisma;

export interface StatusChange {
    module: ApprovalModule;
    entityId: string;
    /** Null: no approval applies (the row goes). */
    status: ApprovalStatusValue | null;
    processId?: string | null;
    requestId?: string | null;
    /** Who brought the change (the approver, the requester; `approval` for the engine). */
    by: string;
}

/** Writes the status when it changed, with a history entry on the record. Returns whether it changed. */
export async function setApprovalStatus(tx: TransactionClient, change: StatusChange): Promise<boolean> {
    const key = { module_entityId: { module: change.module, entityId: change.entityId } };
    const current = await tx.approvalStatus.findUnique({ where: key });
    const from = (current?.status ?? null) as ApprovalStatusValue | null;
    if (from === change.status) {
        // Same words, another request or process: keep the row pointing at the newest one.
        if (current && (current.processId !== (change.processId ?? null) || current.requestId !== (change.requestId ?? null))) {
            await tx.approvalStatus.update({ where: key, data: { processId: change.processId ?? null, requestId: change.requestId ?? null } });
        }
        return false;
    }
    if (change.status === null) {
        await tx.approvalStatus.delete({ where: key });
    } else {
        const data = { status: change.status, processId: change.processId ?? null, requestId: change.requestId ?? null, updatedAt: new Date() };
        await tx.approvalStatus.upsert({ where: key, create: { module: change.module, entityId: change.entityId, ...data }, update: data });
    }
    await auditService.record(tx, {
        entityType: APPROVAL_ENTITY_TYPES[change.module],
        entityId: change.entityId,
        action: 'STATUS_CHANGE',
        changedBy: change.by,
        changes: { [APPROVAL_STATUS_FIELD]: { from, to: change.status } },
    });
    return true;
}

/** `setApprovalStatus` in its own transaction; a read first, so a status that didn't change costs no transaction. */
export async function syncApprovalStatus(change: StatusChange): Promise<void> {
    const current = await prisma.approvalStatus.findUnique({ where: { module_entityId: { module: change.module, entityId: change.entityId } } });
    if (!current && change.status === null) return;
    if (current && current.status === change.status && current.processId === (change.processId ?? null) && current.requestId === (change.requestId ?? null)) return;
    await runInTransaction((tx) => setApprovalStatus(tx, change));
}

/** Approvals were switched off: no record needs or has an approval any more. */
export async function clearApprovalStatuses(): Promise<void> {
    await prisma.approvalStatus.deleteMany({});
}

/** The status rows of some records of a module, by id. */
export async function approvalStatusRows(db: Db, module: ApprovalModule, ids: readonly string[]): Promise<Map<string, { status: string; processId: string | null }>> {
    const out = new Map<string, { status: string; processId: string | null }>();
    for (let i = 0; i < ids.length; i += 1000) {
        const rows = await db.approvalStatus.findMany({ where: { module, entityId: { in: ids.slice(i, i + 1000) } }, select: { entityId: true, status: true, processId: true } });
        for (const row of rows) out.set(row.entityId, { status: row.status, processId: row.processId });
    }
    return out;
}

/** Puts each row's Approval Status on it (`approvalStatus`, '' when none), for list rows, reports and workflow records. */
export async function withApprovalStatus<T>(module: string, rows: T[]): Promise<T[]> {
    if (!isApprovalModule(module) || rows.length === 0) return rows;
    const ids = rows.map((r) => (r as { id?: unknown }).id).filter((id): id is string => typeof id === 'string');
    const statuses = await approvalStatusRows(prisma, module, ids);
    for (const row of rows) {
        const id = (row as { id?: unknown }).id;
        (row as Record<string, unknown>)[APPROVAL_STATUS_FIELD] = (typeof id === 'string' && statuses.get(id)?.status) || '';
    }
    return rows;
}

/** The record's Approval Status in SQL ('' would be NULL: no row), for a module's list filters, groups and sorts. */
export const approvalStatusSql = (module: ApprovalModule, idColumn: Prisma.Sql): Prisma.Sql =>
    Prisma.sql`(SELECT [aps].[status] FROM [dbo].[ApprovalStatus] [aps] WHERE [aps].[module] = ${module} AND [aps].[entityId] = ${idColumn})`;

/**
 * Of some records, the ones held from `hold` by their Approval Status: not approved, and the process behind the status
 * holds that action. Reads only the status rows, so it runs inside another module's transaction (the Quote Stage moves
 * of an opportunity save, CRM-654).
 */
export async function heldByStatus(db: Db, module: ApprovalModule, ids: readonly string[], hold: HoldAction): Promise<{ id: string; state: Exclude<GateState, 'open'> }[]> {
    if (ids.length === 0 || !MODULE_HOLDS[module].includes(hold)) return [];
    const rows = await approvalStatusRows(db, module, ids);
    const notApproved = [...rows].filter(([, row]) => gateOfStatus(row.status) !== 'open');
    if (notApproved.length === 0) return [];
    const processIds = [...new Set(notApproved.map(([, row]) => row.processId).filter((id): id is string => Boolean(id)))];
    const processes = await db.approvalProcess.findMany({ where: { id: { in: processIds } }, select: { id: true, holdsJson: true } });
    const holds = new Map(processes.map((p) => [p.id, parseHolds(module, p.holdsJson)]));
    return notApproved
        .filter(([, row]) => (row.processId && holds.has(row.processId) ? (holds.get(row.processId) as HoldAction[]) : MODULE_HOLDS[module]).includes(hold))
        .map(([id, row]) => ({ id, state: gateOfStatus(row.status) as Exclude<GateState, 'open'> }));
}
