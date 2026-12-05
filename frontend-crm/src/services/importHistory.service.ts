import type { ApiResponse } from '../types/api.types';
import type {
    ImportHistoryFilters,
    ImportHistoryPage,
    ImportRunDetailsDto,
    ImportRunDto,
    ImportRunRowDetail,
    ImportUndoCounts,
    ImportUndoItemDetail,
} from '../types/importHistory.types';
import { apiClient } from './apiClient';

/**
 * Admin › Data › Import history (DAT-04 PR A, Jira CRM-261): `/api/admin/imports` (docs/api-plan.md, Import history).
 * Every route needs the Data admin area; user imports (`entity=users`) also need the Users area. Read-only in PR A:
 * the list (newest first, cursor paging) and one run's details.
 */

const BASE = '/api/admin/imports';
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

export const importHistoryService = {
    /** Imports newest first, filtered by module, who imported and status; `nextCursor` loads the next page. */
    async list(filters: ImportHistoryFilters, cursor: string | null, signal?: AbortSignal): Promise<ImportHistoryPage> {
        const params: Record<string, string | number> = { limit: IMPORT_HISTORY_PAGE_SIZE };
        if (filters.entity) params.entity = filters.entity;
        if (filters.requestedBy) params.requestedBy = filters.requestedBy;
        if (filters.status) params.status = filters.status;
        if (cursor) params.cursor = cursor;
        const page = unwrap(await apiClient.get<ApiResponse<{ items?: RawRun[]; nextCursor?: string | null } | RawRun[]>>(BASE, { params, signal }));
        if (Array.isArray(page)) return { items: page.map(normaliseRun), nextCursor: null };
        return { items: (page?.items ?? []).map(normaliseRun), nextCursor: page?.nextCursor ?? null };
    },

    /** One import: options, the column mapping it used, failed / skipped rows with reasons, and its undo state. */
    async get(id: string, signal?: AbortSignal): Promise<ImportRunDetailsDto> {
        return normaliseDetails(unwrap(await apiClient.get<ApiResponse<RawRun>>(`${BASE}/${encodeURIComponent(id)}`, { signal })));
    },
};
