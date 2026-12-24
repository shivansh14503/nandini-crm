import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { dashboardService } from '@/services/dashboard.service';
import { reportService } from '@/services/report.service';
import { sourceKey, toWidget, type DashboardDto, type DashboardListDto, type DashboardUpdateInput, type GoalTargetInput, type PeopleChoice, type WidgetDto, type WidgetRunInput } from '@/types/dashboard.types';
import type { ReportCatalog, ReportModule } from '@/types/report.types';
import { ATTENTION_KEY, DASHBOARD_LIVE, DASHBOARD_REFRESH_MS, isFresh, RECENT_KEY, SCREEN_KEY, WIDGET_RUN_KEY } from './dashboardKeys';

/** The boards of the Dashboard page and what their widgets show (RPT-01, Jira CRM-322). What the built-in tabs count is read in useDashboardScreens.ts. */

const DASHBOARDS_KEY = ['dashboards'] as const;
const GOAL_TARGETS_KEY = ['dashboard-goal-targets'] as const;
/** How often a wall screen reads the dashboard itself (its widgets and their places) again. */
const DEFINITION_REFRESH_MS = 5 * DASHBOARD_REFRESH_MS;
const LIST_KEY = [...DASHBOARDS_KEY, 'list'] as const;
const dashboardKey = (id: string | null) => [...DASHBOARDS_KEY, 'one', id] as const;
/** What couldn't be read is tried again by itself this often: nobody stands at a wall screen to press Retry. */
const RETRY_MS = 60_000;

/**
 * The built-in tabs as the user has them, the saved dashboards they can open, and the one the page opens on. `keepFresh`: it
 * is read again now and then, so that a wall screen in TV mode picks up a change to its widgets without a reload.
 */
export function useDashboards(keepFresh = false) {
    return useQuery({
        queryKey: LIST_KEY,
        queryFn: () => dashboardService.list(),
        staleTime: 30_000,
        refetchInterval: ({ state }) => (state.status === 'error' ? RETRY_MS : keepFresh && DEFINITION_REFRESH_MS),
    });
}

/** A saved dashboard; null = the page shows one of the built-in tabs, which come with the list. `keepFresh`: as above. */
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

export const widgetRunKey = (input: WidgetRunInput | null) => [...WIDGET_RUN_KEY, input] as const;

/**
 * What a widget that runs a definition shows, run as the user for its people and period (the server reuses a result for up
 * to two minutes). Null: nothing to run (yet). The result on screen stays while another period or person is being read, or
 * its own records with other columns.
 */
export function useWidgetRun(input: WidgetRunInput | null) {
    return useQuery({
        queryKey: widgetRunKey(input),
        queryFn: ({ signal, queryKey }) => dashboardService.runWidget(input!, { signal, fresh: isFresh(queryKey) }),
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

export const recentKey = (rows?: number) => [...RECENT_KEY, rows] as const;

/** The records the user opened last, across modules: the "Recently opened" widget. `rows`: more of them than the usual few. */
export function useRecentlyOpened(rows?: number) {
    return useQuery({ queryKey: recentKey(rows), queryFn: ({ signal }) => dashboardService.recent(rows, signal), placeholderData: (previous) => previous, ...DASHBOARD_LIVE });
}

export const attentionKey = (people: PeopleChoice | null, rows?: number) => [...ATTENTION_KEY, people, rows] as const;

/** The Needs attention widget for some people; `rows`: more of each kind than the usual few. Null: nothing to read yet. */
export function useAttention(people: PeopleChoice | null, rows?: number) {
    return useQuery({
        queryKey: attentionKey(people, rows),
        queryFn: ({ signal, queryKey }) => dashboardService.attention(people!, rows, { signal, fresh: isFresh(queryKey) }),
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

// ── Changing a board ─────────────────────────────────────────────────────────

/** A board as the cache has it: a built-in tab is part of the list, a saved dashboard stands by itself. */
const cachedBoard = (queryClient: QueryClient, { id, scope }: Pick<DashboardDto, 'id' | 'scope'>): DashboardDto | undefined =>
    scope === 'screen' ? queryClient.getQueryData<DashboardListDto>(LIST_KEY)?.boards.find((board) => board.id === id) : queryClient.getQueryData<DashboardDto>(dashboardKey(id));

function putBoard(queryClient: QueryClient, board: DashboardDto): void {
    if (board.scope === 'screen') queryClient.setQueryData<DashboardListDto>(LIST_KEY, (list) => list && { ...list, boards: list.boards.map((other) => (other.id === board.id ? board : other)) });
    else queryClient.setQueryData(dashboardKey(board.id), board);
}

/**
 * Keeps the widgets of a board: the dashboard itself for whoever may change it, the viewer's own version for anybody else.
 * The board shows them at once, and goes back to what it was when they are refused. Changes to one board are sent one after
 * the other, each on top of the version the one before it made.
 */
export function useSaveWidgets(board: DashboardDto) {
    const queryClient = useQueryClient();
    const scope = { id: `board:${board.id}` };
    return useMutation({
        scope,
        mutationFn: (widgets: readonly WidgetDto[]) => {
            const stored = widgets.map(toWidget);
            return board.canEdit
                ? dashboardService.update(board.id, { widgets: stored, updatedAt: (cachedBoard(queryClient, board) ?? board).updatedAt! })
                : dashboardService.saveLayout(board.id, stored);
        },
        onMutate: async (widgets) => {
            // An answer on its way would put the old widgets back.
            await queryClient.cancelQueries({ queryKey: board.scope === 'screen' ? LIST_KEY : dashboardKey(board.id), exact: true });
            const before = cachedBoard(queryClient, board);
            if (before) putBoard(queryClient, { ...before, widgets: [...widgets], personalized: before.personalized || !before.canEdit });
            return before;
        },
        onSuccess: (saved) => {
            // Another change is on its way already: it goes on showing, on top of this version.
            const others = queryClient.isMutating({ predicate: ({ options }) => options.scope?.id === scope.id }) > 1;
            const shown = others && cachedBoard(queryClient, board);
            putBoard(queryClient, shown ? { ...saved, widgets: shown.widgets } : saved);
        },
        onError: (_error, _widgets, before) => {
            if (before) putBoard(queryClient, before);
        },
    });
}

export function useDashboardMutations() {
    const queryClient = useQueryClient();
    const refresh = (saved?: DashboardDto) => {
        if (saved) putBoard(queryClient, saved);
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
        resetLayout: useMutation({ mutationFn: (id: string) => dashboardService.resetLayout(id), onSuccess: refresh }),
    };
}
