import type { AdminAreaKey, AdminSettingDto } from '../types/adminSettings.types';
import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';

const BASE = '/api/admin/settings';
const path = (key: string) => `${BASE}/${encodeURIComponent(key)}`;

/**
 * Company settings of the settings registry (/api/admin/settings, admins only). Saves and resets carry the version the
 * screen showed (`clientVersion`); a newer saved version answers 409 SETTING_VERSION_CONFLICT.
 */
export const adminSettingsService = {
    async list(area?: AdminAreaKey): Promise<AdminSettingDto[]> {
        const res = await apiClient.get<ApiResponse<AdminSettingDto[]>>(area ? `${BASE}?area=${encodeURIComponent(area)}` : BASE);
        return res.data;
    },
    async get<T>(key: string): Promise<AdminSettingDto<T>> {
        const res = await apiClient.get<ApiResponse<AdminSettingDto<T>>>(path(key));
        return res.data;
    },
    async save<T>(key: string, value: T, clientVersion: number | null): Promise<AdminSettingDto<T>> {
        const res = await apiClient.put<ApiResponse<AdminSettingDto<T>>>(path(key), { value, clientVersion });
        return res.data;
    },
    async reset<T>(key: string, clientVersion: number | null): Promise<AdminSettingDto<T>> {
        const res = await apiClient.delete<ApiResponse<AdminSettingDto<T>>>(path(key), {
            body: JSON.stringify({ clientVersion }),
        });
        return res.data;
    },
};
