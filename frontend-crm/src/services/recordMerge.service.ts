import type { ApiResponse } from '../types/api.types';
import type {
    MergeModule,
    MergePreview,
    MergeRequest,
    MergeResult,
    MergeUndoPlan,
    MergeUndoResult,
    RecordMergeDto,
    RecordMergeHistoryPage,
    RecordMergeMovesPage,
} from '../types/recordMerge.types';
import { ApiClientError, apiClient } from './apiClient';

/**
 * Record merge (DAT-02, Jira CRM-260): /api/record-merge (docs/api-plan.md §2.10). Used only by Admin › Data ›
 * Duplicates and the Audit Log (owner decision 2026-12-04: nothing on forms, record drawers or lists). Every route
 * needs the Data admin area, plus module Edit and edit access to both records for a merge.
 */

const BASE = '/api/record-merge';

/** 409: a record changed since the preview; preview again (the dialog keeps the picks that still apply). */
export const MERGE_STALE = 'MERGE_STALE';
/** 404 on GET /:id of a lead, contact or organization merged away; `details.merged` names the surviving record. */
export const RECORD_MERGED = 'RECORD_MERGED';

/** The API's error code, when the error came from the API. */
export const apiErrorCode = (err: unknown): string | undefined => (err instanceof ApiClientError ? err.details?.code : undefined);

/** A 404 RECORD_MERGED carrying the surviving record (`details.merged`). */
export function isRecordMerged(err: unknown): err is ApiClientError & { details: { merged: NonNullable<NonNullable<ApiClientError['details']>['merged']> } } {
    return err instanceof ApiClientError && err.status === 404 && err.details?.code === RECORD_MERGED && Boolean(err.details.merged?.id);
}

/** Unwraps `{ success, data }`; tolerates a bare body. */
function unwrap<T>(res: ApiResponse<T> | T): T {
    return res && typeof res === 'object' && 'data' in (res as object) && 'success' in (res as object) ? (res as ApiResponse<T>).data : (res as T);
}

function normalisePreview(p: MergePreview): MergePreview {
    return {
        ...p,
        fields: p.fields ?? [],
        groups: p.groups ?? [],
        emails: p.emails ?? [],
        defaults: p.defaults ?? {},
        related: p.related ?? [],
        blockers: p.blockers ?? [],
        warnings: p.warnings ?? [],
        estimatedRows: Number(p.estimatedRows) || 0,
        mode: p.mode === 'job' ? 'job' : 'inline',
    };
}

function normaliseMerge(m: RecordMergeDto): RecordMergeDto {
    return { ...m, estimatedRows: Number(m.estimatedRows) || 0, movedRows: Number(m.movedRows) || 0 };
}

export const recordMergeService = {
    /** The two records side by side: fields, phones, emails, what moves, blockers and warnings. */
    async preview(body: { module: MergeModule; survivorId: string; loserId: string }, signal?: AbortSignal): Promise<MergePreview> {
        return normalisePreview(unwrap(await apiClient.post<ApiResponse<MergePreview>>(`${BASE}/preview`, body, { signal })));
    },

    /** Merges the loser into the survivor; `duplicateAck` confirms DAT-01 warnings against third records. */
    async merge(body: MergeRequest, options?: { duplicateAck?: string[] }): Promise<MergeResult> {
        return unwrap(await apiClient.post<ApiResponse<MergeResult>>(BASE, body, { duplicateAck: options?.duplicateAck }));
    },

    /** One merge: status, progress, counts, the survivor's changed fields and the merged-away record's snapshot. */
    async get(mergeId: string, signal?: AbortSignal): Promise<RecordMergeDto> {
        return normaliseMerge(unwrap(await apiClient.get<ApiResponse<RecordMergeDto>>(`${BASE}/${encodeURIComponent(mergeId)}`, { signal })));
    },

    /** The rows the merge changed (its manifest), 200 a page, oldest first. */
    async moves(mergeId: string, cursor: string | null, signal?: AbortSignal): Promise<RecordMergeMovesPage> {
        const params: Record<string, string> = { moves: '1' };
        if (cursor) params.cursor = cursor;
        const run = unwrap(await apiClient.get<ApiResponse<RecordMergeDto & { moves?: RecordMergeMovesPage }>>(`${BASE}/${encodeURIComponent(mergeId)}`, { params, signal }));
        return { items: run?.moves?.items ?? [], nextCursor: run?.moves?.nextCursor ?? null };
    },

    /** Merges of a module (or of one record, as survivor or loser), newest first. */
    async history(params: { module?: MergeModule; recordId?: string; cursor?: string | null }, signal?: AbortSignal): Promise<RecordMergeHistoryPage> {
        const query: Record<string, string> = {};
        if (params.module) query.module = params.module;
        if (params.recordId) query.recordId = params.recordId;
        if (params.cursor) query.cursor = params.cursor;
        const page = unwrap(await apiClient.get<ApiResponse<RecordMergeHistoryPage | RecordMergeDto[]>>(BASE, { params: query, signal }));
        if (Array.isArray(page)) return { items: page.map(normaliseMerge), nextCursor: null };
        return { items: (page?.items ?? []).map(normaliseMerge), nextCursor: page?.nextCursor ?? null };
    },

    /** Resumes a background merge (`failed`) or undo (`undo_failed`) that stopped, from its phase. */
    async retry(mergeId: string): Promise<RecordMergeDto | null> {
        return unwrap(await apiClient.post<ApiResponse<RecordMergeDto | null>>(`${BASE}/${encodeURIComponent(mergeId)}/retry`)) ?? null;
    },

    /** What an undo would put back (409 MERGE_UNDO_* / ALREADY_REVERSED when it can't). */
    async undoPlan(mergeId: string, signal?: AbortSignal): Promise<MergeUndoPlan> {
        const plan = unwrap(await apiClient.get<ApiResponse<MergeUndoPlan>>(`${BASE}/${encodeURIComponent(mergeId)}/undo`, { signal }));
        return { ...plan, fields: plan?.fields ?? [], rows: plan?.rows ?? [], recreate: Number(plan?.recreate) || 0 };
    },

    /** Undoes the merge: the ticked survivor fields go back, the merged-away record comes back with its related records. */
    async undo(mergeId: string, body: { fields: string[]; acceptConflicts?: boolean }): Promise<MergeUndoResult> {
        return unwrap(await apiClient.post<ApiResponse<MergeUndoResult>>(`${BASE}/${encodeURIComponent(mergeId)}/undo`, body));
    },
};
