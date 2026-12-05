import type { ImportEntityType } from '@/components/common/import/types';
import type { DuplicateMatch } from './duplicates.types';

/**
 * Admin › Data › Import history (DAT-04 PR A, Jira CRM-261). Mirrors backend-crm/src/modules/imports
 * (importHistory.routes.ts / importRun.store.ts, `/api/admin/imports`, Data admin area): one `ImportRun` per bulk import
 * of the import wizard, plus the user imports of Admin › Users › Bulk add (SEC-11b), listed read-only.
 */

/** A module of the import wizard, or `users` (Admin › Users › Bulk add; listed only to admins with the Users area too). */
export type ImportRunEntity = ImportEntityType | 'users';

export const IMPORT_RUN_STATUSES = ['queued', 'running', 'completed', 'cancelled', 'failed', 'interrupted'] as const;
/** `interrupted`: the server stopped mid-import (a restart); rows written before that stay. Imports are not resumed. */
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];

/** "Undo this import" (PR D): null until an undo is asked for. */
export type ImportUndoStatus = 'queued' | 'running' | 'undone' | 'partly_undone' | 'undo_failed';

/** Add new records (today), or update existing records found by `matchBy` (PR B). */
export type ImportRunMode = 'add' | 'update';

/** How update mode finds the existing record (PR B): record number, email, mobile, or the partner company's name. */
export type ImportMatchBy = 'number' | 'email' | 'mobile' | 'name';

/** One import in the history list. Counts are rows of the file the wizard sent (rows failing its preview are not sent). */
export interface ImportRunDto {
    /** = importId = the audit `requestId` of every entry the import wrote. */
    id: string;
    entity: ImportRunEntity;
    fileName: string | null;
    mode: ImportRunMode;
    /** Rows that look like existing records (duplicate rules set to Warn): `skip`, or `create` anyway (audited). */
    onWarn: 'skip' | 'create';
    matchBy: ImportMatchBy | null;
    addUnmatched: boolean;
    mappingName: string | null;
    status: ImportRunStatus;
    total: number;
    processed: number;
    created: number;
    updated: number;
    unchanged: number;
    /** Possible duplicates skipped, plus (update mode) rows that matched no record. */
    skipped: number;
    failed: number;
    /** Of `created`, rows created despite possible duplicates. */
    warnedCreated: number;
    message: string | null;
    requestedBy: string;
    /** Display name of `requestedBy`, when the server sends it. */
    requestedByName: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    undoStatus: ImportUndoStatus | null;
    undoProcessed: number;
    undoTotal: number;
    undoRequestedBy: string | null;
    undoRequestedAt: string | null;
    undoFinishedAt: string | null;
}

/** What happened to one listed row (the first 500 failed / skipped rows, plus updated rows while under the cap). */
export interface ImportRunRowDetail {
    rowNumber: number;
    /** `failed`, `skipped_duplicate`, `skipped_unmatched`, `updated`, `unchanged`, `created`… */
    outcome: string;
    /** Why, in words that name no other record. */
    reasons: string[];
    /**
     * What a row skipped as a possible duplicate, or failed on a Block rule, matched: the rule, field and the row's own
     * value, never the record matched (`redacted`, no id, number or name), whoever reads it.
     */
    matches?: DuplicateMatch[];
    recordId?: string | null;
    code?: string | null;
}

/** One item of an undo (PR D): `label` names the record; `outcome` deleted | reverted | partial | kept | already | failed. */
export interface ImportUndoItemDetail {
    item: string;
    label: string | null;
    outcome: string;
    reason: string | null;
}

export interface ImportUndoCounts {
    deleted: number;
    reverted: number;
    partial: number;
    kept: number;
    already: number;
    failed: number;
}

/** GET /api/admin/imports/:id: the run with its options, mapping snapshot, listed rows and undo state. */
export interface ImportRunDetailsDto extends ImportRunDto {
    /** `{ fieldKey: file header }` as mapped in the wizard (null for imports that sent no mapping). */
    mapping: Record<string, string> | null;
    details: ImportRunRowDetail[];
    undoCounts: ImportUndoCounts | null;
    undoDetails: ImportUndoItemDetail[];
    undoOptions: { deleteChanged?: boolean } | null;
}

export interface ImportHistoryPage {
    items: ImportRunDto[];
    nextCursor: string | null;
}

export interface ImportHistoryFilters {
    entity?: ImportRunEntity | null;
    requestedBy?: string | null;
    status?: ImportRunStatus | null;
}

/** A run still writing rows. */
export const isImportRunActive = (run: Pick<ImportRunDto, 'status'>): boolean => run.status === 'queued' || run.status === 'running';

/** A run whose undo is still going (PR D). */
export const isImportUndoActive = (run: Pick<ImportRunDto, 'undoStatus'>): boolean => run.undoStatus === 'queued' || run.undoStatus === 'running';
