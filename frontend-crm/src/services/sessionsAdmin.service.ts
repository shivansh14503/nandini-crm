import type { ApiResponse } from '../types/api.types';
import type { AdminSessionsResponse } from '../types/sessionsAdmin.types';
import { apiClient } from './apiClient';

const BASE = '/api/admin/sessions';

/** Admin › Sessions › Who's signed in (admins only). */
export const sessionsAdminService = {
    async list(): Promise<AdminSessionsResponse> {
        const res = await apiClient.get<ApiResponse<AdminSessionsResponse>>(BASE);
        return res.data;
    },
    async revokeOne(userId: number, sessionId: string): Promise<void> {
        await apiClient.delete(`${BASE}/${userId}/${encodeURIComponent(sessionId)}`);
    },
    async revokeAll(userId: number): Promise<{ signedOutSessions: number }> {
        const res = await apiClient.post<ApiResponse<{ signedOutSessions: number }>>(`${BASE}/${userId}/sign-out-all`);
        return res.data;
    },
};
