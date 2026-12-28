import { useEffect, useMemo, useState } from 'react';
import { useMutation, useMutationState, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@/services/apiClient';
import { dashboardService } from '@/services/dashboard.service';
import { reportService } from '@/services/report.service';
import { sourceKey, toWidget, type DashboardDto, type DashboardListDto, type DashboardUpdateInput, type GoalTargetInput, type PeopleChoice, type WidgetDto, type WidgetRunInput } from '@/types/dashboard.types';
import type { ReportCatalog, ReportModule } from '@/types/report.types';
import { ATTENTION_KEY, DASHBOARD_LIVE, DASHBOARD_REFRESH_MS, readFresh, RECENT_KEY, SCREEN_KEY, WIDGET_RUN_KEY } from './dashboardKeys';
import { EMPLOYEE_360_KEY } from './useEmployee360';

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
        queryFn: ({ signal, queryKey }) => readFresh(queryKey, (fresh) => dashboardService.runWidget(input!, { signal, fresh })),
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
        queryFn: ({ signal, queryKey }) => readFresh(queryKey, (fresh) => dashboardService.attention(people!, rows, { signal, fresh })),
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
        onSuccess: () => Promise.all([SCREEN_KEY, EMPLOYEE_360_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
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

/** A change to the widgets of a board, put so that it can be made on a newer version of it as well. Made twice, it does no harm. */
export type BoardChange = (widgets: readonly WidgetDto[]) => readonly WidgetDto[];

/** What is sent: one change; or a draft of the version `of`, which a newer one refuses. */
type BoardSave = { change: BoardChange } | { widgets: readonly WidgetDto[]; of: DashboardDto };

/** Which version of a board it is: the dashboard's for whoever may change it, the one of the viewer's own arrangement for anybody else. */
const versionOf = ({ canEdit, updatedAt, layoutAt }: DashboardDto) => (canEdit ? updatedAt : layoutAt);
const isStale = (error: unknown) => error instanceof ApiClientError && error.status === 409;

/**
 * Keeps what somebody changes on a board: on the dashboard itself for whoever may change it, on a version of their own for
 * anybody else. A change shows at once, on top of the board as the server has it, and is gone again when it is refused. They
 * are sent one after the other; when the board was changed somewhere else in the meantime, a change is made once more on that
 * version, so that neither is lost. `view` is the board as its page shows it.
 */
export function useBoardChanges(board: DashboardDto, view: (board: DashboardDto) => DashboardDto) {
    const queryClient = useQueryClient();
    const { id, scope } = board;
    const mutationKey = ['board-change', id];
    /** The versions made from here, each by the one it took the place of: a draft of an older one of them is a draft of the newest. */
    const [made] = useState(() => new Map<string | null, string | null>());
    // Reset to the default: what was made from it before is no version of it any more.
    useEffect(() => {
        if (versionOf(board) === null) made.delete(null);
    }, [board, made]);

    const put = async (saved: DashboardDto) => {
        // An answer on its way would put an older version back.
        await queryClient.cancelQueries({ queryKey: scope === 'screen' ? LIST_KEY : dashboardKey(id), exact: true });
        putBoard(queryClient, saved);
    };
    const read = async () => {
        const newest = await dashboardService.get(id);
        await put(newest);
        return newest;
    };
    const send = (widgets: readonly WidgetDto[], version: string | null) => {
        const stored = widgets.map(toWidget);
        return board.canEdit ? dashboardService.update(id, { widgets: stored, updatedAt: version! }) : dashboardService.saveLayout(id, stored, version);
    };
    const { mutateAsync } = useMutation({
        mutationKey,
        scope: { id: `board:${id}` },
        // Without a network it fails, instead of waiting for one without a word.
        networkMode: 'always',
        mutationFn: async (save: BoardSave) => {
            if ('of' in save) {
                let version = versionOf(save.of);
                while (made.has(version)) version = made.get(version)!;
                return send(save.widgets, version);
            }
            const make = (on: DashboardDto) => send(save.change(view(on).widgets), versionOf(on));
            const known = cachedBoard(queryClient, board) ?? board;
            try {
                const saved = await make(known);
                if (versionOf(saved) !== versionOf(known)) made.set(versionOf(known), versionOf(saved));
                return saved;
            } catch (error) {
                if (!isStale(error)) throw error;
                return make(await read());
            }
        },
        onSuccess: put,
    });
    const sent = useMutationState({ filters: { mutationKey, exact: true, status: 'pending' }, select: ({ state }) => state.variables as BoardSave | undefined });
    const waiting = useMemo(() => sent.flatMap((save) => (save && 'change' in save ? [save.change] : [])), [sent]);
    return {
        /** The board with every change that is on its way. */
        shown: useMemo(() => {
            const kept = view(board);
            return waiting.length ? { ...kept, widgets: [...waiting.reduce<readonly WidgetDto[]>((widgets, change) => change(widgets), kept.widgets)] } : kept;
        }, [view, board, waiting]),
        /** Changes are on their way. */
        saving: waiting.length > 0,
        /** Makes a change; resolves once it is kept. */
        keep: (change: BoardChange) => mutateAsync({ change }),
        /** Saves a draft of the version `of` as it is; 409 when somebody else saved a newer one. */
        saveDraft: (widgets: readonly WidgetDto[], of: DashboardDto) => mutateAsync({ widgets, of }),
        /** Reads the newest version. */
        read,
    };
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
