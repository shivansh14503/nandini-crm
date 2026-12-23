import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { heldText } from '../approvals/approval.core.js';
import type { SentDeal } from '../approvals/approval.engine.js';
import { dealClosingHold } from '../approvals/approval.lock.js';
import type { calculateLineItems } from '../shared/lineItems.js';
import type { GstType } from '../shared/lineItemMath.js';
import { lockRecords } from '../shared/transactions.js';
import type { BuiltInSettings } from '../workflows/workflow.builtIn.js';
import { inSaveRule, storedRecord } from '../workflows/workflow.inSave.js';
import { APPROVAL_PENDING_STAGE, asClosedWon, CLOSED_WON_STAGE, isClosedWon } from './opportunity.closedWon.js';
import type { OpportunityDto } from './opportunity.mapper.js';
import { syncOpportunityTallySerials } from './opportunity.tallySerials.js';
import { CLOSED_SALES_STAGES, opportunityInputSchema, type OpportunityInput } from './opportunity.validator.js';

/**
 * The Sales Stage of a won deal that waits for approval (CRM-682), driven by built-in workflow rules an admin
 * sets in Admin › Workflows › Opportunities:
 *
 *  • `opportunity.askApproval` (CRM-683): a deal that needs approval is asked about only when it is saved as Closed Won.
 *    Off or its conditions not met: it closes without approval;
 *  • `opportunity.approvalPending`: a Closed Won deal that is sent for approval waits at Approval Pending. The stage it
 *    came from is kept on the request (`ApprovalRequest.returnStage`), which is what the other two act on;
 *  • `opportunity.approvedClosedWon`: approved, it closes as won (opportunity.approvalClose.ts);
 *  • `opportunity.approvalReturn`: rejected, recalled or cancelled, it goes back to the stage it came from.
 *
 * With `approvalPending` off a deal keeps its earlier stage until it is approved, and someone then closes it.
 */

type Db = TransactionClient | typeof prisma;

const optionOf = (settings: BuiltInSettings | undefined): string | undefined => (typeof settings?.stage === 'string' ? settings.stage : undefined);

/** The first Sales Stage of a deal: the dropdown's default option, else its first open one. */
export async function startingSalesStage(db: Db): Promise<string> {
    const options = await db.dropdownOption.findMany({
        where: { isActive: true, value: { notIn: [...CLOSED_SALES_STAGES, APPROVAL_PENDING_STAGE] }, category: { key: 'opportunity_sales_stage', deletedAt: null } },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
        select: { value: true, isDefault: true },
    });
    return (options.find((o) => o.isDefault) ?? options[0])?.value ?? 'Qualification';
}

/** Where a deal without an earlier stage (it was created as Closed Won) goes back to. */
async function stageWithoutHistory(tx: TransactionClient, record: () => Record<string, unknown>): Promise<string> {
    const rule = await inSaveRule(tx, 'opportunity.approvalReturn', { record });
    return optionOf(rule?.settings) ?? (await startingSalesStage(tx));
}

/** The last open Sales Stage in the deal's history, before it was Closed Won (or Approval Pending). */
async function stageBeforeWon(tx: TransactionClient, id: string, record: () => Record<string, unknown>): Promise<string> {
    const rows = await tx.auditLog.findMany({
        where: { entityType: 'Opportunity', entityId: id, changedFields: { contains: '|salesStage|' } },
        orderBy: { id: 'desc' },
        take: 50,
        select: { changesJson: true },
    });
    const passed = new Set<string>([...CLOSED_SALES_STAGES, APPROVAL_PENDING_STAGE]);
    for (const row of rows) {
        const from = fromStageOf(row.changesJson);
        if (from && !passed.has(from)) return from;
    }
    return stageWithoutHistory(tx, record);
}

function fromStageOf(changesJson: string | null): string | null {
    try {
        const change = (JSON.parse(changesJson ?? 'null') as { salesStage?: { from?: unknown } } | null)?.salesStage;
        return typeof change?.from === 'string' ? change.from.trim() : null;
    } catch {
        return null;
    }
}

