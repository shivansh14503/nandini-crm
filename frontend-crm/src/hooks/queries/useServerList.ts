import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import type { ListQuery, ListQueryApi, ListSummaryQuery } from '@/services/listQuery.service';

interface ServerListOptions {
    enabled?: boolean;
    /** Asks again this often while the tab is in front: for a list whose pills go by the time of day. */
    refetchInterval?: number;
}

/**
 * One page of a server-side list (filters, pill, card, search and sort run in SQL). Keeps the previous page on
 * screen while the next one loads (paging, search, sort, pills, filters). Keyed under the module's `list` key, so
 * every write of that module refreshes it.
 *
 * A change of page size is the exception: the list shows its loading skeleton instead (`isPending`). The list opens
 * at 10 rows and, once the first answer gives the count, grows to the size that fits every record
 * (useAutoPageSize); keeping the 10-row page on screen meanwhile flashed a few records before the full page (CRM-174).
 */
export function useServerListPage<T, P extends string, B extends string>(
    listsKey: QueryKey,
    api: ListQueryApi<T, P, B>,
    body: ListQuery<P, B>,
    options: ServerListOptions = {}
) {
    return useQuery({
        queryKey: [...listsKey, 'query', body] as const,
        queryFn: () => api.query(body),
        placeholderData: (previous, previousQuery) => (previous && limitOf(previousQuery?.queryKey) === body.limit ? previous : undefined),
        enabled: options.enabled ?? true,
        refetchInterval: options.refetchInterval,
    });
}

/** The page size a previous page query asked for (its body is the key's last part). */
function limitOf(key: QueryKey | undefined): number | undefined {
    const body = key?.[key.length - 1];
    return body && typeof body === 'object' && 'limit' in body ? (body as { limit?: number }).limit : undefined;
}

/** Pill and card counts of a server-side list. */
export function useServerListSummary<T, P extends string, B extends string>(
    listsKey: QueryKey,
    api: ListQueryApi<T, P, B>,
    body: ListSummaryQuery<P>,
    options: ServerListOptions = {}
) {
    return useQuery({
        queryKey: [...listsKey, 'summary', body] as const,
        queryFn: () => api.summary(body),
        placeholderData: keepPreviousData,
        enabled: options.enabled ?? true,
        refetchInterval: options.refetchInterval,
    });
}
