import type { ApiResponse } from '../types/api.types';
import type { BusinessHoursPreview, BusinessHoursSettings } from '../types/businessHours.types';
import { apiClient } from './apiClient';

/** Admin › Company › Business hours (ORG-02): backend modules/business-hours/businessHours.routes.ts. */
export const businessHoursService = {
    /** How the hours work out: the saved hours, or `hours` (unsaved changes on screen). */
    async preview(hours?: BusinessHoursSettings): Promise<BusinessHoursPreview> {
        return (await apiClient.post<ApiResponse<BusinessHoursPreview>>('/api/admin/business-hours/preview', hours ? { hours } : {})).data;
    },
};
