import type { ApiResponse } from '../types/api.types';
import type {
    DashboardCreateInput,
    DashboardDto,
    DashboardListDto,
    DashboardUpdateInput,
    LibraryWidget,
    MyDayDto,
    ReportWidgetSource,
    WidgetRunDto,
    WidgetView,
} from '../types/dashboard.types';
import { apiClient } from './apiClient';

/** The Dashboard page (RPT-01, Jira CRM-322; CRM-594): backend /api/dashboards (modules/dashboards/dashboard.routes.ts). */

const BASE = '/api/dashboards';
const path = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

export const dashboardService = {
    list: async (): Promise<DashboardListDto> => (await apiClient.get<ApiResponse<DashboardListDto>>(BASE)).data,
    home: async (): Promise<DashboardDto> => (await apiClient.get<ApiResponse<DashboardDto>>(`${BASE}/home`)).data,
    get: async (id: string): Promise<DashboardDto> => (await apiClient.get<ApiResponse<DashboardDto>>(path(id))).data,
    /** null = the default (the role's dashboard, else the starter). */
    setHome: async (dashboardId: string | null): Promise<{ homeId: string }> => (await apiClient.put<ApiResponse<{ homeId: string }>>(`${BASE}/home`, { dashboardId })).data,
    /** The built-in widgets the user may add. */
    library: async (): Promise<LibraryWidget[]> => (await apiClient.get<ApiResponse<{ widgets: LibraryWidget[] }>>(`${BASE}/library`)).data.widgets,
    /** What waits for the user today. */
    myDay: async (signal?: AbortSignal): Promise<MyDayDto> => (await apiClient.get<ApiResponse<MyDayDto>>(`${BASE}/my-day`, { signal })).data,
    runWidget: async (body: { source: ReportWidgetSource; view: WidgetView }, signal?: AbortSignal): Promise<WidgetRunDto> =>
        (await apiClient.post<ApiResponse<WidgetRunDto>>(`${BASE}/widget-run`, body, { signal })).data,
    create: async (input: DashboardCreateInput): Promise<DashboardDto> => (await apiClient.post<ApiResponse<DashboardDto>>(BASE, input)).data,
    update: async (id: string, input: DashboardUpdateInput): Promise<DashboardDto> => (await apiClient.put<ApiResponse<DashboardDto>>(path(id), input)).data,
    remove: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(path(id));
    },
};
