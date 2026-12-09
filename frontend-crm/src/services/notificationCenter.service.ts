import type { ApiResponse } from '../types/api.types';
import type { NotificationCenterOverview } from '../types/notificationCenter.types';
import { apiClient } from './apiClient';

/** Mirrors backend-crm/src/modules/notifications/notificationCenter.routes.ts (Channels and integrations admins). */
export const notificationCenterService = {
    /** The notification types, the roles for "Also notify", and whether email and browser notifications work. */
    async overview(): Promise<NotificationCenterOverview> {
        return (await apiClient.get<ApiResponse<NotificationCenterOverview>>('/api/admin/notifications')).data;
    },
};