/**
 * Moves a deal between stages for its approval. Not an edit: the record's last editor stays (their discount limits are
 * what the approval is about), and nothing is checked that could keep a rejected deal from going back.
 */
async function moveDeal(tx: TransactionClient, id: string, from: string, to: string, by: string, reason: string): Promise<void> {
    await tx.opportunity.updateMany({ where: { id }, data: { salesStage: to, ...(isClosedWon(to) ? {} : { closedWonAt: null }) } });
    await auditService.record(tx, { entityType: 'Opportunity', entityId: id, action: 'UPDATE', changedBy: by, changes: { salesStage: { from, to }, reason } });
    // Out of Closed Won: the serials it put on its organization are taken back (CRM-392).
    if (isClosedWon(from)) await syncOpportunityTallySerials(tx, [id], by);
}

/** A saved Closed Won deal is sent for approval: moves it to Approval Pending. Returns the stage it goes back to, or null when the rule is off or doesn't apply. */
export async function holdWonDeal(tx: TransactionClient, id: string, record: Record<string, unknown>, by: string): Promise<string | null> {
    await lockRecords(tx, 'opportunity', [id]);
    const current = await tx.opportunity.findUnique({ where: { id }, select: { salesStage: true } });
    if (!current || !isClosedWon(current.salesStage)) return null;
    const rule = await inSaveRule(tx, 'opportunity.approvalPending', { record: () => record });
    if (!rule) return null;
    const stage = optionOf(rule.settings) ?? APPROVAL_PENDING_STAGE;
    const returnStage = await stageBeforeWon(tx, id, () => record);
    await moveDeal(tx, id, current.salesStage, stage, by, 'Sent for approval');
    await rule.log(tx, { ...record, id }, `Moved to ${stage} until it is approved`, { username: by });
    return returnStage;
}

/** Its request ended without an approval: the deal goes back to the stage it came from. */
export async function returnUnapprovedDeal(tx: TransactionClient, id: string, returnStage: string, outcome: string, by: string): Promise<void> {
    const current = await tx.opportunity.findUnique({ where: { id }, select: { salesStage: true, isDeleted: true } });
    if (!current || current.isDeleted || current.salesStage === returnStage) return;
    const record = (await storedRecord(tx, 'Opportunity', id)) ?? {};
    const rule = await inSaveRule(tx, 'opportunity.approvalReturn', { record: () => record });
    if (!rule) return;
    await moveDeal(tx, id, current.salesStage, returnStage, by, `Approval request ${outcome}`);
    await rule.log(tx, { ...record, id }, `Request ${outcome}: moved back to ${returnStage}`, { username: by });
}

/** What a save is about to store, for `dealToClose`. */
export interface DealValues {
    input: OpportunityInput;
    organizationName: string;
    contact: string;
    assignedTo: string;
    computed: ReturnType<typeof calculateLineItems>;
    gstType: GstType | null;
}

/** The deal as the save would leave it, Closed Won, in the shape the approval conditions read (its DTO). */
export function dealToClose(stored: OpportunityDto | null, values: DealValues, people: { createdBy: string; savedBy: string }): Record<string, unknown> {
    const input = values.input as Record<string, unknown>;
    const typed = Object.fromEntries(Object.keys(opportunityInputSchema.shape).map((key) => [key, input[key] ?? (key === 'advanceAmount' || key === 'commissionAmount' || key === 'documentFile' ? null : '')]));
    return asClosedWon({
        ...stored,
        ...typed,
        organizationName: values.organizationName,
        contact: values.contact,
        assignedTo: values.assignedTo,
        gstType: values.gstType,
        ...values.computed.totals,
        lineItems: values.computed.items.map((line) => ({ ...line, productId: line.productId ?? '' })),
        customFields: values.input.customFields ?? {},
        createdBy: people.createdBy,
        updatedBy: people.savedBy,
    });
}

