import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { opportunityService } from '../opportunities/opportunity.service.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.tallySerials.js';
import { WORKFLOW_ACTOR } from '../workflows/workflow.constants.js';
import { inSaveRule } from '../workflows/workflow.inSave.js';
import { billingSummary, shouldCloseParent } from './subOpportunity.billing.js';
import { loadBillingParent, loadSiblings } from './subOpportunity.core.js';

/**
 * Built-in workflow rule `subOpportunity.closeParentWhenBilled` (CRM-661): once a sub-opportunity marked Closed Won
 * leaves nothing of its opportunity to bill (Billing Status Fully billed), the opportunity moves to Closed Won.
 *
 * Runs after Mark as Closed Won has committed, as its own opportunity save by the user `workflow` (the way a workflow's
 * Set field does), so everything a move to Closed Won checks and sets off still applies: its approval hold, required
 * fields, line serials, the follow-up cleared, the Quote Stage rule and the workflows on the opportunity. When that save
 * is refused, the sub-opportunity stays Closed Won, the opportunity stays where it was and the run log says why.
 */

/** What the rule did to the opportunity, sent back with Mark as Closed Won. */
export interface ParentClosedWon {
    opportunityId: string;
    opportunityCode: string;
    /** True when it moved to Closed Won; false when the save was refused (`reason`). */
    closed: boolean;
    reason?: string;
}

/**
 * Moves the sub-opportunity's opportunity to Closed Won when the rule is on, its conditions hold on the sub-opportunity
 * and every line of the opportunity is billed on Closed Won sub-opportunities. Null when it had nothing to do.
 */
export async function closeParentWhenFullyBilled(
    sub: { id: string; opportunityId: string },
    record: () => Promise<Record<string, unknown>>,
    user: AuthUser,
): Promise<ParentClosedWon | null> {
    const parent = await prisma.opportunity.findFirst({ where: { id: sub.opportunityId, isDeleted: false }, include: { lineItems: true } });
    if (!parent) return null;
    const billingParent = await loadBillingParent(prisma, parent);
    const summary = billingSummary({ grandTotal: billingParent.grandTotal, invoiceNo: parent.invoiceNo ?? '', lines: billingParent.lines }, await loadSiblings(prisma, parent.id));
    if (!shouldCloseParent(parent.salesStage, summary)) return null;
    const run = await inSaveRule(prisma, 'subOpportunity.closeParentWhenBilled', { record });
    if (!run) return null;
    const opportunityCode = parent.opportunityCode;
    const runRecord = { ...(await record()), id: sub.id };
    try {
        await runWithDuplicatePolicy({ updateMode: 'changedOnly' }, () => opportunityService.update(parent.id, { salesStage: CLOSED_WON_STAGE }, WORKFLOW_ACTOR));
    } catch (err) {
        const reason = err instanceof Error && err.message ? err.message : 'The opportunity could not be saved.';
        await run.log(prisma, runRecord, `${opportunityCode} not moved to ${CLOSED_WON_STAGE}: ${reason}`, user, 'failed');
        return { opportunityId: parent.id, opportunityCode, closed: false, reason };
    }
    await run.log(prisma, runRecord, `${opportunityCode} moved to ${CLOSED_WON_STAGE}: every line is billed`, user);
    return { opportunityId: parent.id, opportunityCode, closed: true };
}
