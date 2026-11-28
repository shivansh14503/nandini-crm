import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import type { ListQuery, ListQueryApi, ListSummaryQuery } from '@/services/listQuery.service';

/**
 * One page of a server-side list (filters, pill, card, search and sort run in SQL). Keeps the previous page on
 * screen while the next one loads. Keyed under the module's `list` key, so every write of that module refreshes it.
 */
export function useServerListPage<T, P extends string, B extends string>(
    listsKey: QueryKey,
    api: ListQueryApi<T, P, B>,
    body: ListQuery<P, B>,
    options: { enabled?: boolean } = {}
) {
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
