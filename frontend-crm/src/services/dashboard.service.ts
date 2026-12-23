import type { ApiResponse } from '../types/api.types';
import type {
    AttentionDto,
    BillingDto,
    DashboardCreateInput,
    DashboardDto,
    DashboardFilters,
    DashboardListDto,
    DashboardPeople,
    DashboardUpdateInput,
    GoalProgressDto,
    GoalProgressInput,
    GoalTargetInput,
    GoalTargetsDto,
    LibraryWidget,
    MyDayDto,
    PeopleChoice,
    PipelineDto,
    RecentlyOpenedRow,
    RenewalsDto,
    TeamBoardDto,
    TeamBoardInput,
    Widget,
    WidgetRunDto,
    WidgetRunInput,
} from '../types/dashboard.types';
import type { RecordField, RecordsDto, RecordSetKey, ScreenDtos, ScreenKey } from '../types/dashboardScreens.types';
import { apiClient } from './apiClient';

/** The Dashboard page (RPT-01, Jira CRM-322; CRM-594, CRM-595, CRM-596, CRM-598, CRM-599, CRM-606, CRM-670): backend /api/dashboards (modules/dashboards/dashboard.routes.ts). */

/** What a fixed screen is asked for: its people, and its period when it has one. */
export type ScreenInput = Partial<DashboardFilters>;

/** Which records a number counts: the set, the page's filters, and what was pressed on it. */
export interface RecordsInput extends ScreenInput {
    set: RecordSetKey;
    from?: string | null;
    to?: string | null;
    where?: { field: RecordField; value: string }[];
    page?: number;
}

const BASE = '/api/dashboards';
const path = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

export const dashboardService = {
    /** A fixed screen (Today, Sales, Support, Team, Renewals). */
    screen: async <K extends ScreenKey>(key: K, body: ScreenInput, signal?: AbortSignal): Promise<ScreenDtos[K]> =>
        (await apiClient.post<ApiResponse<ScreenDtos[K]>>(`${BASE}/screens/${key}`, body, { signal })).data,
    /** A page of the records behind a number. */
    records: async (body: RecordsInput, signal?: AbortSignal): Promise<RecordsDto> => (await apiClient.post<ApiResponse<RecordsDto>>(`${BASE}/records`, body, { signal })).data,
    list: async (): Promise<DashboardListDto> => (await apiClient.get<ApiResponse<DashboardListDto>>(BASE)).data,
    home: async (): Promise<DashboardDto> => (await apiClient.get<ApiResponse<DashboardDto>>(`${BASE}/home`)).data,
    get: async (id: string): Promise<DashboardDto> => (await apiClient.get<ApiResponse<DashboardDto>>(path(id))).data,
    /** null = the default (the role's dashboard, else the starter). */
    setHome: async (dashboardId: string | null): Promise<{ homeId: string }> => (await apiClient.put<ApiResponse<{ homeId: string }>>(`${BASE}/home`, { dashboardId })).data,
    /** The built-in widgets the user may add. */
    library: async (): Promise<LibraryWidget[]> => (await apiClient.get<ApiResponse<{ widgets: LibraryWidget[] }>>(`${BASE}/library`)).data.widgets,
    /** What waits for the user today. */
    myDay: async (signal?: AbortSignal): Promise<MyDayDto> => (await apiClient.get<ApiResponse<MyDayDto>>(`${BASE}/my-day`, { signal })).data,
    /** The records the user opened last, across modules. */
    recent: async (signal?: AbortSignal): Promise<RecentlyOpenedRow[]> => (await apiClient.get<ApiResponse<{ rows: RecentlyOpenedRow[] }>>(`${BASE}/recent`, { signal })).data.rows,
    /** A team widget's people side by side, for the page's people and period. */
    teamBoard: async (body: TeamBoardInput, signal?: AbortSignal): Promise<TeamBoardDto> =>
        (await apiClient.post<ApiResponse<TeamBoardDto>>(`${BASE}/team-board`, body, { signal })).data,
    /** The Pipeline widget: open deals stage by stage, what was won in the page's period, the latest wins. */
    pipeline: async (body: DashboardFilters, signal?: AbortSignal): Promise<PipelineDto> => (await apiClient.post<ApiResponse<PipelineDto>>(`${BASE}/pipeline`, body, { signal })).data,
    /** The Needs attention widget: what is slipping among the page's people. */
    attention: async (people: PeopleChoice, signal?: AbortSignal): Promise<AttentionDto> =>
        (await apiClient.post<ApiResponse<AttentionDto>>(`${BASE}/attention`, { people }, { signal })).data,
    /** The Won and billed widget: what was won in the page's period and billed, and what is still to bill. */
    billing: async (body: DashboardFilters, signal?: AbortSignal): Promise<BillingDto> => (await apiClient.post<ApiResponse<BillingDto>>(`${BASE}/billing`, body, { signal })).data,
    /** The Contract renewals widget: the contracts of the page's people that end in the next 90 days. */
    renewals: async (people: PeopleChoice, signal?: AbortSignal): Promise<RenewalsDto> =>
        (await apiClient.post<ApiResponse<RenewalsDto>>(`${BASE}/renewals`, { people }, { signal })).data,
    /** The Monthly goals widget: a month's goals against what was brought in, for the page's people. */
    goalProgress: async (body: GoalProgressInput, signal?: AbortSignal): Promise<GoalProgressDto> =>
        (await apiClient.post<ApiResponse<GoalProgressDto>>(`${BASE}/goals/progress`, body, { signal })).data,
    /** The people whose goals the user may set, with this month's goals. */
    goalTargets: async (): Promise<GoalTargetsDto> => (await apiClient.get<ApiResponse<GoalTargetsDto>>(`${BASE}/goals`)).data,
    /** Sets goals from this month on. */
    saveGoalTargets: async (goals: GoalTargetInput[]): Promise<GoalTargetsDto> => (await apiClient.put<ApiResponse<GoalTargetsDto>>(`${BASE}/goals`, { goals })).data,
    /** Who the page can be narrowed to. */
    people: async (): Promise<DashboardPeople> => (await apiClient.get<ApiResponse<DashboardPeople>>(`${BASE}/people`)).data,
    runWidget: async (body: WidgetRunInput, signal?: AbortSignal): Promise<WidgetRunDto> =>
        (await apiClient.post<ApiResponse<WidgetRunDto>>(`${BASE}/widget-run`, body, { signal })).data,
    create: async (input: DashboardCreateInput): Promise<DashboardDto> => (await apiClient.post<ApiResponse<DashboardDto>>(BASE, input)).data,
    update: async (id: string, input: DashboardUpdateInput): Promise<DashboardDto> => (await apiClient.put<ApiResponse<DashboardDto>>(path(id), input)).data,
    remove: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(path(id));
    },
    /** Saves the user's own arrangement of a role dashboard they can't change. */
    saveLayout: async (id: string, widgets: Widget[]): Promise<DashboardDto> => (await apiClient.put<ApiResponse<DashboardDto>>(`${path(id)}/layout`, { widgets })).data,
    /** "Reset to my role's default": drops that arrangement. */
    resetLayout: async (id: string): Promise<DashboardDto> => (await apiClient.delete<ApiResponse<DashboardDto>>(`${path(id)}/layout`)).data,
};