/** How a save that can't close its deal yet stores it: at `stage`, then sent for approval in the same transaction. */
export interface WaitingDeal {
    stage: string;
    /** Sends the saved deal for approval; call `finish` once the transaction is committed. */
    send(tx: TransactionClient, saved: OpportunityDto, user: AuthUser): Promise<SentDeal>;
}

/**
 * A save that closes a deal as won (or changes a won one). Null: it may. A deal its approval process holds is refused
 * (409 APPROVAL_REQUIRED with the reasons, which the form turns into its Send for approval dialog), unless the person
 * chose to send it: it is then saved at Approval Pending, or at its earlier stage while that rule is off. The
 * `opportunity.askApproval` rule decides whether it is held at all.
 */
export async function waitForApproval(tx: TransactionClient, stored: OpportunityDto | null, deal: Record<string, unknown>, send: boolean): Promise<WaitingDeal | null> {
    const wasWon = isClosedWon(stored?.salesStage);
    const hold = await dealClosingHold(stored?.id ?? null, deal, stored && wasWon ? { ...stored, updatedBy: deal.updatedBy } : undefined);
    if (!hold) return null;
    const record = () => deal;
    const previous = stored ? { ...stored } : undefined;
    const ask = await inSaveRule(tx, 'opportunity.askApproval', { record, previous });
    if (!ask) return null;
    if (!send) {
        throw new HttpError(heldText(hold.state, 'opportunity', 'closedWon'), StatusCodes.CONFLICT, { code: 'APPROVAL_REQUIRED', approval: { reasons: hold.reasons } });
    }
    const sendDeal = async (sendTx: TransactionClient, saved: OpportunityDto, user: AuthUser, returnTo: string | null): Promise<SentDeal> => {
        const sent = await hold.send(sendTx, asClosedWon({ ...saved }), user.username, returnTo);
        await ask.log(sendTx, saved, `Sent for approval to be ${CLOSED_WON_STAGE}`, user);
        return sent;
    };
    const rule = await inSaveRule(tx, 'opportunity.approvalPending', { record, previous });
    if (!rule) {
        const stage = stored?.salesStage ?? (await stageWithoutHistory(tx, record));
        return { stage, send: (sendTx, saved, user) => sendDeal(sendTx, saved, user, null) };
    }
    const stage = optionOf(rule.settings) ?? APPROVAL_PENDING_STAGE;
    const returnStage = !stored
        ? await stageWithoutHistory(tx, record)
        : wasWon || stored.salesStage === stage
          ? await stageBeforeWon(tx, stored.id, record)
          : stored.salesStage;
    return {
        stage,
        async send(sendTx, saved, user) {
            const sent = await sendDeal(sendTx, saved, user, returnStage);
            await rule.log(sendTx, saved, `Moved to ${stage} until it is approved to be ${CLOSED_WON_STAGE}`, user);
            return sent;
        },
    };
}

/** Whether closing this deal as won is held while it isn't approved: the `opportunity.askApproval` rule applies to it. */
export async function closingNeedsApproval(db: Db, deal: Record<string, unknown>): Promise<boolean> {
    return (await inSaveRule(db, 'opportunity.askApproval', { record: () => asClosedWon(deal), previous: deal })) !== null;
}

/** Approval Pending is set by the CRM when a won deal is sent for approval, never picked (as a lead's Converted status). */
export function assertStageNotApprovalPending(from: string | null, to: string): void {
    if (to.trim() !== APPROVAL_PENDING_STAGE || from?.trim() === APPROVAL_PENDING_STAGE) return;
    const message = `${APPROVAL_PENDING_STAGE} is set when a ${CLOSED_WON_STAGE} opportunity is sent for approval. Pick another Sales Stage.`;
    throw HttpError.badRequest(message, [{ path: ['salesStage'], message }]);
}
