import { useQuery } from '@tanstack/react-query';
import { fetchProductManufacturers, productService, type ProductListQuery, type ProductListSummaryQuery } from '@/services/product.service';
import { recordLookupService } from '@/services/recordLookup.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const productHooks = createEntityHooks(queryKeys.products, productService);

export const usePaginatedProducts = productHooks.usePaginatedList;
export const useProduct = productHooks.useDetail;
export const useCreateProduct = productHooks.useCreate;
export const useUpdateProduct = productHooks.useUpdate;
export const useDeleteProduct = productHooks.useDelete;
export const useBulkDeleteProducts = productHooks.useBulkDelete;

/** Manufacturers already in the catalog (under the products key, so product writes refresh them). */
export function useProductManufacturers(enabled = true) {
    return useQuery({
        queryKey: [...queryKeys.products.all, 'manufacturers'] as const,
        queryFn: ({ signal }) => fetchProductManufacturers(signal),
        enabled,
        staleTime: 60_000,
    });
}

/** Most products the Contract Title list reads (the lookup's limit). */
const CONTRACT_TITLE_PRODUCT_LIMIT = 200;

/** An Active product with Contract Create = Yes and the Contract Title saved on it (CRM-466). */
export interface ContractTitleProduct {
    productName: string;
    contractTitle: string;
}

/**
 * The Active products with Contract Create = Yes, each with its Contract Title: the contract form's Contract Title list
 * is their titles (CRM-458, CRM-466). Under the products key, so a product write (a new product, a title changed,
 * Contract Create switched) refreshes the list.
 */
export function useContractTitleProducts(enabled = true) {
    return useQuery({
        queryKey: [...queryKeys.products.all, 'contract-titles'] as const,
        queryFn: async ({ signal }): Promise<ContractTitleProduct[]> =>
            (await recordLookupService.products({ contractCreate: true, limit: CONTRACT_TITLE_PRODUCT_LIMIT }, signal)).map((p) => ({
                productName: p.productName,
                contractTitle: (p.contractTitle ?? '').trim(),
            })),
        enabled,
        staleTime: 60_000,
    });
}

/**
 * One page of the Products list from the server (filters, pill, card, search and sort run in SQL). Keeps the previous
 * page on screen while the next one loads. Under `products › list`, so every product write refreshes it.
 */
export function useProductListPage(body: ProductListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.products.lists(), productService, body, options);
}

/** Pill and card counts of the Products list. */
export function useProductListSummary(body: ProductListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.products.lists(), productService, body, options);
}
