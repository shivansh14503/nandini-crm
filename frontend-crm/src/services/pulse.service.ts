import type { ApiResponse } from '@/types/api.types';
import type { NoticePerson, PulseBeat, PulseMe } from '@/types/pulse.types';
import type { PulseNow } from '@/types/pulseScreens.types';
import { apiClient } from './apiClient';

const BASE = '/api/pulse';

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
    /** `team` = a manager, for them and the people below them. */
    async now(team: string | null): Promise<PulseNow> {
        return (await apiClient.get<ApiResponse<PulseNow>>(`${BASE}/now${team ? `?team=${encodeURIComponent(team)}` : ''}`)).data;
    },
    async remind(username: string): Promise<{ remindedAt: string }> {
        return (await apiClient.post<ApiResponse<{ remindedAt: string }>>(`${BASE}/people/${encodeURIComponent(username)}/remind`, {})).data;
    },
};
