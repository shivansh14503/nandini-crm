import { zonedStartOfDay } from '../../utils/zonedTime.js';

/**
 * When an opportunity was won (CRM-671): `closedWonAt`, "Closed Won On", as on a sub-opportunity. The system sets it
 * with the Sales Stage; nobody types it, so every won figure (leaderboard, goals, pipeline, billing) counts a deal in
 * the month it was won, whatever is edited on it later. Pure.
 */

export const CLOSED_WON_STAGE = 'Closed Won';
export const isClosedWon = (salesStage: string | null | undefined): boolean => (salesStage ?? '').trim() === CLOSED_WON_STAGE;

export const CLOSED_WON_AT_FIELD = 'closedWonAt';
export const CLOSED_WON_AT_LABEL = 'Closed Won On';

/**
 * The won date a save stores: now when the deal moves to Closed Won, the stored one while it stays there, none in any
 * other stage. A deal created already won (an import, a past deal typed in) was won on its Invoice Date when it has
 * one that has come; else now.
 */
export function closedWonAtFor(
    next: { salesStage: string; invoiceDate?: string | null },
    previous: { salesStage: string; closedWonAt: Date | null } | null,
    now: Date,
    timeZone: string,
): Date | null {
    if (!isClosedWon(next.salesStage)) return null;
    if (previous) return (isClosedWon(previous.salesStage) ? previous.closedWonAt : null) ?? now;
    const invoiced = next.invoiceDate ? zonedStartOfDay(next.invoiceDate, timeZone) : now;
    return invoiced < now ? invoiced : now;
}

/**
 * Where a deal closed as won waits while its approval request is pending (CRM-682): a system Sales Stage the CRM sets
 * and nobody picks. The built-in workflow rules decide when a deal moves there and where it goes afterwards.
 */
export const APPROVAL_PENDING_STAGE = 'Approval Pending';

/** An opportunity as it will read once it is Closed Won (a closed deal keeps no response and no follow-up): what its approval covers. */
export const asClosedWon = <T extends object>(deal: T) => ({ ...deal, salesStage: CLOSED_WON_STAGE, customerResponse: '', nextFollowupDate: '', nextFollowupTime: '' });
