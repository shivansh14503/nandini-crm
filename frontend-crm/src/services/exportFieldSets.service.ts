import type { ApiResponse } from '../types/api.types';
import type { CrmModuleKey } from '../types/formConfig.types';
import { apiClient } from './apiClient';

/**
 * Export field sets (DAT-05 PR B, Admin › Data › Export fields): named, ordered column lists per module for the
 * server-built CSV / Excel list exports. Backend modules/exports/exportFieldSets.service.ts.
 */

export interface ExportFieldSet {
    id: string;
    module: CrmModuleKey;
    name: string;
    /** Column keys: a built-in field's key, `customFields.<key>`, or `record.<name>`. */
    fieldKeys: string[];
    isDefault: boolean;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
}

/** A column the module can export. */
export interface ExportColumnOption {
    key: string;
    label: string;
    /** The form tab it's on, or `Record` for record number / created / modified. */
    group: string;
}

export interface ExportFieldSetInput {
    name: string;
    fieldKeys: string[];
    isDefault: boolean;
}

const BASE = '/api/admin/exports/field-sets';

export const exportFieldSetsService = {
    list: async (module: CrmModuleKey): Promise<ExportFieldSet[]> => (await apiClient.get<ApiResponse<ExportFieldSet[]>>(`${BASE}?module=${encodeURIComponent(module)}`)).data,
    columns: async (module: CrmModuleKey): Promise<ExportColumnOption[]> =>
        (await apiClient.get<ApiResponse<ExportColumnOption[]>>(`${BASE}/columns?module=${encodeURIComponent(module)}`)).data,
    create: async (module: CrmModuleKey, input: ExportFieldSetInput): Promise<ExportFieldSet> =>
        (await apiClient.post<ApiResponse<ExportFieldSet>>(BASE, { module, ...input })).data,
    update: async (id: string, changes: Partial<ExportFieldSetInput> & { updatedAt: string }): Promise<ExportFieldSet> =>
        (await apiClient.patch<ApiResponse<ExportFieldSet>>(`${BASE}/${encodeURIComponent(id)}`, changes)).data,
    remove: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(`${BASE}/${encodeURIComponent(id)}`);
    },
};
