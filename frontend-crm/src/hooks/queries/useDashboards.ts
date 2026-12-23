import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dashboardService } from '@/services/dashboard.service';
import { reportService } from '@/services/report.service';
import { SCREEN_KEY } from './dashboardKeys';
import { ADMIN_SESSIONS_QUERY_KEY } from './useSessionsAdmin';
import { systemHealthKeys } from './useSystemHealth';
import { sourceKey, type DashboardDto, type DashboardFilters, type DashboardUpdateInput, type GoalProgressInput, type GoalTargetInput, type PeopleChoice, type TeamBoardInput, type Widget, type WidgetRunInput } from '@/types/dashboard.types';
import type { ReportCatalog, ReportModule } from '@/types/report.types';

/** The Dashboard page (RPT-01, Jira CRM-322; widget library and My Day, CRM-594; people and period, CRM-595; team and admin widgets, CRM-598; Pipeline, CRM-599; monthly goals, CRM-606; TV mode, CRM-609; Needs attention, billing and renewals, CRM-670). */

const DASHBOARDS_KEY = ['dashboards'] as const;
const WIDGET_RUN_KEY = ['dashboard-widget'] as const;
const MY_DAY_KEY = ['dashboard-my-day'] as const;
const TEAM_BOARD_KEY = ['dashboard-team-board'] as const;
const RECENT_KEY = ['dashboard-recent'] as const;
const PIPELINE_KEY = ['dashboard-pipeline'] as const;
const ATTENTION_KEY = ['dashboard-attention'] as const;
const BILLING_KEY = ['dashboard-billing'] as const;
const RENEWALS_KEY = ['dashboard-renewals'] as const;
const GOAL_PROGRESS_KEY = ['dashboard-goal-progress'] as const;
const GOAL_TARGETS_KEY = ['dashboard-goal-targets'] as const;
/** Everything a dashboard can show that is read live: the Refresh button reads these again (the admin widgets' reads included). */
const LIVE_KEYS: readonly (readonly string[])[] = [
    WIDGET_RUN_KEY,
    MY_DAY_KEY,
    TEAM_BOARD_KEY,
    RECENT_KEY,
    PIPELINE_KEY,
    ATTENTION_KEY,
    BILLING_KEY,
    RENEWALS_KEY,
    GOAL_PROGRESS_KEY,
    systemHealthKeys.diagnostics(),
    ADMIN_SESSIONS_QUERY_KEY,
];
/**
 * The page refreshes itself: what is on screen is read again this often while the tab is in front (a tab in the
 * background waits until it is looked at again). The server's own cache lasts as long, so a refresh costs little.
 */
export const DASHBOARD_REFRESH_MS = 120_000;
/** How often TV mode reads the dashboard itself (its widgets and their places) again. */
const DASHBOARD_DEFINITION_REFRESH_MS = 5 * DASHBOARD_REFRESH_MS;
const live = { staleTime: 60_000, refetchInterval: DASHBOARD_REFRESH_MS, refetchIntervalInBackground: false } as const;
const dashboardKey = (id: string | null) => [...DASHBOARDS_KEY, 'one', id ?? 'home'] as const;

/** The dashboards the user sees (theirs, their role's, the starter) and the one the page opens on. */
export function useDashboards() {
    return useQuery({ queryKey: [...DASHBOARDS_KEY, 'list'], queryFn: () => dashboardService.list(), staleTime: 30_000 });
}

/**
 * One dashboard; null id = the user's home dashboard. `keepFresh`: it is read again now and then (a wall screen in TV
 * mode picks up a change to its widgets without a reload).
 */
export function useDashboard(id: string | null, keepFresh = false) {
    return useQuery({
        queryKey: dashboardKey(id),
        queryFn: () => (id ? dashboardService.get(id) : dashboardService.home()),
        staleTime: 30_000,
        refetchInterval: keepFresh ? DASHBOARD_DEFINITION_REFRESH_MS : false,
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
        refetchInterval: keepFresh ? DASHBOARD_DEFINITION_REFRESH_MS : false,
    });
}

/** The built-in widgets the user may add to a dashboard. */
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
        ...live,
    });
}

/** What waits for the user today: one read shared by the My Day strip and the "My work" widgets. */
export function useMyDay() {
    return useQuery({ queryKey: MY_DAY_KEY, queryFn: ({ signal }) => dashboardService.myDay(signal), ...live });
}

