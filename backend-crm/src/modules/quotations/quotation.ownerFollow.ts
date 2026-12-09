import type { TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { lockRecords } from '../shared/transactions.js';

/**
 * An opportunity's quotations follow its owner (Jira CRM-379): when its Assigned To changes, every quotation on it
 * (all versions, any stage) still assigned to the previous owner moves to the new one, in the same save. A quotation
 * someone deliberately gave to another user keeps that user. Every reassignment path (form, mass update, workflow
 * Assign, import) runs through the opportunity service's update, which calls this.
 * Returns how many quotations moved.
 */
export async function moveQuotationsWithOpportunityOwner(
    tx: TransactionClient,
    opportunityId: string,
    from: string,
    to: string,
    user: AuthUser,
): Promise<number> {
    if (!from || !to || from.trim().toLowerCase() === to.trim().toLowerCase()) return 0;
    const find = () =>
        tx.quotation.findMany({
            where: { opportunityId, isDeleted: false, assignedTo: from },
            select: { id: true, assignedTo: true },
        });
    const candidates = await find();
    if (candidates.length === 0) return 0;
    // Same lock as a quotation edit, so a concurrent edit can't write back the old owner.
    await lockRecords(tx, 'quotation', candidates.map((q) => q.id));
    const rows = await find();
    if (rows.length === 0) return 0;
    await tx.quotation.updateMany({ where: { id: { in: rows.map((q) => q.id) } }, data: { assignedTo: to, updatedBy: user.username } });
    await auditService.recordMany(
        tx,
        rows.map((q) => ({
            entityType: 'Quotation' as const,
            entityId: q.id,
            action: 'UPDATE' as const,
            changedBy: user.username,
            changes: { assignedTo: { from: q.assignedTo, to }, reason: 'Opportunity reassigned' },
        })),
    );
    return rows.length;
}
