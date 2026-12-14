import { apiClient } from './apiClient';
import type { ApiResponse } from '@/types/api.types';
import type { RecordPickerSettings } from '@/types/recordPickers.types';

/** Record pickers (CRM-496): backend modules/record-pickers/recordPickers.routes.ts. The settings are an admin setting. */
export const recordPickersService = {
    async settings(): Promise<RecordPickerSettings> {
        return (await apiClient.get<ApiResponse<RecordPickerSettings>>('/api/record-pickers/settings')).data;
    },
};
