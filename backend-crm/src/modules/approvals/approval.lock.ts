import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import type { ApprovalModule, HoldAction } from './approval.constants.js';

/**
 * The record lock of approvals (AUT-03): a record with a pending approval request can't be changed or deleted. Each
 * approval module's service calls this inside its update and delete, so the form, imports, mass updates and workflow
 * rules are all held. Kept apart from the engine so the record services don't import it.
 */

export const openKeyOf = (module: ApprovalModule, entityId: string) => `${module}:${entityId}`;

const SINGULAR: Readonly<Record<ApprovalModule, string>> = {
    leads: 'lead',
    contacts: 'contact',
    organizations: 'organization',
    opportunities: 'opportunity',
    quotations: 'quotation',
    contracts: 'contract',
    tickets: 'ticket',
    referrals: 'referral',
    'sub-opportunities': 'sub-opportunity',
    'development-projects': 'development project',
    activities: 'activity',
    products: 'product',
};

/** 409 APPROVAL_PENDING when one of the records waits for approval. */
export async function assertNotAwaitingApproval(db: TransactionClient | typeof prisma, module: ApprovalModule, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const pending = await db.approvalRequest.findFirst({ where: { openKey: { in: ids.map((id) => openKeyOf(module, id)) } }, select: { recordLabel: true } });
    if (!pending) return;
    const what = ids.length === 1 ? `This ${SINGULAR[module]}` : pending.recordLabel;
    throw new HttpError(`${what} is waiting for approval and can't be changed until it is approved, rejected or recalled.`, StatusCodes.CONFLICT, { code: 'APPROVAL_PENDING' });
}

/**
 * A held action of a record service (converting a lead, closing a deal as won; CRM-653): the engine's `assertApproved`,
 * loaded on first use because the engine reads records through those same services.
 */
export async function assertActionApproved(module: ApprovalModule, entityId: string, hold: HoldAction): Promise<void> {
    const { assertApproved } = await import('./approval.engine.js');
    await assertApproved(module, entityId, hold);
}
