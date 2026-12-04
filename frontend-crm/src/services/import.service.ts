import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';
import type { ImportEntityType } from '../components/common/import/types';
import type { DuplicateMatch } from '../types/duplicates.types';

/** Single source of truth: the import wizard's entity list. */
export type ImportEntity = ImportEntityType;

export interface ImportRowFailure {
    rowNumber: number;
    errors: string[];
}

/**
 * What the import does with a row that looks like an existing record (a duplicate rule set to Warn, DAT-01): skip it
 * (listed with its matches) or create it anyway, the matches recorded in the audit log. Block rules always fail the row.
 */
export type ImportDuplicateMode = 'skip' | 'create';

export const DEFAULT_IMPORT_DUPLICATE_MODE: ImportDuplicateMode = 'skip';

/** A row skipped because it looks like an existing record; matches the user can't open carry no record details. */
export interface ImportSkippedRow {
    rowNumber: number;
    matches: DuplicateMatch[];
}

export interface ImportResult {
    importId: string;
    entity: ImportEntity;
    total: number;
    /** Rows the import got through (equals `total` unless cancelled; missing on imports from before this field). */
    processed?: number;
    created: number;
    failed: ImportRowFailure[];
    /** Rows skipped as possible duplicates (`duplicates.onWarn: 'skip'`); missing on imports from before DAT-01 PR B. */
    skipped?: ImportSkippedRow[];
    /** Rows created despite possible duplicates (`duplicates.onWarn: 'create'`, audited); counted in `created`. */
    warnedCreated?: number;
    /** The owner cancelled it part-way; rows imported before that stay. */
    cancelled?: boolean;
}

/** POST /api/import/:entity: queued in the background (202) or, when the queue is down, run immediately (200). */
export type ImportStart =
    | { status: 'queued'; importId: string; total: number }
    | { status: 'completed'; importId: string; result: ImportResult };

export interface ImportJob {
    importId: string;
    entity: ImportEntity;
    total: number;
    /** BullMQ state (waiting | active | completed | failed | delayed …), or `cancelled` for a queued import removed by Cancel. */
    state: string;
    /** 0–100: processed / total. */
    progress: number;
    /** Live counts while the rows run. */
    processed: number;
    created: number;
    failedCount: number;
    /** Rows skipped as possible duplicates so far (the processor's `ImportProgress.skipped`); missing on older servers. */
    skippedCount?: number;
    cancelRequested: boolean;
    result?: ImportResult;
    failedReason?: string;
}

export const importService = {
    async start(
        entity: ImportEntity,
        rows: { rowNumber: number; values: Record<string, string> }[],
        options: { fileName?: string; duplicates?: { onWarn: ImportDuplicateMode } } = {}
    ): Promise<ImportStart> {
        const res = await apiClient.post<ApiResponse<ImportStart>>(`/api/import/${entity}`, { rows, ...options });
        return res.data;
    },

    async job(importId: string): Promise<ImportJob> {
        const res = await apiClient.get<ApiResponse<ImportJob>>(`/api/import/jobs/${importId}`);
        return res.data;
    },

    /** Removes a queued import, or stops a running one before its next row (rows already imported stay). */
    async cancel(importId: string): Promise<ImportJob> {
        const res = await apiClient.post<ApiResponse<ImportJob>>(`/api/import/jobs/${importId}/cancel`, {});
        return res.data;
    },
};
