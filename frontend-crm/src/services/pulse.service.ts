import type { ApiResponse } from '@/types/api.types';
import type { NoticePerson, PulseBeat, PulseMe, PulseViewEntry } from '@/types/pulse.types';
import type { GoalTargetInput } from '@/types/dashboard.types';
import type { PulseDailyGoals, PulseGoalKey, PulseNeglected, PulseNeglectedKind, PulseNow, PulsePersonDay, PulseTeamWork, PulseUsage } from '@/types/pulseScreens.types';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';
import { apiClient } from './apiClient';

const BASE = '/api/pulse';
const EXPORT_TIMEOUT_MS = 2 * 60_000;

export interface PulseTeamQuery {
    team: string | null;
    period: string;
    from?: string;
    to?: string;
}
/** What the Neglected tab asks for. */
export interface PulseNeglectedQuery {
    team: string | null;
    days: number;
    kind: PulseNeglectedKind | null;
    /** Whose; null = anybody's. */
    owner: string | null;
}
/** Whose looking, and at whose day; null = anybody's. */
export interface PulseViewsFilter {
    viewer: string | null;
    person: string | null;
}
export interface PulseViewsPage {
    items: PulseViewEntry[];
    nextCursor: string | null;
}
const teamParams = ({ team, ...days }: PulseTeamQuery) => new URLSearchParams({ ...days, ...(team ? { team } : {}) }).toString();

/** Pulse (epic CRM-685): backend modules/pulse/pulse.routes.ts. The settings are an admin setting (`PULSE_SETTING_KEY`). */
export const pulseService = {
    async me(): Promise<PulseMe> {
        return (await apiClient.get<ApiResponse<PulseMe>>(`${BASE}/me`)).data;
    },
    async beat(beat: PulseBeat): Promise<{ recording: boolean }> {
        return (await apiClient.post<ApiResponse<{ recording: boolean }>>(`${BASE}/beat`, beat)).data;
    },
    async acceptNotice(): Promise<PulseMe> {
        return (await apiClient.post<ApiResponse<PulseMe>>(`${BASE}/notice/accept`, {})).data;
    },
    async noticePeople(): Promise<NoticePerson[]> {
        return (await apiClient.get<ApiResponse<NoticePerson[]>>(`${BASE}/notice/people`)).data;
    },
    /** Who looked at whose activity, the newest first. */
    async views({ viewer, person }: PulseViewsFilter, cursor: string | null): Promise<PulseViewsPage> {
        const params = new URLSearchParams({ ...(viewer ? { viewer } : {}), ...(person ? { person } : {}), ...(cursor ? { cursor } : {}) });
        return (await apiClient.get<ApiResponse<PulseViewsPage>>(`${BASE}/views?${params}`)).data;
    },
    /** `team` = a manager, for them and the people below them. */
    async now(team: string | null): Promise<PulseNow> {
        return (await apiClient.get<ApiResponse<PulseNow>>(`${BASE}/now${team ? `?team=${encodeURIComponent(team)}` : ''}`)).data;
    },
    /** What people got done over some days; `team` = a manager, for them and the people below them. */
    async team(query: PulseTeamQuery): Promise<PulseTeamWork> {
        return (await apiClient.get<ApiResponse<PulseTeamWork>>(`${BASE}/team?${teamParams(query)}`)).data;
    },
    /** The same as an Excel file: a row a person, or a row a person and day. */
    async teamFile(query: PulseTeamQuery, rows: 'people' | 'days'): Promise<{ blob: Blob; fileName: string }> {
        const res = await fetchBinary(`${BASE}/team/export?${teamParams(query)}&rows=${rows}`, { accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, { timeoutMs: EXPORT_TIMEOUT_MS, timeoutMessage: 'The export took too long. Pick fewer days and try again.' });
        return { blob: await res.blob(), fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), 'Pulse team.xlsx') };
    },
    /** How often people use the CRM, and which modules nobody opens. */
    async usage(query: PulseTeamQuery): Promise<PulseUsage> {
        return (await apiClient.get<ApiResponse<PulseUsage>>(`${BASE}/usage?${teamParams(query)}`)).data;
    },
    /** Open leads and opportunities nothing has happened on for days, a page at a time. */
    async neglected({ team, days, kind, owner }: PulseNeglectedQuery, offset: number): Promise<PulseNeglected> {
        const params = new URLSearchParams({ days: String(days), offset: String(offset), ...(team ? { team } : {}), ...(kind ? { kind } : {}), ...(owner ? { owner } : {}) });
        return (await apiClient.get<ApiResponse<PulseNeglected>>(`${BASE}/neglected?${params}`)).data;
    },
    /** The people whose daily goals the user sets, with the goals they have. */
    async goals(): Promise<PulseDailyGoals> {
        return (await apiClient.get<ApiResponse<PulseDailyGoals>>(`${BASE}/goals`)).data;
    },
    /** Sets daily goals from today on. */
    async saveGoals(goals: GoalTargetInput<PulseGoalKey>[]): Promise<PulseDailyGoals> {
        return (await apiClient.put<ApiResponse<PulseDailyGoals>>(`${BASE}/goals`, { goals })).data;
    },
    /** One person's day; null = today. */
    async day(username: string, date: string | null): Promise<PulsePersonDay> {
        return (await apiClient.get<ApiResponse<PulsePersonDay>>(`${BASE}/people/${encodeURIComponent(username)}/day${date ? `?date=${date}` : ''}`)).data;
    },
    /** About their work in general, or about one open record of theirs. */
    async remind(username: string, record: { module: string; id: string } | null): Promise<{ remindedAt: string }> {
        return (await apiClient.post<ApiResponse<{ remindedAt: string }>>(`${BASE}/people/${encodeURIComponent(username)}/remind`, record ? { record } : {})).data;
    },
};
