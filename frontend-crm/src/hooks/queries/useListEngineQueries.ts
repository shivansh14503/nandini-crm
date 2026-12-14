import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ListSummaryQuery } from '@/services/listQuery.service';
import { listEngineApi, listEngineListsKey, type ListEngineModule, type ListEngineRow } from './listEngine';

const NO_ROWS: never[] = [];

/**
 * The list rows of these records (`POST /api/<module>/rows`), in the order of `ids`, with the list's derived fields
 * (quote flags, location, usage…). Only live records the user may open (even with the module's list hidden, CRM-494): unknown and hidden ids are left out. Keyed by
 * the sorted ids under `queryKeys.<module>.lists()`, so the module's writes refresh it. Nothing is asked for an
 * empty list.
 *
 * ```ts
 * const { rows, byId } = useRecordsByIds('opportunities', lineItemOpportunityIds);
 * ```
 */
export function useRecordsByIds<M extends ListEngineModule>(module: M, ids: readonly (string | null | undefined)[] | undefined, options: { enabled?: boolean } = {}) {
    const unique = useMemo(() => [...new Set((ids ?? []).filter((id): id is string => Boolean(id)))], [ids]);
    const sortedKey = useMemo(() => [...unique].sort(), [unique]);
    const query = useQuery({
        queryKey: [...listEngineListsKey(module), 'rows', sortedKey] as const,
        queryFn: ({ signal }) => listEngineApi(module).rows(sortedKey, signal),
        enabled: (options.enabled ?? true) && sortedKey.length > 0,
        placeholderData: keepPreviousData,
    });
    const byId = useMemo(() => new Map((query.data ?? []).map((r) => [(r as { id: string }).id, r] as const)), [query.data]);
    // In the caller's order (the cache is keyed by the sorted ids).
    const rows = useMemo(
        () => (query.data ? unique.map((id) => byId.get(id)).filter((r): r is ListEngineRow<M> => r !== undefined) : (NO_ROWS as ListEngineRow<M>[])),
        [query.data, unique, byId]
    );
    return { rows, byId: byId as ReadonlyMap<string, ListEngineRow<M>>, isLoading: query.isPending && sortedKey.length > 0 && (options.enabled ?? true), isFetching: query.isFetching, error: query.error };
}

/**
 * Pill and card counts of any module's list (`POST /api/<module>/summary`), for screens other than the list itself
 * (e.g. Admin › List Scorecards' preview): same body and key as the list screen's own summary, so they share the cache.
 *
 * ```ts
 * const { data } = useModuleListSummary(module, { groupBy: scorecard.field.fieldKey, sumBy: scorecardSumBy(scorecard, module) });
 * ```
 */
export function useModuleListSummary<M extends ListEngineModule>(
    module: M,
    body: ListSummaryQuery | null | undefined,
    options: {
        enabled?: boolean;
        /**
         * For a form's record picker (`POST /api/<module>/lookup/summary`): counts the records the user may open, so
         * it works when the role hides the module's list (View None, CRM-494).
         */
        lookup?: boolean;
    } = {}
) {
    const lookup = options.lookup ?? false;
    return useQuery({
        queryKey: [...listEngineListsKey(module), lookup ? 'lookup-summary' : 'summary', body ?? null] as const,
        queryFn: () => (lookup ? listEngineApi(module).lookupSummary(body!) : listEngineApi(module).summary(body!)),
        enabled: (options.enabled ?? true) && Boolean(body?.groupBy),
        placeholderData: keepPreviousData,
    });
}
