import { organizationService, type OrganizationListQuery, type OrganizationListSummaryQuery } from '@/services/organization.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const organizationHooks = createEntityHooks(queryKeys.organizations, organizationService);

/** Query options for one record (`queryClient.fetchQuery`), shared with the record page and forms. */
export const organizationDetailQuery = organizationHooks.detailQuery;

export const usePaginatedOrganizations = organizationHooks.usePaginatedList;
export const useOrganization = organizationHooks.useDetail;
export const useCreateOrganization = organizationHooks.useCreate;
export const useUpdateOrganization = organizationHooks.useUpdate;
export const useDeleteOrganization = organizationHooks.useDelete;
export const useBulkDeleteOrganizations = organizationHooks.useBulkDelete;

/**
 * One page of the Organizations list from the server (filters, pill, card, search and sort run in SQL). Keeps the
 * previous page on screen while the next one loads. Under `organizations › list`, so every organization write
 * refreshes it.
 */
export function useOrganizationListPage(body: OrganizationListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.organizations.lists(), organizationService, body, options);
}

/** Pill and card counts of the Organizations list. */
export function useOrganizationListSummary(body: OrganizationListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.organizations.lists(), organizationService, body, options);
}
