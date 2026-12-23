import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { ApprovalRequest } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { HttpError } from '../../utils/httpError.js';
import { cacheService } from '../../services/cache.service.js';
import { returnUnapprovedDeal } from '../opportunities/opportunity.approvalStage.js';
import { runInTransaction } from '../shared/transactions.js';
import { APPROVAL_USER, isApprovalModule, type RequestStatus } from './approval.constants.js';
import { statusOfRequest } from './approval.core.js';
import { setApprovalStatus } from './approval.status.js';

/**
 * How an approval request ends (AUT-03): approved, rejected, recalled by its requester, or cancelled because its
 * process or approvals were turned off. Ending frees the record (`openKey` becomes the row's own id) and closes the
 * tasks still waiting, sets the record's Approval Status (CRM-652), and moves a deal that waited at Approval Pending
 * back to its earlier Sales Stage unless it was approved (CRM-682; the engine closes an approved one as won once this is
 * committed). Free of the engine, so the process store and the on / off setting can cancel requests.
 */

export type ClosedStatus = Exclude<RequestStatus, 'pending'>;

const STATUS_LABEL: Readonly<Record<RequestStatus, string>> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', recalled: 'Recalled', cancelled: 'Cancelled' };

export const requestStatusLabel = (status: string): string => STATUS_LABEL[status as RequestStatus] ?? status;

export const alreadyClosed = (status: string) =>
    new HttpError(`This request was already ${requestStatusLabel(status).toLowerCase()}.`, StatusCodes.CONFLICT, { code: 'APPROVAL_CLOSED' });

/** Ends a pending request. 409 APPROVAL_CLOSED when someone else ended it first. */
export async function closeRequest(tx: TransactionClient, request: ApprovalRequest, status: ClosedStatus, by: string, comment: string | null, now = new Date()): Promise<ApprovalRequest> {
    const done = await tx.approvalRequest.updateMany({
        where: { id: request.id, status: 'pending' },
        data: { status, openKey: request.id, closedAt: now, closedBy: by, closeComment: comment },
    });
    if (done.count === 0) {
        const current = await tx.approvalRequest.findUnique({ where: { id: request.id }, select: { status: true } });
        throw alreadyClosed(current?.status ?? status);
    }
    await tx.approvalTask.updateMany({ where: { requestId: request.id, status: 'waiting' }, data: { status: 'closed', decidedAt: now } });
    await auditService.record(tx, {
        entityType: 'ApprovalRequest',
        entityId: request.id,
        action: 'STATUS_CHANGE',
        changedBy: by,
        changes: {
            recordLabel: request.recordLabel,
            status: { from: STATUS_LABEL.pending, to: STATUS_LABEL[status] },
            ...(comment ? { comment: { from: null, to: comment } } : {}),
        },
    });
    if (isApprovalModule(request.module)) {
        await setApprovalStatus(tx, { module: request.module, entityId: request.entityId, status: statusOfRequest(status), processId: request.processId, requestId: request.id, by });
    }
    if (request.returnStage !== null && status !== 'approved') await returnUnapprovedDeal(tx, request.entityId, request.returnStage, status, by);
    return { ...request, status, openKey: request.id, closedAt: now, closedBy: by, closeComment: comment };
}

/** Cancels every pending request (of one process), one transaction each. Returns how many. */
export async function cancelPendingRequests(where: { processId?: string }, reason: string): Promise<number> {
    let cancelled = 0;
    let dealsMoved = false;
    for (;;) {
        const batch = await prisma.approvalRequest.findMany({ where: { status: 'pending', ...where }, orderBy: { submittedAt: 'asc' }, take: 200 });
        if (batch.length === 0) break;
        let progressed = false;
        for (const request of batch) {
            try {
                await runInTransaction((tx) => closeRequest(tx, request, 'cancelled', APPROVAL_USER, reason));
                cancelled++;
                dealsMoved ||= request.returnStage !== null;
                progressed = true;
            } catch (err) {
                // Decided meanwhile: it is no longer pending, so the next batch doesn't hold it.
                if (err instanceof HttpError && err.code === 'APPROVAL_CLOSED') progressed = true;
                else logger.error({ requestId: request.id, err: (err as Error).message }, 'Approval request could not be cancelled');
            }
        }
        if (!progressed) break;
    }
    if (dealsMoved) await cacheService.invalidateEntityCaches('opportunities');
    return cancelled;
}
