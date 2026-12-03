import type { Opportunity } from '@/types/opportunity.types';
import type { Quotation } from '@/types/quotation.types';

/**
 * Quotations saved before the opportunity snapshot (no `opportunitySyncedAt`) compare with their creation time: the
 * quotation's own save moves the opportunity's stage a moment later, which must not count as an edit.
 */
const LEGACY_TOLERANCE_MS = 5000;

/**
 * Whether the opportunity was saved with changes after this quotation was made from it (Jira CRM-250), so its drawer
 * offers "Revise Quote" instead of "Quote Created".
 */
export function opportunityChangedSinceQuote(
    opportunity: Pick<Opportunity, 'updatedAt'> | null | undefined,
    quotation: Pick<Quotation, 'createdAt' | 'opportunitySyncedAt'> | null | undefined,
): boolean {
    const updated = Date.parse(opportunity?.updatedAt ?? '');
    if (!quotation || Number.isNaN(updated)) return false;
    const synced = Date.parse(quotation.opportunitySyncedAt ?? '');
    if (!Number.isNaN(synced)) return updated > synced;
    const created = Date.parse(quotation.createdAt ?? '');
    return !Number.isNaN(created) && updated > created + LEGACY_TOLERANCE_MS;
}
