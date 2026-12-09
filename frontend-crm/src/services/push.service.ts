import type { ApiResponse } from '../types/api.types';
import type { BrowserSubscriptionJson, PushDevice, PushStatus } from '../types/push.types';
import { apiClient } from './apiClient';

/** Mirrors backend-crm/src/modules/push/push.routes.ts (/api/me/push: the caller's own browser notifications). */
const BASE = '/api/me/push';

export const pushService = {
    async status(): Promise<PushStatus> {
        return (await apiClient.get<ApiResponse<PushStatus>>(BASE)).data;
    },
    /** Saves this browser's subscription (moved to the caller when another user had it). */
    async subscribe(subscription: BrowserSubscriptionJson): Promise<PushDevice> {
        return (await apiClient.post<ApiResponse<PushDevice>>(`${BASE}/subscriptions`, subscription)).data;
    },
    /** This browser turned them off. */
    async unsubscribe(endpoint: string): Promise<void> {
        await apiClient.delete(`${BASE}/subscriptions`, { body: JSON.stringify({ endpoint }) });
    },
    /** Removes another of the caller's devices. */
    async removeDevice(id: string): Promise<void> {
        await apiClient.delete(`${BASE}/devices/${encodeURIComponent(id)}`);
    },
    /** A test notification to every device of the caller. */
    async test(): Promise<{ sent: number; failed: number }> {
        return (await apiClient.post<ApiResponse<{ sent: number; failed: number }>>(`${BASE}/test`, {})).data;
    },
};
