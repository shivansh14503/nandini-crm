import type { ApiResponse } from '@/types/api.types';
import type { LocationCheck, LocationDay, LocationRow, LocationScreen, LocationSignal } from '@/types/pulseLocation.types';
import type { PulseBeat, PulseMe, PulsePrint, PulseViewEntry } from '@/types/pulse.types';
import type { GoalTargetInput } from '@/types/dashboard.types';
import type {
    PulseDailyGoals,
    PulseDays,
    PulseExports,
    PulseGoalKey,
    PulseNeglected,
    PulseNeglectedKind,
    PulseNow,
    PulseOverview,
    PulsePersonDay,
    PulseSignedInAsList,
    PulseTakenKind,
    PulseTakenThing,
    PulseTeamWork,
    PulseUsage,
} from '@/types/pulseScreens.types';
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
/** What the Exports and prints tab asks for. */
export interface PulseExportsQuery extends PulseTeamQuery {
    kind: PulseTakenKind | null;
    /** Who took it; null = anybody. */
    person: string | null;
    /** The same thing only; null = anything. */
    thing: PulseTakenThing | null;
}
/** What the Signed in as tab asks for: who it was and in whose account; null = anybody. */
export interface PulseSignedInAsQuery extends PulseTeamQuery {
    by: string | null;
    as: string | null;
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
    async print(print: PulsePrint): Promise<void> {
        await apiClient.post(`${BASE}/print`, print);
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
    /** Everybody on one page: how much the CRM was used over some days, what was done and what left it. */
    async overview(query: PulseTeamQuery): Promise<PulseOverview> {
        return (await apiClient.get<ApiResponse<PulseOverview>>(`${BASE}/overview?${teamParams(query)}`)).data;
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
    /** How much people use the CRM, and which modules nobody opens. */
    async usage(query: PulseTeamQuery): Promise<PulseUsage> {
        return (await apiClient.get<ApiResponse<PulseUsage>>(`${BASE}/usage?${teamParams(query)}`)).data;
    },
    /** What people exported, made PDFs of and printed over some days, a page at a time. */
    async exports({ kind, person, thing, ...query }: PulseExportsQuery, offset: number): Promise<PulseExports> {
        const wanted = new URLSearchParams({
            offset: String(offset),
            ...(kind ? { kind } : {}),
            ...(person ? { person } : {}),
            ...(thing ? { thingKind: thing.kind, thingModule: thing.module, ...(thing.name === null ? {} : { thingName: thing.name }) } : {}),
        });
        return (await apiClient.get<ApiResponse<PulseExports>>(`${BASE}/exports?${teamParams(query)}&${wanted}`)).data;
    },
    /** Who was signed in as whom over some days, and what they did then, a page at a time. */
    async signedInAs({ by, as, ...query }: PulseSignedInAsQuery, offset: number): Promise<PulseSignedInAsList> {
        const wanted = new URLSearchParams({ offset: String(offset), ...(by ? { by } : {}), ...(as ? { as } : {}) });
        return (await apiClient.get<ApiResponse<PulseSignedInAsList>>(`${BASE}/signed-in-as?${teamParams(query)}&${wanted}`)).data;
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
    /** What one person did on a day or several; null = today. */
    async day(username: string, days: PulseDays | null): Promise<PulsePersonDay> {
        const query = days && new URLSearchParams(days.from === days.to ? { date: days.from } : { from: days.from, to: days.to });
        return (await apiClient.get<ApiResponse<PulsePersonDay>>(`${BASE}/people/${encodeURIComponent(username)}/day${query ? `?${query}` : ''}`)).data;
    },
    /** What the browser says about giving its location; whether it is wanted now. */
    async locationCheck(signal: LocationSignal, inFront: boolean): Promise<LocationCheck> {
        return (await apiClient.post<ApiResponse<LocationCheck>>(`${BASE}/location/check`, { signal, inFront })).data;
    },
    /** The user read that their location is recorded, and went on. */
    async locationNoticed(): Promise<void> {
        await apiClient.post(`${BASE}/location/noticed`, {});
    },
    async place({ latitude, longitude, accuracy }: Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy'>): Promise<void> {
        await apiClient.post(`${BASE}/location/place`, { latitude, longitude, accuracy });
    },
    /** Where everybody is, or was last. */
    async locations(team: string | null): Promise<LocationScreen> {
        return (await apiClient.get<ApiResponse<LocationScreen>>(`${BASE}/location${team ? `?team=${encodeURIComponent(team)}` : ''}`)).data;
    },
    /** One person's places on a day; null = today. */
    async places(username: string, date: string | null): Promise<LocationDay> {
        return (await apiClient.get<ApiResponse<LocationDay>>(`${BASE}/location/people/${encodeURIComponent(username)}${date ? `?date=${date}` : ''}`)).data;
    },
    /** Asks somebody's open CRM where they are now. */
    async ping(username: string): Promise<LocationRow> {
        return (await apiClient.post<ApiResponse<LocationRow>>(`${BASE}/location/people/${encodeURIComponent(username)}/ping`, {})).data;
    },
    /** About their work in general, or about one open record of theirs. */
    async remind(username: string, record: { module: string; id: string } | null): Promise<{ remindedAt: string }> {
        return (await apiClient.post<ApiResponse<{ remindedAt: string }>>(`${BASE}/people/${encodeURIComponent(username)}/remind`, record ? { record } : {})).data;
    },
};
