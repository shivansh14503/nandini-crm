import type { ApiResponse } from '../types/api.types';
import type { BackupStatus, Diagnostics, RestoreDrillDto, RestoreDrillInput, StorageStatus } from '../types/systemHealth.types';
import { apiClient } from './apiClient';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';

/** Mirrors backend-crm/src/modules/system-health/systemHealth.routes.ts (/api/admin/system-health, Monitoring admins). */

const BASE = '/api/admin/system-health';
/** The bundle runs every check (the PDF one can take 20 s on its first start). */
const BUNDLE_TIMEOUT_MS = 60_000;

export const systemHealthService = {
    /** Database size, files, biggest tables, audit log growth and history (read live; the API caches it for 60 s). */
    async storage(): Promise<StorageStatus> {
        return (await apiClient.get<ApiResponse<StorageStatus>>(`${BASE}/storage`)).data;
    },
    /** Last full / differential / log backups from msdb, recent backups and restore drills. */
    async backups(): Promise<BackupStatus> {
        return (await apiClient.get<ApiResponse<BackupStatus>>(`${BASE}/backups`)).data;
    },
    /** Status of each service, versions, migrations and readiness checks (SYS-03); a dead service is a line, never an error. */
    async diagnostics(): Promise<Diagnostics> {
        return (await apiClient.get<ApiResponse<Diagnostics>>(`${BASE}/diagnostics`)).data;
    },
    /** Drops every Redis cache key; answers how many. */
    async clearCaches(): Promise<{ keys: number }> {
        return (await apiClient.post<ApiResponse<{ keys: number }>>(`${BASE}/clear-caches`, {})).data;
    },
    /** The diagnostic bundle (JSON, secrets removed) as a file. */
    async diagnosticBundle(): Promise<{ blob: Blob; fileName: string }> {
        const res = await fetchBinary(`${BASE}/diagnostics/bundle`, { method: 'GET', accept: 'application/json' }, { timeoutMs: BUNDLE_TIMEOUT_MS, timeoutMessage: 'The diagnostic bundle took too long. Try again.' });
        return { blob: await res.blob(), fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), 'nandini-crm-diagnostics.json') };
    },
    /** 400 VALIDATION_ERROR with per-field messages (paths `performedOn`, `restoreMinutes`…). */
    async recordRestoreDrill(input: RestoreDrillInput): Promise<RestoreDrillDto> {
        return (await apiClient.post<ApiResponse<RestoreDrillDto>>(`${BASE}/restore-drills`, input)).data;
    },
};
