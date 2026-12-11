/** Helpdesk teams (SVC-01): backend modules/helpdesk-teams/helpdeskTeam.routes.ts. */
import type { ApiResponse } from '../types/api.types';
import type { HelpdeskTeamOptions, HelpdeskTeamPayload, HelpdeskTeamsAdmin } from '../types/helpdeskTeam.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/helpdesk-teams';
const enc = (id: number) => encodeURIComponent(String(id));

export const helpdeskTeamService = {
    async adminList(): Promise<HelpdeskTeamsAdmin> {
        return (await apiClient.get<ApiResponse<HelpdeskTeamsAdmin>>(ADMIN)).data;
    },
    /** Makes the Security Group a helpdesk team (when it isn't one) and sets its Team Lead and Team Email. */
    async save(id: number, payload: HelpdeskTeamPayload): Promise<HelpdeskTeamsAdmin> {
        return (await apiClient.put<ApiResponse<HelpdeskTeamsAdmin>>(`${ADMIN}/${enc(id)}`, payload)).data;
    },
    /** The group stops being a helpdesk team; it stays a Security Group. */
    async remove(id: number): Promise<HelpdeskTeamsAdmin> {
        return (await apiClient.delete<ApiResponse<HelpdeskTeamsAdmin>>(`${ADMIN}/${enc(id)}`)).data;
    },
    async options(): Promise<HelpdeskTeamOptions> {
        return (await apiClient.get<ApiResponse<HelpdeskTeamOptions>>('/api/helpdesk-teams')).data;
    },
};
