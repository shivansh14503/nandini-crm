import type { MergeCatalog, MergeRenderResult } from '../lib/merge-fields/mergeFields';
import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';

/** A CRM module key (`leads`, `partner-companies`) or `general` for texts that aren't about a record. */
export type MergeFieldsModule = string;

const path = (module: MergeFieldsModule) => `/api/admin/merge-fields/${encodeURIComponent(module)}`;

/**
 * Merge fields (/api/admin/merge-fields, admins only; admin plan F-04): the `{{…}}` fields a module's texts can use,
 * and a server preview of a text filled from a record (or sample values). The shared core in lib/merge-fields fills
 * texts the same way in the app.
 */
export const mergeFieldsService = {
    async catalog(module: MergeFieldsModule): Promise<MergeCatalog> {
        const res = await apiClient.get<ApiResponse<MergeCatalog>>(path(module));
        return res.data;
    },
    async preview(module: MergeFieldsModule, text: string, recordId?: string): Promise<MergeRenderResult> {
        const res = await apiClient.post<ApiResponse<MergeRenderResult>>(`${path(module)}/preview`, { text, ...(recordId ? { recordId } : {}) });
        return res.data;
    },
};
