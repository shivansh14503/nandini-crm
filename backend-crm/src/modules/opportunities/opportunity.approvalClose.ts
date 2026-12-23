import { prisma } from '../../config/prisma.js';
import type { ApprovalRequest } from '../../generated/prisma/client.js';
import { notify } from '../notifications/notification.producer.js';
import { WORKFLOW_ACTOR } from '../workflows/workflow.constants.js';
import { inSaveRule, storedRecord } from '../workflows/workflow.inSave.js';
import { CLOSED_WON_STAGE, isClosedWon } from './opportunity.closedWon.js';
import { opportunityService } from './opportunity.service.js';

/**
 * Built-in workflow rule `opportunity.approvedClosedWon` (CRM-682): a deal that waited at Approval Pending closes as won
 * once its request is approved.
 *
 * Runs after the approval has committed, as its own opportunity save by the user `workflow`, so everything a move to
 * Closed Won checks and sets off applies: required fields, line serials, the follow-up cleared, the Quote Stage rule and
 * the workflows on the opportunity. When that save is refused the deal stays where it is (approved, so someone can close
 * it), the run log says why and the requester is told.
 */
export async function closeApprovedDeal(request: ApprovalRequest): Promise<void> {
    const record = await storedRecord(prisma, 'Opportunity', request.entityId);
    if (!record || record.isDeleted || isClosedWon(String(record.salesStage))) return;
    const run = await inSaveRule(prisma, 'opportunity.approvedClosedWon', { record: () => record });
    if (!run) return;
    const saved = { ...record, id: request.entityId };
    try {
        await opportunityService.update(request.entityId, { salesStage: CLOSED_WON_STAGE }, WORKFLOW_ACTOR, { approved: true });
    } catch (err) {
        const reason = err instanceof Error && err.message ? err.message : 'The opportunity could not be saved.';
        await run.log(prisma, saved, `Approved, but not moved to ${CLOSED_WON_STAGE}: ${reason}`, WORKFLOW_ACTOR, 'failed');
        await notify([
            {
                username: request.submittedBy,
                kind: 'approval_decision',
                title: `Approved, but not closed as won: ${request.recordLabel}`.slice(0, 200),
                body: reason,
                entityModule: request.module,
                entityId: request.entityId,
                actor: WORKFLOW_ACTOR.username,
                dedupeKey: `approval:${request.id}:not-closed`,
            },
        ]);
        return;
    }
    await run.log(prisma, saved, `Approved: moved to ${CLOSED_WON_STAGE}`, WORKFLOW_ACTOR);
}
