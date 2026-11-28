import { contractService, type ContractListQuery, type ContractListSummaryQuery } from '@/services/contract.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const contractHooks = createEntityHooks(queryKeys.contracts, contractService);

export const useContracts = contractHooks.useList;
export const usePaginatedContracts = contractHooks.usePaginatedList;
export const useContract = contractHooks.useDetail;
export const useCreateContract = contractHooks.useCreate;
export const useUpdateContract = contractHooks.useUpdate;
export const useDeleteContract = contractHooks.useDelete;
export const useBulkDeleteContracts = contractHooks.useBulkDelete;

/**
 * One page of the Contracts list from the server (filters, pill, card, search and sort run in SQL). Keeps the
 * previous page on screen while the next one loads. Under `contracts › list`, so every contract write refreshes it.
 */
export function useContractListPage(body: ContractListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.contracts.lists(), contractService, body, options);
}

/** Pill and card counts of the Contracts list. */
export function useContractListSummary(body: ContractListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.contracts.lists(), contractService, body, options);
}
