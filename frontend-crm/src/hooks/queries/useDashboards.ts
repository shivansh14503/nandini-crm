import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dashboardService } from '@/services/dashboard.service';
import type { DashboardDto, DashboardUpdateInput, WidgetSource, WidgetView } from '@/types/dashboard.types';

/** The Dashboard page (RPT-01, Jira CRM-322). */

const DASHBOARDS_KEY = ['dashboards'] as const;
const dashboardKey = (id: string | null) => [...DASHBOARDS_KEY, 'one', id ?? 'home'] as const;

/** The dashboards the user sees (theirs, their role's, the starter) and the one the page opens on. */
export function useDashboards() {
    return useQuery({ queryKey: [...DASHBOARDS_KEY, 'list'], queryFn: () => dashboardService.list(), staleTime: 30_000 });
}

/** One dashboard; null id = the user's home dashboard. */
export function useDashboard(id: string | null, enabled = true) {
    return useQuery({ queryKey: dashboardKey(id), queryFn: () => (id ? dashboardService.get(id) : dashboardService.home()), enabled, staleTime: 30_000 });
}

/** One widget's report, run as the user (the server reuses a result for up to two minutes). */
export function useWidgetRun(source: WidgetSource, view: WidgetView, enabled: boolean) {
    return useQuery({
        queryKey: ['dashboard-widget', source.kind, source.reportId, view],
        queryFn: ({ signal }) => dashboardService.runWidget({ source, view }, signal),
        enabled,
        staleTime: 60_000,
        retry: false,
    });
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
