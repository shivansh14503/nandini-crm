import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { keepPreviousData, notifyManager, useInfiniteQuery, useQuery, useQueryClient, type QueryCache } from '@tanstack/react-query';
import { dashboardService, type RecordsInput } from '@/services/dashboard.service';
import type { ScreenInput } from '@/types/dashboard.types';
import type { ScreenKey, ScreenDtos } from '@/types/dashboardScreens.types';
import { askFresh, DASHBOARD_LIVE, isDashboardLive, readFresh, RECORDS_KEY, SCREEN_KEY } from './dashboardKeys';

/** What the built-in tabs of the Dashboard page count, and the records behind their numbers. */

export const screenKey = (key: ScreenKey, input: ScreenInput | null) => [...SCREEN_KEY, key, input] as const;

/**
 * What a built-in tab counts for the people, days and conditions asked for: everything on a board that asks the same shares
 * the one answer. Null: nothing to read yet. The numbers on screen stay (`isPlaceholderData`: dim them) while others are
 * read; an answer to an older pick is never shown over a newer one.
 */
export function useScreen<K extends ScreenKey>(key: K, input: ScreenInput | null) {
    return useQuery<ScreenDtos[K]>({
        queryKey: screenKey(key, input),
        queryFn: ({ signal, queryKey }) => readFresh(queryKey, (fresh) => dashboardService.screen(key, input!, { signal, fresh })),
        enabled: input !== null,
        retry: 1,
        placeholderData: keepPreviousData,
        ...DASHBOARD_LIVE,
    });
}

/** The records a number counts, page after page. Null: the panel is closed. */
export function useRecordsBehind(input: RecordsInput | null) {
    return useInfiniteQuery({
        queryKey: [...RECORDS_KEY, input],
        queryFn: ({ pageParam, signal }) => dashboardService.records({ ...input!, page: pageParam }, signal),
        initialPageParam: 1,
        getNextPageParam: (last) => (last.page * last.limit < last.count ? last.page + 1 : undefined),
        enabled: input !== null,
        retry: 1,
        staleTime: 30_000,
        refetchOnWindowFocus: true,
    });
}

export interface DashboardPulse {
    /** Something on the page is being read. */
    reading: boolean;
    /** When the oldest number on the page was read (ms); 0 before the first one. */
    readAt: number;
    /** Something couldn't be read the last time, or waits for the network. */
    failed: boolean;
    /** Numbers of `readAt` are still shown because reading them again failed. */
    old: boolean;
}

/** How fresh what is on the page is, as text: the same as long as nothing changed. */
function pulseOf(cache: QueryCache): string {
    const read = cache.findAll({ predicate: isDashboardLive, type: 'active' });
    const shown = read.filter(({ state }) => state.data !== undefined);
    const reading = read.some(({ state }) => state.fetchStatus === 'fetching');
    const broke = ({ state }: (typeof read)[number]) => state.status === 'error' || state.fetchStatus === 'paused';
    const pulse: DashboardPulse = { reading, readAt: shown.length ? Math.min(...shown.map(({ state }) => state.dataUpdatedAt)) : 0, failed: !reading && read.some(broke), old: !reading && shown.some(broke) };
    return JSON.stringify(pulse);
}
const UNREAD = JSON.stringify({ reading: false, readAt: 0, failed: false, old: false } satisfies DashboardPulse);

/** How fresh what the page shows is. It follows the cache itself: a screen opened from it wasn't read just now. */
export function useDashboardPulse(): DashboardPulse {
    const cache = useQueryClient().getQueryCache();
    const pulse = useSyncExternalStore(
        useCallback((changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed)), [cache]),
        () => pulseOf(cache),
        () => UNREAD,
    );
    return useMemo(() => JSON.parse(pulse) as DashboardPulse, [pulse]);
}

/** Reads what the page shows again: after an action on a row, or a record closed that may have been changed. */
export function useRefreshDashboard(): () => void {
    const queryClient = useQueryClient();
    return () => void queryClient.invalidateQueries({ predicate: isDashboardLive });
}

/** What the "Refresh now" of the page does: everything on it is counted again, also what the server has kept. */
export function useRefreshNow(): () => void {
    const queryClient = useQueryClient();
    return () => {
        for (const { queryKey } of queryClient.getQueryCache().findAll({ predicate: isDashboardLive, type: 'active' })) askFresh(queryKey);
        void queryClient.invalidateQueries({ predicate: isDashboardLive });
    };
}
