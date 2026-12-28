import { leadService, type LeadListQuery, type LeadListSummaryQuery } from '@/services/lead.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const leadHooks = createEntityHooks(queryKeys.leads, leadService);

/** Query options for one record (`queryClient.fetchQuery`), shared with the record page and forms. */
export const leadDetailQuery = leadHooks.detailQuery;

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
    return useServerListPage(queryKeys.leads.lists(), leadService, body, { ...options, byDay: true });
}

/** Pill and card counts of the Leads list. */
export function useLeadListSummary(body: LeadListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.leads.lists(), leadService, body, options);
}
