import type { ApiResponse } from '../types/api.types';
import type { CrmModuleKey } from '../types/formConfig.types';
import type { RecycleBinPage, RecycleBinRestoreOutcome } from '../types/recycleBin.types';
import { apiClient } from './apiClient';

const BASE = '/api/admin/recycle-bin';

export interface RecycleBinQuery {
    module: CrmModuleKey;
    search?: string;
    page: number;
    limit: number;
}

/** Admin › Data › Recycle bin (DAT-06): backend modules/recycle-bin/recycleBin.routes.ts. */
export const recycleBinService = {
    async list(q: RecycleBinQuery): Promise<RecycleBinPage> {
        const params = new URLSearchParams({ module: q.module, page: String(q.page), limit: String(q.limit) });
        if (q.search?.trim()) params.set('search', q.search.trim());
        return (await apiClient.get<ApiResponse<RecycleBinPage>>(`${BASE}?${params.toString()}`)).data;
    },
    async counts(): Promise<Record<string, number>> {
        return (await apiClient.get<ApiResponse<Record<string, number>>>(`${BASE}/counts`)).data;
    },
    async restore(module: CrmModuleKey, ids: string[]): Promise<RecycleBinRestoreOutcome> {
        return (await apiClient.post<ApiResponse<RecycleBinRestoreOutcome>>(`${BASE}/restore`, { module, ids })).data;
    },
};
