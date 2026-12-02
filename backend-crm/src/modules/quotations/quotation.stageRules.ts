import type { TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { lockRecords } from '../shared/transactions.js';

/**
 * Automatic Quote Stage changes (Jira CRM-102, CRM-246). Every path that saves a quotation or an opportunity (form,
 * drawer, import, API) runs through these, so the rules hold everywhere:
 *  • a new quotation starts at Draft;
 *  • a new quotation on an opportunity that already has quotations revises them: the earlier ones move to
 *    "Revised" and the new one is Draft;
 *  • when the opportunity's Sales Stage changes to Negotiation / On Hold / Closed Won / Closed Lost, its quotations
 *    (except revised ones) move to Negotiation / On Hold / Confirmed / Closed Lost.
 * Quote Stage is set only by these rules (CRM-246): the form shows it locked and the API ignores a sent value.
 */

export const DRAFT_QUOTE_STAGE = 'Draft';
export const REVISED_QUOTE_STAGE = 'Revised';

/** Every Quote Stage, in list order (all system options of `quote_stage`; nothing else is ever set). */
export const QUOTE_STAGE_VALUES = ['Draft', 'Negotiation', 'Confirmed', 'On Hold', 'Closed Lost', REVISED_QUOTE_STAGE] as const;

/** Opportunity Sales Stage → the Quote Stage its quotations move to. Stored values, not labels. */
export const QUOTE_STAGE_FOR_SALES_STAGE: Readonly<Record<string, string>> = {
    Negotiation: 'Negotiation',
    'On Hold': 'On Hold',
    'Closed Won': 'Confirmed',
    'Closed Lost': 'Closed Lost',
};

/** The Quote Stage an opportunity's quotations take at this Sales Stage, or null when the stage sets none. */
export const quoteStageForSalesStage = (salesStage: string | null | undefined): string | null =>
    QUOTE_STAGE_FOR_SALES_STAGE[(salesStage ?? '').trim()] ?? null;

/** Moves the given live quotations to `stage`, one audit entry each with the reason. Returns how many moved. */
async function moveQuotations(
    tx: TransactionClient,
    where: { opportunityId: string; excludeId?: string; skipStages: string[] },
    stage: string,
    reason: string,
    user: AuthUser,
): Promise<number> {
    const find = () =>
        tx.quotation.findMany({
            where: {
                opportunityId: where.opportunityId,
                isDeleted: false,
                quoteStage: { notIn: where.skipStages },
                ...(where.excludeId ? { id: { not: where.excludeId } } : {}),
            },
            select: { id: true, quoteStage: true },
        });
    const candidates = await find();
    if (candidates.length === 0) return 0;
    // Same lock as a quotation edit, so a concurrent edit can't write back the old stage.
    await lockRecords(tx, 'quotation', candidates.map((q) => q.id));
    const rows = await find();
    if (rows.length === 0) return 0;
    await tx.quotation.updateMany({ where: { id: { in: rows.map((q) => q.id) } }, data: { quoteStage: stage, updatedBy: user.username } });
    await auditService.recordMany(
        tx,
        rows.map((q) => ({
            entityType: 'Quotation' as const,
            entityId: q.id,
            action: 'UPDATE' as const,
            changedBy: user.username,
            changes: { quoteStage: { from: q.quoteStage, to: stage }, reason },
        })),
    );
    return rows.length;
}

/**
 * A new quotation on an opportunity revises the opportunity's earlier quotations: they move to "Revised".
 * Call after the new quotation is inserted. Returns how many earlier quotations moved.
 */
export function reviseEarlierQuotations(tx: TransactionClient, opportunityId: string, newQuotationId: string, quotationCode: string, user: AuthUser): Promise<number> {
    return moveQuotations(
        tx,
        { opportunityId, excludeId: newQuotationId, skipStages: [REVISED_QUOTE_STAGE] },
        REVISED_QUOTE_STAGE,
        `Revised by ${quotationCode}`,
        user,
    );
}

/**
 * The opportunity's Sales Stage changed: its quotations (except revised ones) follow it when the new stage has a
 * Quote Stage (QUOTE_STAGE_FOR_SALES_STAGE). Returns how many quotations moved.
 */
export async function syncQuotationsToSalesStage(tx: TransactionClient, opportunityId: string, salesStage: string, user: AuthUser): Promise<number> {
    const stage = quoteStageForSalesStage(salesStage);
    if (!stage) return 0;
    return moveQuotations(tx, { opportunityId, skipStages: [REVISED_QUOTE_STAGE, stage] }, stage, `Opportunity moved to ${salesStage.trim()}`, user);
}

/** Whether a quotation on this opportunity already exists, i.e. a new one is a revision. */
export async function opportunityHasQuotations(tx: TransactionClient, opportunityId: string): Promise<boolean> {
    return (await tx.quotation.count({ where: { opportunityId, isDeleted: false } })) > 0;
}
