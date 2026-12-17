import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dashboardService } from '@/services/dashboard.service';
import type { DashboardDto, DashboardUpdateInput, ReportWidgetSource, WidgetView } from '@/types/dashboard.types';

/** The Dashboard page (RPT-01, Jira CRM-322; widget library and My Day, CRM-594). */

const DASHBOARDS_KEY = ['dashboards'] as const;
const WIDGET_RUN_KEY = ['dashboard-widget'] as const;
const MY_DAY_KEY = ['dashboard-my-day'] as const;
/**
 * The page refreshes itself: what is on screen is read again this often while the tab is in front (a tab in the
 * background waits until it is looked at again). The server's own cache lasts as long, so a refresh costs little.
 */
export const DASHBOARD_REFRESH_MS = 120_000;
const live = { staleTime: 60_000, refetchInterval: DASHBOARD_REFRESH_MS, refetchIntervalInBackground: false } as const;
const dashboardKey = (id: string | null) => [...DASHBOARDS_KEY, 'one', id ?? 'home'] as const;

/** The dashboards the user sees (theirs, their role's, the starter) and the one the page opens on. */
export function useDashboards() {
    return useQuery({ queryKey: [...DASHBOARDS_KEY, 'list'], queryFn: () => dashboardService.list(), staleTime: 30_000 });
}

/** One dashboard; null id = the user's home dashboard. */
export function useDashboard(id: string | null, enabled = true) {
    return useQuery({ queryKey: dashboardKey(id), queryFn: () => (id ? dashboardService.get(id) : dashboardService.home()), enabled, staleTime: 30_000 });
}

/** The built-in widgets the user may add to a dashboard. */
export function useWidgetLibrary(enabled = true) {
    return useQuery({ queryKey: [...DASHBOARDS_KEY, 'library'], queryFn: () => dashboardService.library(), enabled, staleTime: 5 * 60_000 });
}

/** One widget's report, run as the user (the server reuses a result for up to two minutes). Null source: nothing to run. */
export function useWidgetRun(source: ReportWidgetSource | null, view: WidgetView) {
    return useQuery({
        queryKey: [...WIDGET_RUN_KEY, source?.kind, source?.reportId, view],
        queryFn: ({ signal }) => dashboardService.runWidget({ source: source!, view }, signal),
        enabled: source !== null,
        retry: false,
        ...live,
    });
}

/** What waits for the user today: one read shared by the My Day strip and the "My work" widgets. */
export function useMyDay() {
    return useQuery({ queryKey: MY_DAY_KEY, queryFn: ({ signal }) => dashboardService.myDay(signal), ...live });
}

/** The Refresh button: reads everything on the page again now, and says while anything on it is being read. */
export function useDashboardRefresh(): { refresh: () => void; refreshing: boolean } {
    const queryClient = useQueryClient();
    const refreshing = useIsFetching({ queryKey: WIDGET_RUN_KEY }) + useIsFetching({ queryKey: MY_DAY_KEY }) > 0;
    const refresh = () => {
        void queryClient.invalidateQueries({ queryKey: WIDGET_RUN_KEY });
        void queryClient.invalidateQueries({ queryKey: MY_DAY_KEY });
    };
    return { refresh, refreshing };
}

export function useDashboardMutations() {
    const queryClient = useQueryClient();
    const refresh = (saved?: DashboardDto) => {
        if (saved) queryClient.setQueryData(dashboardKey(saved.id), saved);
        // The list, the home dashboard and any other open copy may all show it.
        return queryClient.invalidateQueries({ queryKey: DASHBOARDS_KEY });
    };
    return {
        create: useMutation({ mutationFn: dashboardService.create, onSuccess: refresh }),
        update: useMutation({ mutationFn: ({ id, ...input }: DashboardUpdateInput & { id: string }) => dashboardService.update(id, input), onSuccess: refresh }),
        remove: useMutation({
            mutationFn: (id: string) => dashboardService.remove(id),
            onSuccess: (_data, id) => {
                queryClient.removeQueries({ queryKey: dashboardKey(id) });
                return refresh();
            },
        }),
        setHome: useMutation({ mutationFn: (id: string | null) => dashboardService.setHome(id), onSuccess: () => refresh() }),
    };
}
