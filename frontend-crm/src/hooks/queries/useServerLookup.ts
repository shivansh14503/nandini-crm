import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FilterCriteria } from '@/components/common/TableFilter/types';
import type { LookupQueryState, LookupServerSource } from '@/components/common/lookup/GenericLookupModal';
import type { LookupServerSpec } from '@/components/common/lookup/lookupConfigs';
import type { ListQuery } from '@/services/listQuery.service';
import type { LookupFilterField, LookupFilterValues } from '@/types/lookup.types';
import { listEngineApi, listEngineListsKey, type ListEngineModule, type ListEngineRow } from './listEngine';
import { useRecordPickerSettings } from './useRecordPickerSettings';

type Criteria = Pick<FilterCriteria, 'conditions'> | null | undefined;

const NO_ROWS: never[] = [];

export interface ServerLookupModalOptions<M extends ListEngineModule, T> {
    /** The popup is open (nothing loads while it is closed). */
    open: boolean;
    /** The preset's `serverSpec` (filters → criteria, fixed pill). */
    spec: LookupServerSpec | undefined;
    /** The popup's filter fields: their defaults tell a search from an untouched popup. */
    filterFields?: LookupFilterField[];
    /** The popup's locked filters (always applied; they bound the record count beside the title). */
    lockedFilterValues?: LookupFilterValues;
    /** Extra criteria always applied (e.g. a caller's own narrowing), merged over the filters'. */
    extraCriteria?: Criteria;
    /** Reshapes each row for the popup's columns (e.g. a contact's `organizationCustomerType` as `customerType`). */
    mapRow?: (row: ListEngineRow<M>) => T;
    /**
     * While closed, keep the popup's opening rows loaded and up to date, so it opens straight on them. For a picker whose
     * scope follows the form (the Product Catalog of a record's Product Category, CRM-180).
     */
    prefetch?: boolean;
    /**
     * The form narrowed the picker with one of its own values (the contact picker locked to the form's organization):
     * it opens on its top N matches straight away, as after a
     * Search, instead of recently viewed (CRM-538). Fixed scopes (Left Job = No, Partner, Closed Won) don't count.
     */
    autoSearch?: boolean;
    /**
     * List every record the picker's filters keep, with no recently viewed records and no top-N limit (the Product
     * Catalog of a record's Product Category: all of its products). Search narrows the full list.
     */
    showAll?: boolean;
}

/** The most rows `/lookup` returns per call (the server's page size cap). */
const LOOKUP_PAGE_SIZE = 100;

/** Whether a picker's query is untouched: nothing typed in Search and every filter at its default or locked value. */
export function isBlankLookupQuery(state: LookupQueryState, filterFields: readonly LookupFilterField[], locked?: LookupFilterValues): boolean {
    if (state.search.trim()) return false;
    return filterFields.every((f) => (state.filters[f.key] ?? '').trim() === (locked?.[f.key] ?? f.defaultValue ?? '').trim());
}

/**
 * Everything GenericLookupModal's server mode needs, from a preset's `serverSpec` (search first, CRM-496): a picker
 * never lists the whole module.
 *
 * - Untouched (nothing typed, filters at their defaults): the user's recently viewed records of the module that the
 *   picker's locked filters and pill keep (`POST /<module>/lookup/recent`), or nothing while the admin turns Recently
 *   viewed off (Admin › Customization › Record Pickers).
 * - A search (Search / Enter with text or a filter, or a popup that opens with a filter filled or `autoSearch`): its top N matches (`POST /<module>/lookup`, `limit` = the admin's
 *   Records shown), best label matches first, with `total` for the "refine your search" note.
 *
 * Under the module's `lists()` key, so its writes refresh them.
 *
 * ```tsx
 * const server = useServerLookupModal('organizations', { open, spec: preset.serverSpec, filterFields: preset.filterFields, lockedFilterValues });
 * <GenericLookupModal {...preset} open={open} server={server} … />
 * ```
 */
