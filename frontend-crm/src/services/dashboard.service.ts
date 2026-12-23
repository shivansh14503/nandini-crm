import type { ApiResponse } from '../types/api.types';
import type {
    DashboardCreateInput,
    DashboardDto,
    DashboardFilters,
    DashboardListDto,
    DashboardPeople,
    DashboardUpdateInput,
    GoalTargetInput,
    GoalTargetsDto,
    LibraryWidget,
    PeopleChoice,
    RecentlyOpenedRow,
    Widget,
    WidgetRunDto,
    WidgetRunInput,
} from '../types/dashboard.types';
import type { AttentionDto, RecordField, RecordsDto, RecordSetKey, ScreenDtos, ScreenKey } from '../types/dashboardScreens.types';
import { apiClient } from './apiClient';

/** The Dashboard page (RPT-01, Jira CRM-322): backend /api/dashboards (modules/dashboards/dashboard.routes.ts). */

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
    get: async (id: string): Promise<DashboardDto> => (await apiClient.get<ApiResponse<DashboardDto>>(path(id))).data,
    /** A screen's key or a dashboard's id; null = the default (the role's dashboard, else Today). */
    setHome: async (dashboardId: string | null): Promise<{ homeId: string }> => (await apiClient.put<ApiResponse<{ homeId: string }>>(`${BASE}/home`, { dashboardId })).data,
    /** The panels the user may add to a dashboard. */
    library: async (): Promise<LibraryWidget[]> => (await apiClient.get<ApiResponse<{ widgets: LibraryWidget[] }>>(`${BASE}/library`)).data.widgets,
    /** The records the user opened last, across modules. */
    recent: async (signal?: AbortSignal): Promise<RecentlyOpenedRow[]> => (await apiClient.get<ApiResponse<{ rows: RecentlyOpenedRow[] }>>(`${BASE}/recent`, { signal })).data.rows,
    /** The Needs attention widget: what is slipping among the page's people. */
    attention: async (people: PeopleChoice, signal?: AbortSignal): Promise<AttentionDto> =>
        (await apiClient.post<ApiResponse<AttentionDto>>(`${BASE}/attention`, { people }, { signal })).data,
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
