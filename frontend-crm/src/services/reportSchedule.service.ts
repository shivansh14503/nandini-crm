import type { ApiResponse } from '../types/api.types';
import type {
    RecipientResult,
    ReportScheduleDto,
    ReportScheduleInput,
    ScheduleOptions,
    ScheduleRunOutcome,
    ScheduleRunPage,
    ScheduleTargetPreset,
    ScheduleFormat,
} from '../types/reportSchedule.types';
import { apiClient } from './apiClient';

const BASE = '/api/report-schedules';

export interface ScheduleRunQuery {
    scheduleId?: string;
    outcome?: ScheduleRunOutcome;
    cursor?: string;
    limit?: number;
}

/** Reports › Scheduled (RPT-04): backend modules/report-schedules/schedule.routes.ts. */
export const reportScheduleService = {
    async list(): Promise<ReportScheduleDto[]> {
        return (await apiClient.get<ApiResponse<ReportScheduleDto[]>>(BASE)).data;
    },
    async options(): Promise<ScheduleOptions> {
        return (await apiClient.get<ApiResponse<ScheduleOptions>>(`${BASE}/options`)).data;
    },
    async create(input: ReportScheduleInput): Promise<ReportScheduleDto> {
        return (await apiClient.post<ApiResponse<ReportScheduleDto>>(BASE, input)).data;
    },
    async update(id: string, input: ReportScheduleInput, updatedAt: string): Promise<ReportScheduleDto> {
        return (await apiClient.put<ApiResponse<ReportScheduleDto>>(`${BASE}/${encodeURIComponent(id)}`, { ...input, updatedAt })).data;
    },
    async setActive(id: string, isActive: boolean, updatedAt: string): Promise<ReportScheduleDto> {
        return (await apiClient.patch<ApiResponse<ReportScheduleDto>>(`${BASE}/${encodeURIComponent(id)}/active`, { isActive, updatedAt })).data;
    },
    async remove(id: string): Promise<void> {
        await apiClient.delete(`${BASE}/${encodeURIComponent(id)}`);
    },
    /** Emails the report or dashboard (as being edited) to the caller now. */
    async test(input: ScheduleTargetPreset & { format: ScheduleFormat }): Promise<RecipientResult> {
        return (await apiClient.post<ApiResponse<RecipientResult>>(`${BASE}/test`, input)).data;
    },
    async runs(q: ScheduleRunQuery): Promise<ScheduleRunPage> {
        const params = new URLSearchParams();
        if (q.scheduleId) params.set('scheduleId', q.scheduleId);
        if (q.outcome) params.set('outcome', q.outcome);
        if (q.cursor) params.set('cursor', q.cursor);
        if (q.limit) params.set('limit', String(q.limit));
        const qs = params.toString();
        return (await apiClient.get<ApiResponse<ScheduleRunPage>>(`${BASE}/runs${qs ? `?${qs}` : ''}`)).data;
    },
};
