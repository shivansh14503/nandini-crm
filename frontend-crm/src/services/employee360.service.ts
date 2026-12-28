import type { ApiResponse } from '@/types/api.types';
import type { DaysAway, Employee360Dto, EmployeesDto, HandedModule, HandOverResult, UndoResult, WhileAwayDto, WorkRow } from '@/types/employee360.types';
import { apiClient } from './apiClient';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';

const BASE = '/api/employee-360';
const EXPORT_TIMEOUT_MS = 2 * 60_000;
/** Things one request hands over or gives back (backend `MOST_AT_ONCE`): more go in several, one after the other. */
const MOST_AT_ONCE = 50;
const person = (username: string) => `${BASE}/people/${encodeURIComponent(username)}`;
/** Null = the user's own. */
const pageOf = (username: string | null) => (username ? person(username) : `${BASE}/me`);
const teamQuery = (team: string | null) => (team ? `?${new URLSearchParams({ team })}` : '');

async function inParts<T, R>(all: readonly T[], send: (part: T[]) => Promise<R>): Promise<R[]> {
    const answers: R[] = [];
    for (let i = 0; i < all.length; i += MOST_AT_ONCE) answers.push(await send(all.slice(i, i + MOST_AT_ONCE)));
    return answers;
}

/** One thing, and who takes it over. */
export interface HandOverItem {
    module: HandedModule;
    id: string;
    /** Their username. */
    to: string;
}

/** Employee 360 (epic CRM-744): backend modules/employee-360/employee360.routes.ts. */
export const employee360Service = {
    /** Somebody's page; null = the user's own. */
    async page(username: string | null): Promise<Employee360Dto> {
        return (await apiClient.get<ApiResponse<Employee360Dto>>(pageOf(username))).data;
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
    /** What falls due while somebody is away, and who has it meanwhile; `days` null = their days out of office, or today. */
    async whileAway(username: string | null, days: DaysAway | null): Promise<WhileAwayDto> {
        return (await apiClient.get<ApiResponse<WhileAwayDto>>(`${pageOf(username)}/away${days ? `?${new URLSearchParams({ from: days.from, to: days.to })}` : ''}`)).data;
    },
    /** Makes others the owners of somebody's work until they are back. */
    async handOver(username: string | null, { from, to }: DaysAway, items: readonly HandOverItem[]): Promise<HandOverResult> {
        const parts = await inParts(items, async (part) => (await apiClient.post<ApiResponse<HandOverResult>>(`${pageOf(username)}/hand-over`, { from, to, items: part })).data);
        return { results: parts.flatMap(({ results }) => results) };
    },
    /** Gives somebody's work back to them now; `ids` are those of the hand-overs. */
    async undoHandOver(username: string | null, ids: readonly number[]): Promise<UndoResult> {
        const parts = await inParts(ids, async (part) => (await apiClient.post<ApiResponse<UndoResult>>(`${pageOf(username)}/hand-over/undo`, { ids: part })).data);
        return { returned: parts.reduce((sum, { returned }) => sum + returned, 0), notes: [...new Set(parts.flatMap(({ notes }) => notes))] };
    },
};
