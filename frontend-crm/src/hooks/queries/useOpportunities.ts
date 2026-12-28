import { useQuery } from '@tanstack/react-query';
import { opportunityService, type OpportunityListQuery, type OpportunityListSummaryQuery } from '@/services/opportunity.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const opportunityHooks = createEntityHooks(queryKeys.opportunities, opportunityService);

export const usePaginatedOpportunities = opportunityHooks.usePaginatedList;
export const useOpportunity = opportunityHooks.useDetail;
/** The opportunity's detail query (same key and fetch as `useOpportunity`), for `queryClient.fetchQuery`. */
export const opportunityDetailQuery = opportunityHooks.detailQuery;
export const useCreateOpportunity = opportunityHooks.useCreate;
export const useUpdateOpportunity = opportunityHooks.useUpdate;
export const useDeleteOpportunity = opportunityHooks.useDelete;
export const useBulkDeleteOpportunities = opportunityHooks.useBulkDelete;

/**
 * One page of the Opportunities list (filters, pill, card, search and sort in SQL). Under the module's list key, so
 * every opportunity write refreshes it.
 */
export function useOpportunityListPage(body: OpportunityListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.opportunities.lists(), opportunityService, body, { ...options, byDay: true });
}

/** Pill and card counts of the Opportunities list. */
export function useOpportunityListSummary(body: OpportunityListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.opportunities.lists(), opportunityService, body, options);
}

/**
 * What opportunity `id` still needs before Create Quote (CRM-279): the drawer's button and the Create Quote page read
 * it; POST /api/quotations enforces the same list. Asked afresh each time it is shown (an organization's address or
 * an admin's required fields may have changed since).
 */
export function useOpportunityQuoteReadiness(id: string | undefined, options: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: queryKeys.opportunities.quoteReadiness(id ?? ''),
        queryFn: () => opportunityService.quoteReadiness(id!),
        enabled: Boolean(id) && (options.enabled ?? true),
        staleTime: 0,
    });
}
