import type { ApiResponse } from '../types/api.types';
import type {
    ImportHistoryFilters,
    ImportHistoryPage,
    ImportRunDetailsDto,
    ImportRunDto,
    ImportRunRowDetail,
    ImportUndoCounts,
    ImportUndoItemDetail,
    ImportUndoOptions,
    ImportUndoPlan,
    ImportUndoSample,
    ImportUndoStatus,
} from '../types/importHistory.types';
import { apiClient } from './apiClient';

/**
 * Admin › Data › Import history (DAT-04 PR A, Jira CRM-261): `/api/admin/imports` (docs/api-plan.md, Import history).
 * Every route needs the Data admin area; user imports (`entity=users`) also need the Users area. The list (newest
 * first, cursor paging) and one run's details (PR A); "Undo this import" (PR D): its plan, starting it and stopping it.
 *
 * `own` (CRM-475): the same calls on `/api/import/runs`, the importer's own imports, open to any signed-in user (no
 * Data admin area): the import result's Undo and the import window's "Your imports".
 */

const BASE = '/api/admin/imports';
const OWN_BASE = '/api/import/runs';
/** The API's page limit. */
export const IMPORT_HISTORY_PAGE_SIZE = 50;

/** Unwraps `{ success, data }`; tolerates a bare body. */
function unwrap<T>(res: ApiResponse<T> | T): T {
    return res && typeof res === 'object' && 'data' in (res as object) && 'success' in (res as object) ? (res as ApiResponse<T>).data : (res as T);
}

const num = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);
const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** A JSON column sent as-is (a string) or already parsed. */
function json<T>(value: unknown): T | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value !== 'string') return value as T;
    try {
        return JSON.parse(value) as T;
    } catch {
        return null;
    }
}

type RawRun = Partial<ImportRunDto> & Record<string, unknown>;

function normaliseRun(raw: RawRun): ImportRunDto {
    return {
        id: String(raw.id ?? ''),
        entity: (raw.entity ?? 'leads') as ImportRunDto['entity'],
        fileName: str(raw.fileName),
        mode: raw.mode === 'update' ? 'update' : 'add',
        onWarn: raw.onWarn === 'create' ? 'create' : 'skip',
        matchBy: (str(raw.matchBy) as ImportRunDto['matchBy']) ?? null,
        addUnmatched: Boolean(raw.addUnmatched),
        mappingName: str(raw.mappingName),
        status: (raw.status ?? 'completed') as ImportRunDto['status'],
        total: num(raw.total),
        processed: num(raw.processed),
        created: num(raw.created),
        updated: num(raw.updated),
        unchanged: num(raw.unchanged),
        skipped: num(raw.skipped),
        failed: num(raw.failed),
        warnedCreated: num(raw.warnedCreated),
        message: str(raw.message),
        requestedBy: String(raw.requestedBy ?? ''),
        requestedByName: str(raw.requestedByName),
        createdAt: String(raw.createdAt ?? ''),
        startedAt: str(raw.startedAt),
        finishedAt: str(raw.finishedAt),
        undoStatus: (str(raw.undoStatus) as ImportRunDto['undoStatus']) ?? null,
        undoProcessed: num(raw.undoProcessed),
        undoTotal: num(raw.undoTotal),
        undoRequestedBy: str(raw.undoRequestedBy),
        undoRequestedAt: str(raw.undoRequestedAt),
        undoFinishedAt: str(raw.undoFinishedAt),
    };
}

function normaliseDetail(raw: Partial<ImportRunRowDetail> & { errors?: unknown; reason?: unknown }): ImportRunRowDetail {
    const reasons = Array.isArray(raw.reasons) ? raw.reasons : Array.isArray(raw.errors) ? raw.errors : typeof raw.reason === 'string' ? [raw.reason] : [];
    return {
        rowNumber: num(raw.rowNumber),
        outcome: String(raw.outcome ?? 'failed'),
        reasons: reasons.map(String).filter(Boolean),
        matches: Array.isArray(raw.matches) ? raw.matches : undefined,
        recordId: str(raw.recordId),
        code: str(raw.code),
    };
}

function normaliseDetails(raw: RawRun): ImportRunDetailsDto {
    const mapping = json<Record<string, string>>(raw.mapping ?? raw.mappingJson);
    const details = json<unknown[]>(raw.details ?? raw.detailsJson);
    const undoDetails = json<unknown[]>(raw.undoDetails ?? raw.undoDetailsJson);
    const undoCounts = json<Partial<ImportUndoCounts>>(raw.undoCounts ?? raw.undoCountsJson);
    const undoOptions = json<{ deleteChanged?: boolean }>(raw.undoOptions ?? raw.undoOptionsJson);
    return {
        ...normaliseRun(raw),
        mapping: mapping && typeof mapping === 'object' && !Array.isArray(mapping) ? mapping : null,
        details: Array.isArray(details) ? details.map((d) => normaliseDetail(d as Partial<ImportRunRowDetail>)) : [],
        undoCounts: undoCounts
            ? {
                  deleted: num(undoCounts.deleted),
                  reverted: num(undoCounts.reverted),
                  partial: num(undoCounts.partial),
                  kept: num(undoCounts.kept),
                  already: num(undoCounts.already),
                  failed: num(undoCounts.failed),
              }
            : null,
        undoDetails: Array.isArray(undoDetails)
            ? undoDetails.map((d) => {
                  const item = d as Partial<ImportUndoItemDetail>;
                  return { item: String(item.item ?? ''), label: str(item.label), outcome: String(item.outcome ?? ''), reason: str(item.reason) };
              })
            : [],
        undoOptions: undoOptions && typeof undoOptions === 'object' ? undoOptions : null,
    };
}

