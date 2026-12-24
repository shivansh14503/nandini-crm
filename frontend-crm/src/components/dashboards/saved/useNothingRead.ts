import { useCallback, useSyncExternalStore } from 'react';
import { hashKey, notifyManager, useQueryClient } from '@tanstack/react-query';
import { useDashboards } from '@/hooks/queries/useDashboards';
import type { DashboardFilters, WidgetDto } from '@/types/dashboard.types';
import { readsOf } from './dashlet/asks';

/** Not one of the numbers of a board could be read, and none of them is on screen from before: that is said once, instead of by every card. */
export function useNothingRead(widgets: readonly WidgetDto[], page: DashboardFilters | null): { failure: unknown; retry: () => void } {
    const queryClient = useQueryClient();
    const cache = queryClient.getQueryCache();
    const team = Boolean(useDashboards().data?.screens.some(({ key }) => key === 'team'));
    const keys = widgets.flatMap((widget) => readsOf(widget, page, team));
    const reads = () => [...new Set(keys.map((key) => hashKey(key)))].map((hash) => cache.get(hash)?.state);
    const failed = useSyncExternalStore(
        useCallback((changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed)), [cache]),
        () => {
            // A single card says it itself.
            if (widgets.length < 2) return false;
            const states = reads();
            return states.length > 0 && states.every((state) => state?.status === 'error' && state.data === undefined);
        },
        () => false,
    );
    return {
        failure: failed ? reads()[0]?.error : null,
        retry: () => keys.forEach((queryKey) => void queryClient.refetchQueries({ queryKey, exact: true })),
    };
}
