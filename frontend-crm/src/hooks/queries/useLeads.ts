import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { leadService, type LeadListQuery, type LeadListSummaryQuery } from '@/services/lead.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';

const leadHooks = createEntityHooks(queryKeys.leads, leadService);

export const useLeads = leadHooks.useList;
export const usePaginatedLeads = leadHooks.usePaginatedList;
export const useLead = leadHooks.useDetail;
export const useCreateLead = leadHooks.useCreate;
export const useUpdateLead = leadHooks.useUpdate;
export const useDeleteLead = leadHooks.useDelete;
export const useBulkDeleteLeads = leadHooks.useBulkDelete;

/**
 * One page of the Leads list from the server (filters, pill, card, search and sort run in SQL). Keeps the previous
 * page on screen while the next one loads. Under `leads › list`, so every lead write refreshes it.
 */
export function useLeadListPage(body: LeadListQuery, options: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: [...queryKeys.leads.lists(), 'query', body] as const,
        queryFn: () => leadService.query(body),
        placeholderData: keepPreviousData,
        enabled: options.enabled ?? true,
    });
}

/** Pill and card counts of the Leads list. */
export function useLeadListSummary(body: LeadListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: [...queryKeys.leads.lists(), 'summary', body] as const,
        queryFn: () => leadService.summary(body),
        placeholderData: keepPreviousData,
        enabled: options.enabled ?? true,
    });
}
