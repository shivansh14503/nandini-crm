import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dashboardService } from '@/services/dashboard.service';
import { reportService } from '@/services/report.service';
import { sourceKey, type DashboardDto, type DashboardUpdateInput, type GoalTargetInput, type PeopleChoice, type Widget, type WidgetRunInput } from '@/types/dashboard.types';
import type { ReportCatalog, ReportModule } from '@/types/report.types';
import { ATTENTION_KEY, DASHBOARD_LIVE, DASHBOARD_REFRESH_MS, RECENT_KEY, SCREEN_KEY, WIDGET_RUN_KEY } from './dashboardKeys';

/** The saved dashboards of the Dashboard page and what their widgets show (RPT-01, Jira CRM-322). The fixed screens are read in useDashboardScreens.ts. */

const DASHBOARDS_KEY = ['dashboards'] as const;
const GOAL_TARGETS_KEY = ['dashboard-goal-targets'] as const;
/** How often a wall screen reads the dashboard itself (its widgets and their places) again. */
const DEFINITION_REFRESH_MS = 5 * DASHBOARD_REFRESH_MS;
const dashboardKey = (id: string | null) => [...DASHBOARDS_KEY, 'one', id] as const;
/** What couldn't be read is tried again by itself this often: nobody stands at a wall screen to press Retry. */
const RETRY_MS = 60_000;

/** The screens and dashboards the user can open, and the one the page opens on. */
export function useDashboards() {
    return useQuery({
        queryKey: [...DASHBOARDS_KEY, 'list'],
        queryFn: () => dashboardService.list(),
        staleTime: 30_000,
        refetchInterval: ({ state }) => (state.status === 'error' ? RETRY_MS : false),
    });
}

/**
 * A saved dashboard. Null: the page shows one of the fixed screens. `keepFresh`: it is read again now and then (a wall
 * screen in TV mode picks up a change to its widgets without a reload).
 */
export function useSavedDashboard(id: string | null, keepFresh = false) {
    return useQuery({
        queryKey: dashboardKey(id),
        queryFn: () => dashboardService.get(id!),
        enabled: id !== null,
        staleTime: 30_000,
        refetchInterval: ({ state }) => (state.status === 'error' ? RETRY_MS : keepFresh && DEFINITION_REFRESH_MS),
    });
}

/** The panels the user may add to a dashboard. */
export function useWidgetLibrary(enabled = true) {
    return useQuery({ queryKey: [...DASHBOARDS_KEY, 'library'], queryFn: () => dashboardService.library(), enabled, staleTime: 5 * 60_000 });
}

/** Who the user can narrow the page to: their team, or anyone for an admin. */
export function useDashboardPeople() {
    return useQuery({ queryKey: [...DASHBOARDS_KEY, 'people'], queryFn: () => dashboardService.people(), staleTime: 5 * 60_000 });
}

const DATE_TYPES = new Set(['date', 'datetime']);
const dateFieldsOf = (catalog: ReportCatalog) => catalog.groupBy.filter((option) => !option.link && DATE_TYPES.has(option.type)).map(({ key, label }) => ({ key, label }));

/** The date fields of a module's own records a widget's period can go by (the dates its reports can group by). Null: none to read. */
export function usePeriodFields(module: ReportModule | null) {
    return useQuery({
        // The report builder's catalog of the module, read once for both.
        queryKey: ['report-catalog', module, []],
        queryFn: () => reportService.catalog(module!),
        enabled: module !== null,
        staleTime: 60_000,
        select: dateFieldsOf,
    });
}

/**
 * One widget's report, run as the user for the page's people and period (the server reuses a result for up to two
 * minutes). Null: nothing to run (yet). The result on screen stays while another period or person is being read.
 */
export function useWidgetRun(input: WidgetRunInput | null) {
    return useQuery({
        queryKey: [...WIDGET_RUN_KEY, input],
        queryFn: ({ signal }) => dashboardService.runWidget(input!, signal),
        enabled: input !== null,
        retry: false,
        // Only the same widget's own earlier result: a widget pointed at another report starts empty.
        placeholderData: (previous, query) => {
            const before = query?.queryKey[WIDGET_RUN_KEY.length] as WidgetRunInput | null | undefined;
            return before && input && before.view === input.view && sourceKey(before.source) === sourceKey(input.source) ? previous : undefined;
        },
        ...DASHBOARD_LIVE,
    });
}

/** The records the user opened last, across modules: the "Recently opened" widget. */
export function useRecentlyOpened() {
    return useQuery({ queryKey: RECENT_KEY, queryFn: ({ signal }) => dashboardService.recent(signal), ...DASHBOARD_LIVE });
}

/** The Needs attention widget for the page's people. Null: nothing to read yet. */
export function useAttention(people: PeopleChoice | null) {
    return useQuery({
        queryKey: [...ATTENTION_KEY, people],
        queryFn: ({ signal }) => dashboardService.attention(people!, signal),
        enabled: people !== null,
        retry: false,
        placeholderData: (previous) => previous,
        ...DASHBOARD_LIVE,
    });
}

/** The people whose goals the user may set, with this month's goals: read while the Set goals dialog is open. */
export function useGoalTargets(enabled: boolean) {
    return useQuery({ queryKey: GOAL_TARGETS_KEY, queryFn: () => dashboardService.goalTargets(), enabled, staleTime: 0, gcTime: 0 });
}

/** Sets goals from this month on; whatever shows a goal is read again. */
export function useSaveGoalTargets() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (goals: GoalTargetInput[]) => dashboardService.saveGoalTargets(goals),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: SCREEN_KEY }),
    });
}

export function useDashboardMutations() {
    const queryClient = useQueryClient();
    const refresh = (saved?: DashboardDto) => {
        if (saved) queryClient.setQueryData(dashboardKey(saved.id), saved);
        // The list and any other open copy may show it.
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
        saveLayout: useMutation({ mutationFn: ({ id, widgets }: { id: string; widgets: Widget[] }) => dashboardService.saveLayout(id, widgets), onSuccess: refresh }),
        resetLayout: useMutation({ mutationFn: (id: string) => dashboardService.resetLayout(id), onSuccess: refresh }),
    };
}
