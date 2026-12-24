import type { ApiResponse } from '../types/api.types';
import type {
    DashboardCreateInput,
    DashboardDto,
    DashboardListDto,
    DashboardPeople,
    DashboardUpdateInput,
    GoalTargetInput,
    GoalTargetsDto,
    LibraryWidget,
    PeopleChoice,
    RecentlyOpenedRow,
    ScreenInput,
    Widget,
    WidgetExportInput,
    WidgetRunDto,
    WidgetRunInput,
} from '../types/dashboard.types';
import type { AttentionDto, RecordField, RecordsDto, RecordSetKey, ScreenDtos, ScreenKey } from '../types/dashboardScreens.types';
import { apiClient } from './apiClient';
import type { ExportFileResult } from './listQuery.service';
import { reportFile } from './report.service';

/** The Dashboard page (RPT-01, Jira CRM-322): backend /api/dashboards (modules/dashboards/dashboard.routes.ts). */

/** `fresh`: somebody pressed Refresh, so the server counts again instead of answering from its cache. */
export interface ReadOptions {
    fresh?: boolean;
    signal?: AbortSignal;
}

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
    /** What a built-in tab counts (Today, Sales, Support, Team, Renewals). */
    screen: async <K extends ScreenKey>(key: K, body: ScreenInput, { fresh, signal }: ReadOptions = {}): Promise<ScreenDtos[K]> =>
        (await apiClient.post<ApiResponse<ScreenDtos[K]>>(`${BASE}/screens/${key}`, { ...body, ...(fresh ? { fresh } : {}) }, { signal })).data,
    /** A page of the records behind a number. */
    records: async (body: RecordsInput, signal?: AbortSignal): Promise<RecordsDto> => (await apiClient.post<ApiResponse<RecordsDto>>(`${BASE}/records`, body, { signal })).data,
    list: async (): Promise<DashboardListDto> => (await apiClient.get<ApiResponse<DashboardListDto>>(BASE)).data,
    get: async (id: string): Promise<DashboardDto> => (await apiClient.get<ApiResponse<DashboardDto>>(path(id))).data,
    /** A tab's key or a dashboard's id; null = the default (the role's dashboard, else Today). */
    setHome: async (dashboardId: string | null): Promise<{ homeId: string }> => (await apiClient.put<ApiResponse<{ homeId: string }>>(`${BASE}/home`, { dashboardId })).data,
    /** The panels the user may add to a dashboard. */
    library: async (): Promise<LibraryWidget[]> => (await apiClient.get<ApiResponse<{ widgets: LibraryWidget[] }>>(`${BASE}/library`)).data.widgets,
    /** The records the user opened last, across modules; `rows`: more of them than the usual few. */
    recent: async (rows?: number, signal?: AbortSignal): Promise<RecentlyOpenedRow[]> =>
        (await apiClient.get<ApiResponse<{ rows: RecentlyOpenedRow[] }>>(`${BASE}/recent${rows ? `?rows=${rows}` : ''}`, { signal })).data.rows,
    /** The Needs attention widget: what is slipping among the page's people; `rows`: more of each kind than the usual few. */
    attention: async (people: PeopleChoice, rows?: number, { fresh, signal }: ReadOptions = {}): Promise<AttentionDto> =>
        (await apiClient.post<ApiResponse<AttentionDto>>(`${BASE}/attention`, { people, ...(rows ? { rows } : {}), ...(fresh ? { fresh } : {}) }, { signal })).data,
    /** The people whose goals the user may set, with this month's goals. */
    goalTargets: async (): Promise<GoalTargetsDto> => (await apiClient.get<ApiResponse<GoalTargetsDto>>(`${BASE}/goals`)).data,
    /** Sets goals from this month on. */
    saveGoalTargets: async (goals: GoalTargetInput[]): Promise<GoalTargetsDto> => (await apiClient.put<ApiResponse<GoalTargetsDto>>(`${BASE}/goals`, { goals })).data,
    /** Who the page can be narrowed to. */
    people: async (): Promise<DashboardPeople> => (await apiClient.get<ApiResponse<DashboardPeople>>(`${BASE}/people`)).data,
    runWidget: async (body: WidgetRunInput, { fresh, signal }: ReadOptions = {}): Promise<WidgetRunDto> =>
        (await apiClient.post<ApiResponse<WidgetRunDto>>(`${BASE}/widget-run`, { ...body, ...(fresh ? { fresh } : {}) }, { signal })).data,
    /** What a widget that runs a report shows, as a file: every record of it, for the same people and period. */
    exportWidget: (body: WidgetExportInput): Promise<ExportFileResult> => reportFile(`${BASE}/widget-export`, body),
    create: async (input: DashboardCreateInput): Promise<DashboardDto> => (await apiClient.post<ApiResponse<DashboardDto>>(BASE, input)).data,
    update: async (id: string, input: DashboardUpdateInput): Promise<DashboardDto> => (await apiClient.put<ApiResponse<DashboardDto>>(path(id), input)).data,
    remove: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(path(id));
    },
    /** Saves the user's own arrangement of something built in, or of a role dashboard they can't change. `layoutAt`: when the one it replaces was saved; 409 if there is a newer one. */
    saveLayout: async (id: string, widgets: Widget[], layoutAt: string | null): Promise<DashboardDto> => (await apiClient.put<ApiResponse<DashboardDto>>(`${path(id)}/layout`, { widgets, layoutAt })).data,
    /** "Reset to default": drops that arrangement. */
    resetLayout: async (id: string): Promise<DashboardDto> => (await apiClient.delete<ApiResponse<DashboardDto>>(`${path(id)}/layout`)).data,
};
