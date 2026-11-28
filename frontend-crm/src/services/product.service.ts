import type { ApiResponse } from '../types/api.types';
import type { ManufacturerSuggestion, Product, ProductFormData } from '../types/product.types';
import { apiClient } from './apiClient';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/**
 * Quick view pill of the Products list (`'all'` = none): Recently Added, plus one `status:<value>` pill per Status
 * option and one `type:<value>` pill per active Product Type option (they follow Admin › Dropdown Manager).
 */
export type ProductListPill = 'recently_added' | `type:${string}` | `status:${string}`;
/** The Products list has no built-in cards (only an admin's scorecard). */
export type ProductListBucket = never;
export type ProductListQuery = ListQuery<ProductListPill, ProductListBucket>;
export type ProductListSummaryQuery = ListSummaryQuery<ProductListPill>;
export type ProductListSummary = ListSummary<ProductListPill>;

const baseProductService = createCrudService<Product, ProductFormData, Partial<ProductFormData>>('/api/products');

export const productService = {
    ...baseProductService,
    /** Server-side list: page, counts, export rows and ids (POST /query, /summary, /export, /ids). Rows carry `usage`. */
    ...createListQueryApi<Product, ProductListPill, ProductListBucket>('/api/products'),
};

/** Manufacturers already in the catalog, A to Z, for the product form's Manufacturer suggestions. */
export async function fetchProductManufacturers(signal?: AbortSignal): Promise<ManufacturerSuggestion[]> {
    const res = await apiClient.get<ApiResponse<ManufacturerSuggestion[]>>('/api/products/manufacturers', { params: { limit: 200 }, signal });
    return res.data ?? [];
}
