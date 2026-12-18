import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { subOpportunityService } from '@/services/subOpportunity.service';
import type { PaginationParams } from '@/types/api.types';
import type { SubOpportunityLineInput } from '@/types/subOpportunity.types';
import { queryKeys } from './queryKeys';

/** One sub-opportunity with its lines and the parent's details (CRM-473). */
export function useSubOpportunity(id: string | undefined) {
    return useQuery({
        queryKey: queryKeys.subOpportunities.detail(id ?? ''),
        queryFn: async () => (await subOpportunityService.getById(id!)) ?? null,
        enabled: Boolean(id),
    });
}

/** One page of the Sub-opportunities list (search, Status, sort on the server); keeps the last page while the next loads. */
export function useSubOpportunityList(params: PaginationParams, options: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: queryKeys.subOpportunities.list(params),
        queryFn: () => subOpportunityService.list(params),
        placeholderData: keepPreviousData,
        enabled: options.enabled ?? true,
    });
}

/** The opportunity's Billing summary, its sub-opportunities and whether one can be made now. */
export function useOpportunityBilling(opportunityId: string | undefined, options: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: queryKeys.opportunities.billing(opportunityId ?? ''),
        queryFn: () => subOpportunityService.billing(opportunityId!),
        enabled: Boolean(opportunityId) && (options.enabled ?? true),
    });
}

/**
 * The sub-opportunity editor's live lines and totals for the lines picked (nothing saved), with what a save would
 * refuse: `lineIssues` by parent line id, `issues` for the whole record. Keeps the last answer on screen while the next
 * one loads, so the totals don't flash.
 */
export function useSubOpportunityPreview(opportunityId: string | undefined, body: { lineItems: SubOpportunityLineInput[]; subOpportunityId?: string }) {
    return useQuery({
        queryKey: queryKeys.opportunities.subOpportunityPreview(opportunityId ?? '', body),
        queryFn: async () => {
            const preview = await subOpportunityService.preview(opportunityId!, body);
            const lineIssues: Record<string, string> = {};
            const issues: string[] = [];
            for (const issue of preview.issues) {
                const index = issue.path[0] === 'lineItems' && issue.path.length > 1 ? Number(issue.path[1]) : NaN;
                const lineId = body.lineItems[index]?.parentLineItemId;
                if (lineId) lineIssues[lineId] ??= issue.message;
                else issues.push(issue.message);
            }
            return { ...preview, lineIssues, issueList: issues, requested: body.lineItems };
        },
        enabled: Boolean(opportunityId),
        placeholderData: keepPreviousData,
    });
}