type RawPlan = Partial<Omit<ImportUndoPlan, 'created' | 'updated' | 'side' | 'samples'>> & {
    created?: Partial<ImportUndoPlan['created']>;
    updated?: Partial<ImportUndoPlan['updated']>;
    side?: Partial<ImportUndoPlan['side']>;
    samples?: Record<string, unknown>;
};

function normaliseSample(raw: unknown): ImportUndoSample {
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return { id: String(s.id ?? ''), code: str(s.code), name: str(s.name), reason: str(s.reason) };
}

function normalisePlan(raw: RawPlan): ImportUndoPlan {
    const c = raw.created ?? {};
    const u = raw.updated ?? {};
    const side = raw.side ?? {};
    const samples: Record<string, ImportUndoSample[]> = {};
    for (const [key, list] of Object.entries(raw.samples ?? {})) if (Array.isArray(list)) samples[key] = list.map(normaliseSample);
    const refusal = raw.refusal && typeof raw.refusal === 'object' ? { code: String(raw.refusal.code ?? ''), message: String(raw.refusal.message ?? '') } : null;
    return {
        canUndo: Boolean(raw.canUndo) && !refusal,
        refusal,
        expiresAt: str(raw.expiresAt),
        created: {
            total: num(c.total),
            ready: num(c.ready),
            changedSince: num(c.changedSince),
            linkedSince: num(c.linkedSince),
            merged: num(c.merged),
            converted: num(c.converted),
            alreadyDeleted: num(c.alreadyDeleted),
            noAccess: num(c.noAccess),
        },
        updated: { records: num(u.records), ready: num(u.ready), conflicts: num(u.conflicts), already: num(u.already), noAccess: num(u.noAccess) },
        side: { followUpsCancelled: num(side.followUpsCancelled), followUpsKept: num(side.followUpsKept), otherReverts: num(side.otherReverts) },
        samples,
        notUndone: Array.isArray(raw.notUndone) ? raw.notUndone.map(String).filter(Boolean) : [],
    };
}

const runPath = (id: string, own = false) => `${own ? OWN_BASE : BASE}/${encodeURIComponent(id)}`;

function toPage(page: { items?: RawRun[]; nextCursor?: string | null } | RawRun[]): ImportHistoryPage {
    if (Array.isArray(page)) return { items: page.map(normaliseRun), nextCursor: null };
    return { items: (page?.items ?? []).map(normaliseRun), nextCursor: page?.nextCursor ?? null };
}

export const importHistoryService = {
    /** Imports newest first, filtered by module, who imported and status; `nextCursor` loads the next page. */
    async list(filters: ImportHistoryFilters, cursor: string | null, signal?: AbortSignal): Promise<ImportHistoryPage> {
        const params: Record<string, string | number> = { limit: IMPORT_HISTORY_PAGE_SIZE };
        if (filters.entity) params.entity = filters.entity;
        if (filters.requestedBy) params.requestedBy = filters.requestedBy;
        if (filters.status) params.status = filters.status;
        if (cursor) params.cursor = cursor;
        return toPage(unwrap(await apiClient.get<ApiResponse<{ items?: RawRun[]; nextCursor?: string | null } | RawRun[]>>(BASE, { params, signal })));
    },

    /** The signed-in user's own imports (CRM-475), newest first, of one module or all; `nextCursor` loads the next page. */
    async listOwn(entity: ImportHistoryFilters['entity'] | null, cursor: string | null, signal?: AbortSignal): Promise<ImportHistoryPage> {
        const params: Record<string, string | number> = { limit: IMPORT_HISTORY_PAGE_SIZE };
        if (entity && entity !== 'users') params.entity = entity;
        if (cursor) params.cursor = cursor;
        return toPage(unwrap(await apiClient.get<ApiResponse<{ items?: RawRun[]; nextCursor?: string | null } | RawRun[]>>(OWN_BASE, { params, signal })));
    },

    /** One import: options, the column mapping it used, failed / skipped rows with reasons, and its undo state. */
    async get(id: string, signal?: AbortSignal, own = false): Promise<ImportRunDetailsDto> {
        return normaliseDetails(unwrap(await apiClient.get<ApiResponse<RawRun>>(runPath(id, own), { signal })));
    },

    /**
     * What "Undo this import" would do now: records deleted, values put back, records kept and why, with samples. A
     * refusal (still running, already undone, older than 30 days, nothing to undo, a user import) is a 409, or comes
     * back as `canUndo: false` with `refusal`; missing Delete / Edit rights on the modules it touched is a 403.
     */
    async undoPlan(id: string, signal?: AbortSignal, own = false): Promise<ImportUndoPlan> {
        return normalisePlan(unwrap(await apiClient.get<ApiResponse<RawPlan>>(`${runPath(id, own)}/undo`, { signal })) ?? {});
    },

    /**
     * Starts the undo (202 `{ undoStatus: 'queued' }`); it runs in the background, followed through `get`. Posting again
     * on a partly undone or failed undo resumes it.
     */
    async undo(id: string, options: ImportUndoOptions = {}, own = false): Promise<{ undoStatus: ImportUndoStatus }> {
        const body = options.deleteChanged ? { deleteChanged: true } : {};
        const res = unwrap(await apiClient.post<ApiResponse<{ undoStatus?: ImportUndoStatus }>>(`${runPath(id, own)}/undo`, body));
        return { undoStatus: res?.undoStatus ?? 'queued' };
    },

    /** Stops a running undo between items; what was undone stays undone (status `partly_undone`). */
    async cancelUndo(id: string, own = false): Promise<void> {
        await apiClient.post(`${runPath(id, own)}/undo/cancel`);
    },
};
