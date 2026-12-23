import { keepPreviousData, useInfiniteQuery, useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { dashboardService, type RecordsInput, type ScreenInput } from '@/services/dashboard.service';
import type { ScreenKey, ScreenDtos } from '@/types/dashboardScreens.types';
import { DASHBOARD_LIVE, isDashboardLive, RECORDS_KEY, SCREEN_KEY } from './dashboardKeys';

/** The fixed screens of the Dashboard page and the records behind their numbers. */

/**
 * What a screen shows for the page's people and period. Null: nothing to read yet. The numbers on screen stay
 * (`isPlaceholderData`: dim them) while others are read; an answer to an older pick is never shown over a newer one.
 */
export function useScreen<K extends ScreenKey>(key: K, input: ScreenInput | null) {
    return useQuery<ScreenDtos[K]>({
        queryKey: [...SCREEN_KEY, key, input],
        queryFn: ({ signal }) => dashboardService.screen(key, input!, signal),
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
    });
}

export interface DashboardPulse {
    /** Something on the page is being read. */
    reading: boolean;
    /** When the oldest number on the page was read (ms); 0 before the first one. */
    readAt: number;
    /** The numbers of that moment are still shown because reading them again failed. */
    failed: boolean;
}

/** How fresh what the page shows is. */
export function useDashboardPulse(): DashboardPulse {
    const queryClient = useQueryClient();
    // Every start and end of a read renders the caller again, so what is taken from the cache below is current.
    const reading = useIsFetching({ predicate: isDashboardLive }) > 0;
    const shown = queryClient
        .getQueryCache()
        .findAll({ predicate: isDashboardLive, type: 'active' })
        .filter(({ state }) => state.data !== undefined);
    return {
        reading,
        readAt: shown.length ? Math.min(...shown.map(({ state }) => state.dataUpdatedAt)) : 0,
        failed: !reading && shown.some(({ state }) => state.status === 'error'),
    };
}

/** Reads what the page shows again: after an action on a row, or a record closed that may have been changed. */
export function useRefreshDashboard(): () => void {
    const queryClient = useQueryClient();
    return () => void queryClient.invalidateQueries({ predicate: isDashboardLive });
}