export function useServerLookupModal<M extends ListEngineModule, T = ListEngineRow<M>>(
    module: M,
    { open, spec, filterFields = [], lockedFilterValues, extraCriteria, mapRow, prefetch = false, autoSearch = false, showAll = false }: ServerLookupModalOptions<M, T>
): LookupServerSource<T> {
    const api = listEngineApi(module);
    const listsKey = listEngineListsKey(module);
    const settings = useRecordPickerSettings();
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
    // The query the popup opens with (GenericLookupModal's defaults): with `prefetch`, loaded while closed and until the
    // popup sends its own, under the same key, so opening finds its rows.
    const openingState = useMemo<LookupQueryState | null>(
        () => (prefetch ? { search: '', filters: { ...Object.fromEntries(filterFields.map((f) => [f.key, f.defaultValue ?? ''])), ...lockedFilterValues } } : null),
        [prefetch, filterFields, lockedFilterValues]
    );
    const current = state ?? openingState;
    const active = (open || prefetch) && current !== null && Boolean(spec);
    // A field filled when the popup opens (a value carried over from the form, text typed in the field) is a search too.
    const blank = !autoSearch && !showAll && (current ? isBlankLookupQuery(current, filterFields, lockedFilterValues) : true);
    const { showRecent, resultLimit } = settings.data;
    const criteria = current && spec ? merge(spec.toCriteria(current.filters)) : null;
    const pill = spec?.pill;

    const recentBody = { criteria: criteria ?? undefined, pill };
    const recent = useQuery({
        queryKey: [...listsKey, 'lookup-recent', recentBody, { showRecent, resultLimit }] as const,
        queryFn: () => api.lookupRecent(recentBody),
        enabled: active && blank && showRecent && settings.isFetched,
    });

    const searchBody: ListQuery = {
        page: 1,
        limit: showAll ? LOOKUP_PAGE_SIZE : resultLimit,
        search: current?.search.trim() || undefined,
        criteria: criteria ?? undefined,
        pill,
    };
    const search = useQuery({
        queryKey: [...listsKey, showAll ? 'lookup-all' : 'lookup', searchBody] as const,
        queryFn: async () => {
            const first = await api.lookup(searchBody);
            if (!showAll) return first;
            // Every page of the matches, so the picker lists them all.
            const data = [...first.data];
            for (let page = 2; data.length < first.total; page += 1) {
                const next = await api.lookup({ ...searchBody, page });
                if (!next.data.length) break;
                data.push(...next.data);
            }
            return { ...first, data };
        },
        enabled: active && !blank && (showAll || settings.isFetched),
    });

    // Every record the picker can offer (its locked filters only): the count beside the title (one row read).
    const countBody: ListQuery = { page: 1, limit: 1, criteria: (spec ? merge(spec.toCriteria(baseFilters)) : null) ?? undefined, pill };
    const count = useQuery({
        queryKey: [...listsKey, 'lookup-count', countBody] as const,
        queryFn: () => api.lookup(countBody),
        enabled: open && Boolean(spec),
    });

    const source = blank ? recent : search;
    const raw = (active && (blank ? showRecent : true) ? source.data?.data : undefined) ?? (NO_ROWS as ListEngineRow<M>[]);
    const rows = useMemo(() => (mapRow ? raw.map(mapRow) : (raw as unknown as T[])), [raw, mapRow]);
    const onPicked = useCallback((id: string) => void api.lookupPicked(id).catch(() => undefined), [api]);

    return {
        rows,
        total: source.data?.total ?? 0,
        recordCount: count.data?.total,
        mode: showAll ? 'all' : blank ? 'recent' : 'search',
        showRecent,
        resultLimit,
        // Until the popup's first query arrives and the settings are in, and while the current query loads.
        loading: (open && current === null) || (!showAll && settings.isPending) || (active && (blank ? showRecent : true) && source.isPending),
        onQueryChange: setState,
        onPicked,
    };
}
