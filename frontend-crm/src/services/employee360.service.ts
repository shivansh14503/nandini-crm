import type { ApiResponse } from '@/types/api.types';
import type { Employee360Dto, EmployeesDto, WorkRow } from '@/types/employee360.types';
import { apiClient } from './apiClient';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';

const BASE = '/api/employee-360';
const EXPORT_TIMEOUT_MS = 2 * 60_000;
const person = (username: string) => `${BASE}/people/${encodeURIComponent(username)}`;
const teamQuery = (team: string | null) => (team ? `?${new URLSearchParams({ team })}` : '');

/** Employee 360 (epic CRM-744): backend modules/employee-360/employee360.routes.ts. */
export const employee360Service = {
    /** Somebody's page; null = the user's own. */
    async page(username: string | null): Promise<Employee360Dto> {
        return (await apiClient.get<ApiResponse<Employee360Dto>>(username ? person(username) : `${BASE}/me`)).data;
    },
    /** Everybody whose page the user may open; `team` narrows them to a manager and the people below them. */
    async list(team: string | null): Promise<EmployeesDto> {
        return (await apiClient.get<ApiResponse<EmployeesDto>>(`${BASE}${teamQuery(team)}`)).data;
    },
    /** The same people as an Excel file. */
    async listFile(team: string | null): Promise<{ blob: Blob; fileName: string }> {
        const res = await fetchBinary(`${BASE}/export${teamQuery(team)}`, { accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, { timeoutMs: EXPORT_TIMEOUT_MS, timeoutMessage: 'The export took too long. Try again.' });
        return { blob: await res.blob(), fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), 'Employees.xlsx') };
    },
    /** Notifies somebody of one of their late things. */
    async remind(username: string, { module, id }: Pick<WorkRow, 'module' | 'id'>): Promise<{ remindedAt: string }> {
        return (await apiClient.post<ApiResponse<{ remindedAt: string }>>(`${person(username)}/remind`, { module, id })).data;
    },
};
