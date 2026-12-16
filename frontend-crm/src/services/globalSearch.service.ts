import type { ApiResponse } from '../types/api.types';
import type { GlobalSearchCatalog, GlobalSearchSummary } from '../types/globalSearch.types';
import { apiClient } from './apiClient';

/**
 * Every module global search can search, in its built-in order (Sales navbar order, then the rest). Admin › Global
 * Search may switch modules off and reorder them: show results in the response's `modules` order (`searchedModules`).
 */
export const GLOBAL_SEARCH_CATEGORIES = [
    'leads',
    'opportunities',
    'quotations',
    'organizations',
    'contacts',
    'tickets',
    'contracts',
    'products',
] as const;

export type GlobalSearchCategory = (typeof GLOBAL_SEARCH_CATEGORIES)[number];

export const isGlobalSearchCategory = (value: unknown): value is GlobalSearchCategory =>
    typeof value === 'string' && (GLOBAL_SEARCH_CATEGORIES as readonly string[]).includes(value);

/** The field that matched when it is not already in the title / subtitle (e.g. `PAN · AAACR1234A`). */
export interface GlobalSearchMatch {
    label: string;
    value: string;
}

export interface GlobalSearchResult {
    id: string;
    category: GlobalSearchCategory;
    title: string;
    subtitle: string;
    /** Extra right-aligned tag (e.g. opportunity stage). */
    meta?: string;
    match?: GlobalSearchMatch;
    href: string;
}

export type GlobalSearchResults = Record<GlobalSearchCategory, GlobalSearchResult[]>;
export type GlobalSearchTotals = Record<GlobalSearchCategory, number>;
export type GlobalSearchMore = Record<GlobalSearchCategory, boolean>;

export interface GlobalSearchResponse {
    /**
     * The modules searched (switched on in Admin › Global Search and viewable by the user), in the admin's order: show
     * groups and tabs in it. Missing only from a response cached before the setting existed.
     */
    modules?: GlobalSearchCategory[];
    results: GlobalSearchResults;
    /**
     * Matches per module, counted up to the backend's MAX_IDS_PER_MODULE (1,000); only when requested with `totals`.
     * Past the cap the module's `more` flag is true and the count reads "1,000+".
     */
    totals?: GlobalSearchTotals;
    /** True for a module with more matches than its (capped) total; sent with `totals`. */
    more?: GlobalSearchMore;
    /** Every matching record id per module (most recently updated first); only when requested with `ids`. */
    ids?: Record<GlobalSearchCategory, string[]>;
}

const perCategory = <T>(value: () => T): Record<GlobalSearchCategory, T> =>
    Object.fromEntries(GLOBAL_SEARCH_CATEGORIES.map((c) => [c, value()])) as Record<GlobalSearchCategory, T>;

export const emptySearchResults = (): GlobalSearchResults => perCategory(() => []);
export const emptySearchTotals = (): GlobalSearchTotals => perCategory(() => 0);
export const emptySearchMore = (): GlobalSearchMore => perCategory(() => false);

/** The modules a response searched, in the admin's order (every module in built-in order for an older response). */
export const searchedModules = (response: Pick<GlobalSearchResponse, 'modules'> | undefined): readonly GlobalSearchCategory[] =>
    response?.modules ?? GLOBAL_SEARCH_CATEGORIES;

export interface SearchCrmOptions {
    /** Matches per category (max 50); without it each module shows its own number of suggestions (Admin › Global Search). */
    limit?: number;
    /** Search one module only. */
    category?: GlobalSearchCategory;
    /** 1-based page within `category`. */
    page?: number;
    /** Also count the matches per category (capped, see `GlobalSearchResponse.more`). */
    totals?: boolean;
    /** Also return every matching id per category (no display rows). */
    ids?: boolean;
    /**
     * Typed digits needed before phone / account / other numbers match by any part of them (1-3). The API default
     * of 3 suits the navbar suggestions; the results page passes 1 so even a single digit finds numbers.
     */
    minDigits?: number;
}

/** Same budget as apiClient's default timeout, which it skips when the caller passes a signal of its own. */
const SEARCH_TIMEOUT_MS = 30_000;

/** The caller's cancel signal (React Query aborts superseded searches) combined with a request timeout. */
function withTimeout(signal?: AbortSignal): AbortSignal | undefined {
    if (!signal || typeof AbortSignal.any !== 'function' || typeof AbortSignal.timeout !== 'function') return signal;
    return AbortSignal.any([signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]);
}

/**
 * GET /api/search: matches the modules and fields Admin › Global Search switches on (record numbers, names, emails,
 * phone numbers, GST Number, PAN, bank account numbers, custom fields…), hrefs included. Pass React Query's `signal` so a search superseded by further typing is
 * cancelled instead of finishing in the background.
 */
export async function searchCrm(rawQuery: string, options: SearchCrmOptions = {}, signal?: AbortSignal): Promise<GlobalSearchResponse> {
    const q = rawQuery.trim();
    if (!q) return { results: emptySearchResults(), ...(options.totals ? { totals: emptySearchTotals(), more: emptySearchMore() } : {}) };
    const { limit, category, page, totals, ids, minDigits } = options;
    const res = await apiClient.get<ApiResponse<GlobalSearchResponse>>('/api/search', {
        params: { q, limit, category, page, totals: totals || undefined, ids: ids || undefined, minDigits },
        signal: withTimeout(signal),
    });
    return res.data;
}

/**
 * POST /api/search/records: the list rows (the module's list API shape) of matched records, in `ids` order. Only the
 * records the user may open (row-level access): others are left out, so there can be fewer rows than ids.
 */
export async function fetchSearchRecords<T extends { id: string }>(
    category: GlobalSearchCategory,
    ids: string[],
    signal?: AbortSignal
): Promise<T[]> {
    if (ids.length === 0) return [];
    const res = await apiClient.post<ApiResponse<T[]>>('/api/search/records', { module: category, ids }, { signal: withTimeout(signal) });
    return res.data;
}

/** GET /api/search/settings: the modules and fields the search box searches for the signed-in user. */
export async function fetchSearchSummary(): Promise<GlobalSearchSummary> {
    return (await apiClient.get<ApiResponse<GlobalSearchSummary>>('/api/search/settings')).data;
}

/** GET /api/admin/global-search/catalog: what Admin › Global Search picks from (Customization admin area). */
export async function fetchGlobalSearchCatalog(): Promise<GlobalSearchCatalog> {
    return (await apiClient.get<ApiResponse<GlobalSearchCatalog>>('/api/admin/global-search/catalog')).data;
}

/** Link to the full results page. */
export const searchPageHref = (query: string, category?: GlobalSearchCategory) => {
    const params = new URLSearchParams({ q: query.trim() });
    if (category) params.set('module', category);
    return `/search?${params.toString()}`;
};