/** The records the user opened last, across modules: the "Recently opened" widget. */
export function useRecentlyOpened() {
    return useQuery({ queryKey: RECENT_KEY, queryFn: ({ signal }) => dashboardService.recent(signal), ...live });
}

/**
 * A team widget's people side by side, for the page's people and period. Null: nothing to read yet. The board on
 * screen stays while another period or person is being read.
 */
export function useTeamBoard(input: TeamBoardInput | null) {
    return useQuery({
        queryKey: [...TEAM_BOARD_KEY, input],
        queryFn: ({ signal }) => dashboardService.teamBoard(input!, signal),
        enabled: input !== null,
        retry: false,
        placeholderData: (previous, query) => {
            const before = query?.queryKey[TEAM_BOARD_KEY.length] as TeamBoardInput | null | undefined;
            return before && input && before.board === input.board ? previous : undefined;
        },
        ...live,
    });
}

/**
 * The Pipeline widget for the page's people and period. Null: nothing to read yet. The pipeline on screen stays while
 * another period or person is being read.
 */
export function usePipeline(filters: DashboardFilters | null) {
    return useQuery({
        queryKey: [...PIPELINE_KEY, filters],
        queryFn: ({ signal }) => dashboardService.pipeline(filters!, signal),
        enabled: filters !== null,
        retry: false,
        placeholderData: (previous) => previous,
        ...live,
    });
}

/** The Needs attention widget for the page's people. Null: nothing to read yet. */
export function useAttention(people: PeopleChoice | null) {
    return useQuery({
        queryKey: [...ATTENTION_KEY, people],
        queryFn: ({ signal }) => dashboardService.attention(people!, signal),
        enabled: people !== null,
        retry: false,
        placeholderData: (previous) => previous,
        ...live,
    });
}

/** The Won and billed widget for the page's people and period. Null: nothing to read yet. */
export function useBilling(filters: DashboardFilters | null) {
    return useQuery({
        queryKey: [...BILLING_KEY, filters],
        queryFn: ({ signal }) => dashboardService.billing(filters!, signal),
        enabled: filters !== null,
        retry: false,
        placeholderData: (previous) => previous,
        ...live,
    });
}

/** The Contract renewals widget for the page's people. Null: nothing to read yet. */
export function useRenewals(people: PeopleChoice | null) {
    return useQuery({
        queryKey: [...RENEWALS_KEY, people],
        queryFn: ({ signal }) => dashboardService.renewals(people!, signal),
        enabled: people !== null,
        retry: false,
        placeholderData: (previous) => previous,
        ...live,
    });
}

/**
 * The Monthly goals widget: a month's goals against what was brought in, for the page's people. Null: nothing to read
 * yet. What is on screen stays while another month or person is being read.
 */
export function useGoalProgress(input: GoalProgressInput | null) {
    return useQuery({
        queryKey: [...GOAL_PROGRESS_KEY, input],
        queryFn: ({ signal }) => dashboardService.goalProgress(input!, signal),
        enabled: input !== null,
        retry: false,
        placeholderData: (previous) => previous,
        ...live,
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
        onSuccess: () => Promise.all([GOAL_PROGRESS_KEY, SCREEN_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
    });
}

const isLive = ({ queryKey }: { queryKey: readonly unknown[] }) => LIVE_KEYS.some((key) => key.every((part, i) => queryKey[i] === part));

/**
 * The Refresh button: reads everything on the page again now, and says while anything on it is being read.
 * `updatedAt`: when the newest of it was read (ms; 0 before the first read).
 */
export function useDashboardRefresh(): { refresh: () => void; refreshing: boolean; updatedAt: number } {
    const queryClient = useQueryClient();
    // Every start and end of a read renders the caller again, so the newest read time below is current.
    const refreshing = useIsFetching({ predicate: isLive }) > 0;
    const refresh = () => void queryClient.invalidateQueries({ predicate: isLive });
    const updatedAt = Math.max(0, ...queryClient.getQueryCache().findAll({ predicate: isLive }).map((query) => query.state.dataUpdatedAt));
    return { refresh, refreshing, updatedAt };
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
        saveLayout: useMutation({ mutationFn: ({ id, widgets }: { id: string; widgets: Widget[] }) => dashboardService.saveLayout(id, widgets), onSuccess: refresh }),
        resetLayout: useMutation({ mutationFn: (id: string) => dashboardService.resetLayout(id), onSuccess: refresh }),
    };
}
