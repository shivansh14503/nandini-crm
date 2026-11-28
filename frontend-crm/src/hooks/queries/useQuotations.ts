import { quotationService, type QuotationListQuery, type QuotationListSummaryQuery } from '@/services/quotation.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const quotationHooks = createEntityHooks(queryKeys.quotations, quotationService);

export const useQuotations = quotationHooks.useList;
export const usePaginatedQuotations = quotationHooks.usePaginatedList;
export const useQuotation = quotationHooks.useDetail;
export const useCreateQuotation = quotationHooks.useCreate;
export const useUpdateQuotation = quotationHooks.useUpdate;
export const useDeleteQuotation = quotationHooks.useDelete;
export const useBulkDeleteQuotations = quotationHooks.useBulkDelete;

/**
 * One page of the Quotations list from the server (filters, pill, card, search and sort run in SQL). Keeps the
 * previous page on screen while the next one loads. Under `quotations › list`, so every quotation write refreshes it.
 */
export function useQuotationListPage(body: QuotationListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.quotations.lists(), quotationService, body, options);
}

/** Pill and card counts of the Quotations list. */
export function useQuotationListSummary(body: QuotationListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.quotations.lists(), quotationService, body, options);
}
