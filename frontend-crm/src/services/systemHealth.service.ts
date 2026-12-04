import type { ApiResponse } from '../types/api.types';
import type { BackupStatus, RestoreDrillDto, RestoreDrillInput, StorageStatus } from '../types/systemHealth.types';
import { apiClient } from './apiClient';

/** Mirrors backend-crm/src/modules/system-health/systemHealth.routes.ts (/api/admin/system-health, Monitoring admins). */

const BASE = '/api/admin/system-health';

export const systemHealthService = {
    /** Database size, files, biggest tables, audit log growth and history (read live; the API caches it for 60 s). */
    async storage(): Promise<StorageStatus> {
        return (await apiClient.get<ApiResponse<StorageStatus>>(`${BASE}/storage`)).data;
    },
    /** Last full / differential / log backups from msdb, recent backups and restore drills. */
    async backups(): Promise<BackupStatus> {
        return (await apiClient.get<ApiResponse<BackupStatus>>(`${BASE}/backups`)).data;
    },
    /** 400 VALIDATION_ERROR with per-field messages (paths `performedOn`, `restoreMinutes`…). */
    async recordRestoreDrill(input: RestoreDrillInput): Promise<RestoreDrillDto> {
        return (await apiClient.post<ApiResponse<RestoreDrillDto>>(`${BASE}/restore-drills`, input)).data;
    },
};
