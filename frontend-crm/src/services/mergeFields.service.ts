import type { MergeCatalog } from '../lib/merge-fields/mergeFields';
import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';

/** A CRM module key (`leads`, `contacts`) or `general` for texts that aren't about a record. */
export type MergeFieldsModule = string;

const path = (module: MergeFieldsModule) => `/api/admin/merge-fields/${encodeURIComponent(module)}`;

/**
 * Merge fields (/api/admin/merge-fields, admins only; admin plan F-04): the `{{…}}` fields a module's texts can use.
 * The shared core in lib/merge-fields fills texts in the app.
 */
export const mergeFieldsService = {
    async catalog(module: MergeFieldsModule): Promise<MergeCatalog> {
        const res = await apiClient.get<ApiResponse<MergeCatalog>>(path(module));
        return res.data;
    },
};
