import type { ApiResponse } from '../types/api.types';
import type {
    MassActionDto,
    MassActionModule,
    MassCriteria,
    MassFieldsResponse,
    MassPreview,
    StartMassActionBody,
    BulkFieldsResponse,
    StartBulkUpdateBody,
} from '../types/massActions.types';
import { apiClient } from './apiClient';

/** Admin › Mass Update (DAT-03). Mirrors backend-crm/src/modules/mass-actions (/api/admin/mass-actions, Data area). */

const BASE = '/api/admin/mass-actions';

export const massActionsService = {
    /** The module's owner label and the fields "Set a field" may change. */
    async fields(module: MassActionModule): Promise<MassFieldsResponse> {
        return (await apiClient.get<ApiResponse<MassFieldsResponse>>(`${BASE}/fields`, { params: { module } })).data;
    },
    /** How many records the criteria select, and the first 10 of them. */
    async preview(module: MassActionModule, criteria: MassCriteria, signal?: AbortSignal): Promise<MassPreview> {
        return (await apiClient.post<ApiResponse<MassPreview>>(`${BASE}/preview`, { module, criteria: { conditions: criteria.conditions } }, { signal })).data;
    },
    /** Starts a run (202): the ids are frozen now and the work runs in the background. */
    async start(body: StartMassActionBody): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(BASE, body)).data;
    },
    /** Recent runs of every admin, newest first. */
    async list(limit = 20): Promise<MassActionDto[]> {
        const payload = (await apiClient.get<ApiResponse<{ data: MassActionDto[] } | MassActionDto[]>>(BASE, { params: { limit } })).data;
        return Array.isArray(payload) ? payload : (payload?.data ?? []);
    },
    /** One run with its per-record failures and skips. */
    async get(id: string): Promise<MassActionDto> {
        return (await apiClient.get<ApiResponse<MassActionDto>>(`${BASE}/${encodeURIComponent(id)}`)).data;
    },
    /** A queued run is cancelled at once; a running one stops after its current chunk. */
    async cancel(id: string): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(`${BASE}/${encodeURIComponent(id)}/cancel`)).data;
    },
    /** Starts the undo run of any run (CRM-469); returns the undo run. */
    async undo(id: string): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(`${BASE}/${encodeURIComponent(id)}/undo`)).data;
    },
};

const BULK = '/api/mass-actions';

/** A list's Bulk action › Bulk update (CRM-467): /api/mass-actions, the module's Edit right. */
export const bulkUpdateService = {
    /** The Bulk update dialog's fields in form order (hidden ones flagged) and whether the form offers it. */
    async fields(module: MassActionModule): Promise<BulkFieldsResponse> {
        return (await apiClient.get<ApiResponse<BulkFieldsResponse>>(`${BULK}/bulk-update/fields`, { params: { module } })).data;
    },
    /** Starts the run (202) over the selected ids; it runs in the background. */
    async start(body: StartBulkUpdateBody): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(`${BULK}/bulk-update`, body)).data;
    },
    /** The user's own run with its per-record results. */
    async get(id: string): Promise<MassActionDto> {
        return (await apiClient.get<ApiResponse<MassActionDto>>(`${BULK}/${encodeURIComponent(id)}`)).data;
    },
    async cancel(id: string): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(`${BULK}/${encodeURIComponent(id)}/cancel`)).data;
    },
    /** Starts the undo run of the user's own bulk update (CRM-469); returns the undo run. */
    async undo(id: string): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(`${BULK}/${encodeURIComponent(id)}/undo`)).data;
    },
};
