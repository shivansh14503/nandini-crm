import { partnerCompanyService, type PartnerCompanyListQuery, type PartnerCompanyListSummaryQuery } from '@/services/partnerCompany.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const partnerCompanyHooks = createEntityHooks(queryKeys.partnerCompanies, partnerCompanyService);

export const usePartnerCompanies = partnerCompanyHooks.useList;
export const usePaginatedPartnerCompanies = partnerCompanyHooks.usePaginatedList;
export const usePartnerCompany = partnerCompanyHooks.useDetail;
export const useCreatePartnerCompany = partnerCompanyHooks.useCreate;
export const useUpdatePartnerCompany = partnerCompanyHooks.useUpdate;
export const useDeletePartnerCompany = partnerCompanyHooks.useDelete;
export const useBulkDeletePartnerCompanies = partnerCompanyHooks.useBulkDelete;

/**
 * One page of the Partner Companies list from the server (filters, tab, card, search and sort run in SQL). Keeps
 * the previous page on screen while the next one loads. Under `partnerCompanies › list`, so every write refreshes it.
 */
export function usePartnerCompanyListPage(body: PartnerCompanyListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.partnerCompanies.lists(), partnerCompanyService, body, options);
}

/** Tab and card counts of the Partner Companies list. */
export function usePartnerCompanyListSummary(body: PartnerCompanyListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.partnerCompanies.lists(), partnerCompanyService, body, options);
}
