import { StatusCodes } from 'http-status-codes';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { SentDeal } from '../approvals/approval.engine.js';
import { dealClosingHold, isAwaitingApproval } from '../approvals/approval.lock.js';
import { asClosedWon, isClosedWon } from '../opportunities/opportunity.closedWon.js';
import type { OpportunityDto } from '../opportunities/opportunity.mapper.js';
import { inSaveRule } from '../workflows/workflow.inSave.js';
import type { SubOpportunityDto } from './subOpportunity.mapper.js';

/**
 * Built-in workflow rule `subOpportunity.askDealApproval` (CRM-700): an opportunity billed in parts is invoiced long
 * before it is Closed Won itself, so the approval it needs for that (the discount policy, or any other process that
 * holds Closed Won) is asked for when a sub-opportunity is marked Closed Won. The whole deal is measured, as the won
 * deal it becomes, not the part being billed: once approved, the next sub-opportunities and the deal's own move to
 * Closed Won pass, until something the approval covers changes.
 *
 * The deal is sent without moving to Approval Pending: its Sales Stage is what lets it be billed. The sub-opportunity
 * stays In Process, and someone marks it Closed Won once the deal is approved.
 */

/** Sends the deal for approval, in the transaction that holds its sub-opportunity back. */
export interface HeldDeal {
    send(): Promise<SentDeal>;
}

/**
 * Whether marking `sub` Closed Won has to wait for the approval of its deal. Null: it may go on. 409 APPROVAL_REQUIRED
 * with the reasons (the dialog offers to send it) unless `send`; 409 APPROVAL_PENDING while the deal already waits.
 */
export async function dealHeldFromBilling(tx: TransactionClient, deal: OpportunityDto, sub: SubOpportunityDto, user: AuthUser, send: boolean): Promise<HeldDeal | null> {
    if (isClosedWon(deal.salesStage)) return null;
    const won = asClosedWon({ ...deal, updatedBy: user.username });
    const hold = await dealClosingHold(deal.id, won);
    if (!hold) return null;
    const ask = await inSaveRule(tx, 'subOpportunity.askDealApproval', { record: () => ({ ...sub }) });
    if (!ask) return null;
    const { opportunityCode } = deal;
    if (await isAwaitingApproval(tx, 'opportunities', deal.id)) {
        throw new HttpError(`${opportunityCode} is waiting for approval, so ${sub.subOpportunityCode} can't be marked as Closed Won yet.`, StatusCodes.CONFLICT, { code: 'APPROVAL_PENDING' });
    }
    if (!send) {
        const again = hold.state === 'rejected' || hold.state === 'recalled' ? ` Its last request was ${hold.state}.` : '';
        throw new HttpError(`${opportunityCode} needs approval before ${sub.subOpportunityCode} can be marked as Closed Won.${again}`, StatusCodes.CONFLICT, {
            code: 'APPROVAL_REQUIRED',
            approval: { reasons: hold.reasons, discounts: hold.discounts },
        });
    }
    return {
        async send() {
            const sent = await hold.send(tx, won, user.username, null, `${sub.subOpportunityCode} is about to be marked as Closed Won`);
            await ask.log(tx, sub, `${opportunityCode} sent for approval`, user);
            return sent;
        },
    };
}
