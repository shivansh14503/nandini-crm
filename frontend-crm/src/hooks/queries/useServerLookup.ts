import { useCallback, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { FilterCriteria } from '@/components/common/TableFilter/types';
import type { LookupQueryState, LookupServerSource } from '@/components/common/lookup/GenericLookupModal';
import type { LookupServerSpec } from '@/components/common/lookup/lookupConfigs';
import type { ListQuery } from '@/services/listQuery.service';
import type { LookupFilterField, LookupFilterValues } from '@/types/lookup.types';
import { keepPreviousWithinScope } from './keepPreviousWithinScope';
import { listEngineApi, listEngineListsKey, type ListEngineModule, type ListEngineRow } from './listEngine';

/** Rows a lookup popup loads per page. */
export const LOOKUP_PAGE_SIZE = 50;

type Criteria = Pick<FilterCriteria, 'conditions'> | null | undefined;

export interface ServerLookupRowsOptions {
    /** Filter dialog criteria of the current query (the picker's filters, locked ones included). */
    criteria?: Criteria;
    /** The list's search box text. */
    search?: string;
    /** Quick view pill always applied (e.g. `'active'` referrals). */
    pill?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    /**
     * Criteria of everything the picker can offer (its locked filters only): when given, `recordCount` is the
     * number of those records (one extra request of one row).
     */
    baseCriteria?: Criteria;
    enabled?: boolean;
    /** Rows per page (default 50). */
    limit?: number;
}

export interface ServerLookupRows<T> {
    rows: T[];
    /** Records the query matches. */
    total: number;
    /** Records the picker can offer (`baseCriteria`); undefined until counted or without `baseCriteria`. */
    recordCount: number | undefined;
    hasMore: boolean;
    /** Loads the next page (ignored while one is loading or when there is none). */
    loadMore: () => void;
    /** The first page of the current query is loading. */
    isLoading: boolean;
    isFetching: boolean;
    isFetchingNextPage: boolean;
}

const NO_ROWS: never[] = [];

/**
 * Pages of a module's records for a picker (`POST /api/<module>/lookup`, 50 rows a page): the server filters,
 * searches and sorts, so a lookup popup never downloads the whole table. It offers the records the user may open, so
 * a form's popup still lists them when the role hides the module's list (View None, CRM-494). Keyed under `queryKeys.<module>.lists()`, so the
 * module's writes refresh it. The previous query's rows stay on screen while the next one loads only when the
 * picker's scope (`baseCriteria` and `pill`) is unchanged: a search or filter change keeps them, a new scope (e.g.
 * another Product Category on the record) shows the loading state instead of the old scope's rows (CRM-180).
 */
export function useServerLookupRows<M extends ListEngineModule>(module: M, options: ServerLookupRowsOptions = {}): ServerLookupRows<ListEngineRow<M>> {
    const { criteria, search, pill, sortBy, sortOrder, baseCriteria, enabled = true, limit = LOOKUP_PAGE_SIZE } = options;
    const api = listEngineApi(module);
    const listsKey = listEngineListsKey(module);
    const body: Omit<ListQuery, 'page'> = {
        limit,
        search: search?.trim() || undefined,
        criteria: criteria && Object.keys(criteria.conditions).length ? { conditions: criteria.conditions } : undefined,
        pill: pill ?? undefined,
        sortBy,
        sortOrder,
    };
    const countBody: ListQuery = {
        page: 1,
        limit: 1,
        criteria: baseCriteria && Object.keys(baseCriteria.conditions).length ? { conditions: baseCriteria.conditions } : undefined,
        pill: pill ?? undefined,
    };
    // What the picker can offer at all: the last key element, so rows of another scope are never kept on screen.
    const scope = { criteria: countBody.criteria ?? null, pill: countBody.pill ?? null };
    const pages = useInfiniteQuery({
        queryKey: [...listsKey, 'lookup', body, scope] as const,
        queryFn: ({ pageParam }) => api.lookup({ ...body, page: pageParam }),
        initialPageParam: 1,
        getNextPageParam: (last, all) => (all.reduce((n, p) => n + p.data.length, 0) < last.total && last.data.length > 0 ? all.length + 1 : undefined),
        placeholderData: keepPreviousWithinScope(scope),
        enabled,
    });
    // The count is the scope itself: another scope's count is never shown.
    const count = useQuery({
        queryKey: [...listsKey, 'lookup-count', countBody] as const,
        queryFn: () => api.lookup(countBody),
        enabled: enabled && baseCriteria !== undefined,
    });

    const rows = useMemo(() => pages.data?.pages.flatMap((p) => p.data) ?? (NO_ROWS as ListEngineRow<M>[]), [pages.data]);
    const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
    const loadMore = useCallback(() => {
        if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

    return {
        rows,
        total: pages.data?.pages[0]?.total ?? 0,
        recordCount: count.data?.total,
        hasMore: Boolean(hasNextPage),
        loadMore,
        isLoading: pages.isPending && enabled,
        isFetching: pages.isFetching,
        isFetchingNextPage,
    };
}

export interface ServerLookupModalOptions<M extends ListEngineModule, T> {
    /** The popup is open (nothing loads while it is closed). */
    open: boolean;
    /** The preset's `serverSpec` (filters → criteria, fixed pill, column sort keys). */
    spec: LookupServerSpec | undefined;
    /** The popup's filter fields: blank values for the record count. */
    filterFields?: LookupFilterField[];
    /** The popup's locked filters (they bound the record count beside the title). */
    lockedFilterValues?: LookupFilterValues;
    /** Extra criteria always applied (e.g. a caller's own narrowing), merged over the filters'. */
    extraCriteria?: Criteria;
    /** Reshapes each row for the popup's columns (e.g. a contact's `organizationCustomerType` as `customerType`). */
    mapRow?: (row: ListEngineRow<M>) => T;
    /**
     * While closed, keep the popup's opening query (its first page) loaded and up to date, so it opens straight on its
     * rows. For a picker whose scope follows the form (the Product Catalog of a record's Product Category, CRM-180):
     * a new category's products load as soon as it is picked, not when the popup opens.
     */
    prefetch?: boolean;
}

/**
 * Everything GenericLookupModal's server mode needs, from a preset's `serverSpec`:
 *
 * ```tsx
 * const server = useServerLookupModal('organizations', { open, spec: preset.serverSpec, filterFields: preset.filterFields, lockedFilterValues });
 * <GenericLookupModal {...preset} open={open} server={server} … />
 * ```
 */
export function useServerLookupModal<M extends ListEngineModule, T = ListEngineRow<M>>(
    module: M,
    { open, spec, filterFields = [], lockedFilterValues, extraCriteria, mapRow, prefetch = false }: ServerLookupModalOptions<M, T>
): LookupServerSource<T> {
    const [state, setState] = useState<LookupQueryState | null>(null);
    // Each open starts again from the popup's own first query (reset while rendering the close, not in an effect).
    const [wasOpen, setWasOpen] = useState(open);
    if (wasOpen !== open) {
        setWasOpen(open);
        if (!open) setState(null);
    }

    const merge = useCallback(
        (criteria: Pick<FilterCriteria, 'conditions'> | undefined): Criteria => {
            const conditions = { ...criteria?.conditions, ...extraCriteria?.conditions };
            return Object.keys(conditions).length ? { conditions } : null;
        },
        [extraCriteria]
    );
    const baseFilters = useMemo(() => ({ ...Object.fromEntries(filterFields.map((f) => [f.key, ''])), ...lockedFilterValues }), [filterFields, lockedFilterValues]);
    // The query the popup opens with (GenericLookupModal's defaults: empty search, default filters, no sort): with
    // `prefetch`, loaded while closed and until the popup sends its own, under the same key, so opening finds its rows.
    const openingState = useMemo<LookupQueryState | null>(
        () =>
            prefetch
                ? { search: '', filters: { ...Object.fromEntries(filterFields.map((f) => [f.key, f.defaultValue ?? ''])), ...lockedFilterValues }, sort: null }
                : null,
        [prefetch, filterFields, lockedFilterValues]
    );
    const current = state ?? openingState;
    const criteria = current && spec ? merge(spec.toCriteria(current.filters)) : null;
    const baseCriteria = spec ? merge(spec.toCriteria(baseFilters)) : null;
    const sortKey = current?.sort ? (spec?.sortBy && current.sort.id in spec.sortBy ? spec.sortBy[current.sort.id] : current.sort.id) : undefined;

    const result = useServerLookupRows(module, {
        criteria,
        search: current?.search,
        pill: spec?.pill,
        sortBy: sortKey ?? undefined,
        sortOrder: sortKey ? current?.sort?.dir : undefined,
        baseCriteria,
        enabled: (open || prefetch) && current !== null && Boolean(spec),
    });
    const rows = useMemo(() => (mapRow ? result.rows.map(mapRow) : (result.rows as unknown as T[])), [result.rows, mapRow]);

    return {
        rows,
        total: result.total,
        recordCount: result.recordCount,
        hasMore: result.hasMore,
        // Until the popup's first query arrives, and while a query with no rows on screen yet loads.
        loading: (open && current === null) || result.isLoading || (result.isFetching && !result.isFetchingNextPage && rows.length === 0),
        onLoadMore: result.loadMore,
        onQueryChange: setState,
    };
}
