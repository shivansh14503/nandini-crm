import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
    emptySearchResults,
    fetchGlobalSearchCatalog,
    fetchSearchSummary,
    searchCrm,
    searchedModules,
    type GlobalSearchCategory,
    type GlobalSearchMore,
    type GlobalSearchResponse,
    type GlobalSearchResults,
    type GlobalSearchTotals,
    type SearchCrmOptions,
} from '@/services/globalSearch.service';

/** Every global search query starts with this key; CRM record writes refresh them (crmSyncInvalidation). */
export const GLOBAL_SEARCH_QUERY_KEY = ['globalSearch'] as const;

/** What the search box searches for the user (Admin › Global Search); saving the settings refreshes it. */
export const GLOBAL_SEARCH_SUMMARY_KEY = ['globalSearchSummary'] as const;

/** The modules and fields the search box searches for the signed-in user (the results page's empty state). */
export function useGlobalSearchSummary() {
    return useQuery({ queryKey: GLOBAL_SEARCH_SUMMARY_KEY, queryFn: fetchSearchSummary, staleTime: 5 * 60_000 });
}

/** What Admin › Global Search picks from: each module's fields with their Form Builder labels, and its custom fields. */
export function useGlobalSearchCatalog() {
    return useQuery({ queryKey: ['admin', 'globalSearchCatalog'], queryFn: fetchGlobalSearchCatalog, staleTime: 0 });
}

/** Global search results for a (debounced) query; previous results stay visible while the next query loads. */
export function useGlobalSearch(
    query: string,
    options: SearchCrmOptions = {}
): {
    /** The modules searched, in the admin's order (Admin › Global Search). */
    modules: readonly GlobalSearchCategory[];
    results: GlobalSearchResults;
    totals?: GlobalSearchTotals;
    more?: GlobalSearchMore;
    ids?: GlobalSearchResponse['ids'];
    isFetching: boolean;
    isLoading: boolean;
    isError: boolean;
} {
    const trimmed = query.trim();
    const { limit, category, page, totals, ids, minDigits } = options;
    const remote = useQuery({
        queryKey: [...GLOBAL_SEARCH_QUERY_KEY, trimmed.toLowerCase(), limit ?? 'suggestions', category ?? 'all', page ?? 1, Boolean(totals), Boolean(ids), minDigits ?? 3],
        // Using the signal lets React Query abort a search that further typing has superseded.
        queryFn: ({ signal }) => searchCrm(trimmed, { limit, category, page, totals, ids, minDigits }, signal),
        enabled: trimmed.length > 0,
        placeholderData: keepPreviousData,
        staleTime: 30 * 1000,
    });

    if (!trimmed) return { modules: searchedModules(undefined), results: emptySearchResults(), isFetching: false, isLoading: false, isError: false };
    return {
        modules: searchedModules(remote.data),
        results: remote.data?.results ?? emptySearchResults(),
        totals: remote.data?.totals,
        more: remote.data?.more,
        ids: remote.data?.ids,
        isFetching: remote.isFetching,
        isLoading: remote.isLoading,
        isError: remote.isError,
    };
}
