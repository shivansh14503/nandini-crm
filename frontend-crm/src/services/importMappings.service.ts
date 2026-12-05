import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';
import type { ImportDuplicateMode, ImportEntity, ImportMatchBy } from './import.service';

/**
 * Saved column mappings of the import wizard (DAT-04 PR E, `/api/import/mappings`): the user's own named mappings and
 * shared ones published by Data admins. Mirrors backend-crm imports/importMappings.service.ts.
 */

/** The wizard choices saved with a mapping. */
export interface ImportMappingOptions {
    mode?: 'add' | 'update';
    matchBy?: ImportMatchBy;
    addUnmatched?: boolean;
    onWarn?: ImportDuplicateMode;
}

export interface SavedImportMapping {
    id: string;
    entity: ImportEntity;
    name: string;
    shared: boolean;
    owner: string;
    /** sha256 of the sorted, normalised headers it was saved from. */
    headersKey: string;
    headers: string[];
    /** `{ fieldKey: header }`. */
    mapping: Record<string, string>;
    options: ImportMappingOptions | null;
    updatedAt: string;
    lastUsedAt: string;
    /** The user may rename, change or delete it. */
    canEdit: boolean;
}

/** The user's last mapping for a set of headers, from their own imports. */
export interface RecentImportMapping {
    headersKey: string;
    mapping: Record<string, string>;
    fileName: string | null;
    usedAt: string;
}

export interface ImportMappingList {
    items: SavedImportMapping[];
    recent: RecentImportMapping[];
}

export interface ImportMappingInput {
    name: string;
    shared?: boolean;
    headers: string[];
    mapping: Record<string, string>;
    options?: ImportMappingOptions;
}

export const importMappingsService = {
    async list(entity: ImportEntity): Promise<ImportMappingList> {
        const res = await apiClient.get<ApiResponse<ImportMappingList>>(`/api/import/mappings?entity=${encodeURIComponent(entity)}`);
        return res.data;
    },

    async create(entity: ImportEntity, input: ImportMappingInput): Promise<SavedImportMapping> {
        const res = await apiClient.post<ApiResponse<SavedImportMapping>>('/api/import/mappings', { entity, ...input });
        return res.data;
    },

    /** `updatedAt` is the one the user read: a mapping changed since then answers 409 STALE_WRITE. */
    async update(id: string, changes: Partial<ImportMappingInput> & { updatedAt: string }): Promise<SavedImportMapping> {
        const res = await apiClient.patch<ApiResponse<SavedImportMapping>>(`/api/import/mappings/${encodeURIComponent(id)}`, changes);
        return res.data;
    },

    async remove(id: string): Promise<void> {
        await apiClient.delete<unknown>(`/api/import/mappings/${encodeURIComponent(id)}`);
    },
};
