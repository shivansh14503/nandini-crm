import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';
import type { ImportEntityType } from '../components/common/import/types';
import type { DuplicateMatch } from '../types/duplicates.types';

/** Single source of truth: the import wizard's entity list. */
export type ImportEntity = ImportEntityType;

export interface ImportRowFailure {
    rowNumber: number;
    errors: string[];
    /** A row a duplicate rule refused (Block): the records it matched, shown with a link to each. */
    matches?: DuplicateMatch[];
}

/**
 * What the import does with a row that looks like an existing record (a duplicate rule set to Warn, DAT-01): skip it
 * (listed with its matches) or create it anyway, the matches recorded in the audit log. Block rules always fail the row.
 */
export type ImportDuplicateMode = 'skip' | 'create';

export const DEFAULT_IMPORT_DUPLICATE_MODE: ImportDuplicateMode = 'skip';

/**
 * A row skipped because it looks like an existing record (matches the user can't open carry no record details), or in
 * update mode because it matches no record (`kind: 'unmatched'`, with why).
 */
export interface ImportSkippedRow {
    rowNumber: number;
    matches: DuplicateMatch[];
    /** Missing on imports before DAT-04 PR B: a possible duplicate. */
    kind?: 'duplicate' | 'unmatched';
    reasons?: string[];
}

/** Update mode (DAT-04): the key each row finds its existing record by. Mirrors backend importMatch.ts. */
export type ImportMatchBy = 'number' | 'email' | 'mobile';

export interface ImportMatch {
    by: ImportMatchBy;
    /** Also add the rows that match no record (needs Create); off: they are skipped. */
    addUnmatched: boolean;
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
    /** Update mode: rows that changed their record / matched one and changed nothing. */
    updated?: number;
    unchanged?: number;
    /** The owner cancelled it part-way; rows imported before that stay. */
    cancelled?: boolean;
    /**
     * Read back from the import's history (DAT-04, the job was gone): `failed` / `skipped` list only the first 500 rows.
     * The job's `failedCount` / `skippedCount` are the totals.
     */
    listTruncated?: boolean;
}

/** POST /api/import/:entity: queued in the background (202) or, when the queue is down, run immediately (200). */
export type ImportStart =
    | { status: 'queued'; importId: string; total: number }
    | { status: 'completed'; importId: string; result: ImportResult };

export interface ImportJob {
    importId: string;
    entity: ImportEntity;
    total: number;
    /**
     * BullMQ state (waiting | active | completed | failed | delayed …), or `cancelled` for a queued import removed by
     * Cancel. When the queue no longer has the job (run without the queue, older than 24 h, Redis down) the server
     * answers from the import's history row (DAT-04 `ImportRun`) in the same states: an interrupted import (the server
     * stopped mid-import) is `failed` with its counts so far, a finished one `completed` with its `result` (row lists
     * from the first 500 kept rows).
     */
    state: string;
    /** 0–100: processed / total. */
    progress: number;
    /** Live counts while the rows run. */
    processed: number;
    created: number;
    failedCount: number;
    /** Rows skipped (possible duplicates, or no matching record in update mode) so far; missing on older servers. */
    skippedCount?: number;
    /** Update mode: rows that updated / matched without changing a record so far. */
    updatedCount?: number;
    unchangedCount?: number;
    cancelRequested: boolean;
    result?: ImportResult;
    failedReason?: string;
}

/** The API's limits on `headers` (≤500, each ≤255 characters) and `mapping` (≤300 entries, keys ≤200 characters). */
const MAX_HEADERS = 500;
const MAX_HEADER_LENGTH = 255;
const MAX_MAPPING_ENTRIES = 300;
const MAX_FIELD_KEY_LENGTH = 200;

/** The headers and the mapped fields (unmapped ones dropped) within the API's limits, for `start`. */
export function importMappingSnapshot(headers: readonly string[], mapping: Record<string, string>): { headers: string[]; mapping: Record<string, string> } {
    return {
        headers: headers.slice(0, MAX_HEADERS).map((h) => h.slice(0, MAX_HEADER_LENGTH)),
        mapping: Object.fromEntries(
            Object.entries(mapping)
                .filter(([key, header]) => Boolean(header) && key.length <= MAX_FIELD_KEY_LENGTH)
                .slice(0, MAX_MAPPING_ENTRIES)
                .map(([key, header]) => [key, header.slice(0, MAX_HEADER_LENGTH)])
        ),
    };
}

/** What an update import would do with a row (DAT-04 PR C): mirrors backend-crm imports/import.preview.ts. */
export type ImportPreviewAction = 'create' | 'update' | 'unchanged' | 'skip' | 'fail';

export interface ImportPreviewChange {
    key: string;
    label: string;
    from: string;
    to: string;
}

export interface ImportPreviewRow {
    rowNumber: number;
    action: ImportPreviewAction;
    match?: { id: string; code: string | null; name: string };
    reasons?: string[];
    /** Update rows among the first `changesListed`: what the row would change. */
    changes?: ImportPreviewChange[];
}

export interface ImportPreview {
    counts: Record<ImportPreviewAction, number>;
    rows: ImportPreviewRow[];
    /** Update rows whose changes were read (the first 200); later ones are counted as updates. */
    changesListed: number;
}

export const importService = {
    async start(
        entity: ImportEntity,
        rows: { rowNumber: number; values: Record<string, string> }[],
        options: {
            fileName?: string;
            duplicates?: { onWarn: ImportDuplicateMode };
            /** Update mode (DAT-04): find each row's existing record by this key and edit it. */
            match?: ImportMatch;
            /**
             * The file's column headers and the wizard's mapping (`{ fieldKey: header }`), kept on the import's history
             * row (DAT-04): shown in Import history, and recalled for the next file with the same headers.
             */
            headers?: string[];
            mapping?: Record<string, string>;
        } = {}
    ): Promise<ImportStart> {
        const res = await apiClient.post<ApiResponse<ImportStart>>(`/api/import/${entity}`, { rows, ...options });
        return res.data;
    },

    /** What an update import would do with each row, nothing written (DAT-04 PR C). */
    async preview(entity: ImportEntity, rows: { rowNumber: number; values: Record<string, string> }[], match: ImportMatch, signal?: AbortSignal): Promise<ImportPreview> {
        const res = await apiClient.post<ApiResponse<ImportPreview>>(`/api/import/${entity}/preview`, { rows, match }, { signal });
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
