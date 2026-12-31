import { keepPreviousData, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { followsToday } from '@/components/common/TableFilter/applyFilter';
import type { ListQuery, ListQueryApi, ListSummaryQuery } from '@/services/listQuery.service';
import { useNewBusinessDay } from '@/utils/userAvailability';

/**
 * One page of a server-side list (filters, pill, card, search and sort run in SQL). Keeps the previous page on
 * screen while the next one loads (paging, page size, search, sort, pills, filters). Keyed under the module's `list`
 * key, so every write of that module refreshes it.
 *
 * A list opens at its final page size (`useListPageSize`), so its first request is the only one.
 *
 * On a page left open past midnight the page and its counts are asked for once more where they depend on the day:
 * `byDay` (a pill such as Follow-up Today), or a Filter condition such as This Week.
 */
export function useServerListPage<T, P extends string, B extends string>(
    listsKey: QueryKey,
    api: ListQueryApi<T, P, B>,
    body: ListQuery<P, B>,
    options: { enabled?: boolean; byDay?: boolean } = {}
) {
    const queryClient = useQueryClient();
    useNewBusinessDay(() => {
        if (options.enabled === false || !(options.byDay || followsToday(body.criteria))) return;
        void queryClient.invalidateQueries({ queryKey: listsKey });
    });
    return useQuery({
        queryKey: [...listsKey, 'query', body] as const,
        queryFn: () => api.query(body),
        placeholderData: keepPreviousData,
        enabled: options.enabled ?? true,
    });
}

/** Pill and card counts of a server-side list. */
export function useServerListSummary<T, P extends string, B extends string>(
    listsKey: QueryKey,
    api: ListQueryApi<T, P, B>,
    body: ListSummaryQuery<P>,
    options: { enabled?: boolean } = {}
) {
    return useQuery({
        queryKey: [...listsKey, 'summary', body] as const,
        queryFn: () => api.summary(body),
        placeholderData: keepPreviousData,
        enabled: options.enabled ?? true,
    });
}
