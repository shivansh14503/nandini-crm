import { z } from 'zod';
import { StatusCodes } from 'http-status-codes';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { userNames } from '../mass-actions/massAction.service.js';
import { decodeCursor, encodeCursor } from '../record-merge/recordMerge.service.js';
import { ADMIN_AREA_DENIED_MESSAGE } from '../roles/adminAreas.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { IMPORT_ENTITIES } from './import.processor.js';
import {
    IMPORT_RUN_STATUSES,
    importRunStore,
    parseRunDetails,
    servedRunDetails,
    type ImportRunDetail,
    type ImportRunFilter,
    type ImportRunRow,
    type ImportRunStore,
} from './importRun.store.js';

/**
 * Admin › Data › Import history (DAT-04 PR A, Jira CRM-261; docs/api-plan.md "Import history"): every bulk import of the
 * import wizard, plus Admin › Users › Bulk add (SEC-11b, `entity: 'users'`), read-only. The routes need the Data admin
 * area; user imports are listed and opened only for admins who also hold the Users area.
 */

export const IMPORT_HISTORY_ENTITIES = [...IMPORT_ENTITIES, 'users'] as const;
const DEFAULT_PAGE = 20;
const MAX_PAGE = 50;

export const importHistoryQuerySchema = z.object({
    entity: z.enum(IMPORT_HISTORY_ENTITIES, { error: `entity must be one of: ${IMPORT_HISTORY_ENTITIES.join(', ')}.` }).optional(),
    requestedBy: z.string().trim().min(1).max(50).optional(),
    status: z.enum(IMPORT_RUN_STATUSES, { error: `status must be one of: ${IMPORT_RUN_STATUSES.join(', ')}.` }).optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
});

/** The importer's own list (GET /api/import/runs, CRM-475): their imports of one module or all, newest first. */
export const ownImportsQuerySchema = z.object({
    entity: z.enum(IMPORT_ENTITIES, { error: `entity must be one of: ${IMPORT_ENTITIES.join(', ')}.` }).optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
});

export const importRunIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });

/** One run in the history list (dates as ISO strings; `undo*` stay empty until "Undo this import", PR D). */
export interface ImportRunDto {
    id: string;
    entity: string;
    fileName: string | null;
    mode: string;
    onWarn: string;
    matchBy: string | null;
    addUnmatched: boolean;
    mappingId: string | null;
    mappingName: string | null;
    status: string;
    total: number;
    processed: number;
    created: number;
    updated: number;
    unchanged: number;
    skipped: number;
    failed: number;
    warnedCreated: number;
    message: string | null;
    requestedBy: string;
    requestedByName: string;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    undoStatus: string | null;
    undoProcessed: number;
    undoTotal: number;
    undoRequestedBy: string | null;
    undoRequestedAt: string | null;
    undoFinishedAt: string | null;
}

/** GET /:id: the run with its options, mapping snapshot, listed rows and undo state. */
export interface ImportRunDetailsDto extends ImportRunDto {
    options: { mode: string; onWarn: string; matchBy: string | null; addUnmatched: boolean };
    /** `{ fieldKey: file header }` as mapped in the wizard; null when the import sent none. */
    mapping: Record<string, string> | null;
    headersKey: string | null;
    /**
     * The first 500 failed / skipped rows (PR B: and updated rows while under the cap), in row order. Duplicate matches
     * name no record (no id, number or name; `redacted`), whoever asks: D4, the viewer's access to them is not checked.
     */
    details: ImportRunDetail[];
    undoOptions: { deleteChanged?: boolean; cancel?: boolean; cancelledBy?: string } | null;
    undoCounts: Record<string, number> | null;
    undoDetails: { item: string; label: string | null; outcome: string; reason: string | null }[];
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function parseJson<T>(json: string | null, fallback: T): T {
    if (!json) return fallback;
    try {
        return JSON.parse(json) as T;
    } catch {
        return fallback;
    }
}

export function toImportRunDto(run: ImportRunRow, names: ReadonlyMap<string, string>): ImportRunDto {
    return {
        id: run.id,
        entity: run.entity,
        fileName: run.fileName,
        mode: run.mode,
        onWarn: run.onWarn,
        matchBy: run.matchBy,
        addUnmatched: run.addUnmatched,
        mappingId: run.mappingId,
        mappingName: run.mappingName,
        status: run.status,
        total: run.total,
        processed: run.processed,
        created: run.created,
        updated: run.updated,
        unchanged: run.unchanged,
        skipped: run.skipped,
        failed: run.failed,
        warnedCreated: run.warnedCreated,
        message: run.message,
        requestedBy: run.requestedBy,
        requestedByName: names.get(run.requestedBy.toLowerCase()) ?? run.requestedBy,
        createdAt: run.createdAt.toISOString(),
        startedAt: iso(run.startedAt),
        finishedAt: iso(run.finishedAt),
        undoStatus: run.undoStatus,
        undoProcessed: run.undoProcessed,
        undoTotal: run.undoTotal,
        undoRequestedBy: run.undoRequestedBy,
        undoRequestedAt: iso(run.undoRequestedAt),
        undoFinishedAt: iso(run.undoFinishedAt),
    };
}

/** The undo's options as served: what was chosen and who cancelled, never the canceller's request origin (IP, session). */
function servedUndoOptions(json: string | null): ImportRunDetailsDto['undoOptions'] {
    const options = parseJson<Record<string, unknown> | null>(json, null);
    if (!options || typeof options !== 'object') return null;
    return {
        deleteChanged: options.deleteChanged === true,
        ...(options.cancel === true ? { cancel: true } : {}),
        ...(typeof options.cancelledBy === 'string' ? { cancelledBy: options.cancelledBy } : {}),
    };
}

export function toImportRunDetailsDto(run: ImportRunRow, names: ReadonlyMap<string, string>): ImportRunDetailsDto {
    const undoDetails = parseJson<unknown>(run.undoDetailsJson, []);
    return {
        ...toImportRunDto(run, names),
        options: { mode: run.mode, onWarn: run.onWarn, matchBy: run.matchBy, addUnmatched: run.addUnmatched },
        mapping: parseJson<Record<string, string> | null>(run.mappingJson, null),
        headersKey: run.headersKey,
        details: servedRunDetails(parseRunDetails(run.detailsJson)),
        undoOptions: servedUndoOptions(run.undoOptionsJson),
        undoCounts: parseJson<Record<string, number> | null>(run.undoCountsJson, null),
        undoDetails: Array.isArray(undoDetails) ? (undoDetails as ImportRunDetailsDto['undoDetails']) : [],
    };
}

const notFound = () => new HttpError('Import not found', StatusCodes.NOT_FOUND, { code: 'IMPORT_NOT_FOUND' });

export interface ImportHistoryDeps {
    store: Pick<ImportRunStore, 'list' | 'get'>;
    names(usernames: string[]): Promise<Map<string, string>>;
}

export function createImportHistoryService(deps: ImportHistoryDeps) {
    return {
        /** GET /admin/imports?entity&requestedBy&status&cursor&limit: newest first, `nextCursor` for the next page. */
        async list(query: unknown, user: AuthUser): Promise<{ items: ImportRunDto[]; nextCursor: string | null }> {
            const q = importHistoryQuerySchema.parse(query);
            const seesUsers = hasAdminArea(user, 'users');
            // User imports (SEC-11b) belong to the Users area too: asked for by name they need it, else they're left out.
            if (q.entity === 'users' && !seesUsers) throw HttpError.forbidden(ADMIN_AREA_DENIED_MESSAGE);
            const filter: ImportRunFilter = {
                entity: q.entity ?? (seesUsers ? undefined : { not: 'users' }),
                requestedBy: q.requestedBy,
                status: q.status,
            };
            const take = q.limit ?? DEFAULT_PAGE;
            const rows = await deps.store.list(filter, decodeCursor(q.cursor), take + 1);
            const page = rows.slice(0, take);
            const names = await deps.names([...new Set(page.map((r) => r.requestedBy))]);
            return { items: page.map((r) => toImportRunDto(r, names)), nextCursor: rows.length > take ? encodeCursor(page[page.length - 1]) : null };
        },

        /** GET /admin/imports/:id → ImportRunDetailsDto; 404 IMPORT_NOT_FOUND (also for a user import without the Users area). */
        async get(params: unknown, user: AuthUser): Promise<ImportRunDetailsDto> {
            const { id } = importRunIdParamSchema.parse(params);
            const run = await deps.store.get(id);
            if (!run || (run.entity === 'users' && !hasAdminArea(user, 'users'))) throw notFound();
            const names = await deps.names([run.requestedBy, run.undoRequestedBy ?? ''].filter(Boolean));
            return toImportRunDetailsDto(run, names);
        },

        /** GET /api/import/runs?entity&cursor&limit: the user's own wizard imports (never user imports), newest first. */
        async listOwn(query: unknown, user: AuthUser): Promise<{ items: ImportRunDto[]; nextCursor: string | null }> {
            const q = ownImportsQuerySchema.parse(query);
            const filter: ImportRunFilter = { entity: q.entity ?? { not: 'users' }, requestedById: user.id };
            const take = q.limit ?? DEFAULT_PAGE;
            const rows = await deps.store.list(filter, decodeCursor(q.cursor), take + 1);
            const page = rows.slice(0, take);
            const names = await deps.names([...new Set(page.flatMap((r) => [r.requestedBy, r.undoRequestedBy ?? '']).filter(Boolean))]);
            return { items: page.map((r) => toImportRunDto(r, names)), nextCursor: rows.length > take ? encodeCursor(page[page.length - 1]) : null };
        },

        /** GET /api/import/runs/:id → ImportRunDetailsDto of one of the user's own imports; 404 IMPORT_NOT_FOUND otherwise. */
        async getOwn(params: unknown, user: AuthUser): Promise<ImportRunDetailsDto> {
            const { id } = importRunIdParamSchema.parse(params);
            const run = await deps.store.get(id);
            if (!run || !isOwnImport(run, user)) throw notFound();
            const names = await deps.names([run.requestedBy, run.undoRequestedBy ?? ''].filter(Boolean));
            return toImportRunDetailsDto(run, names);
        },
    };
}

/** The user's own wizard import (CRM-475: the importer may open and undo it without the Data admin area). */
export const isOwnImport = (run: Pick<ImportRunRow, 'requestedById' | 'entity'>, user: Pick<AuthUser, 'id'>): boolean =>
    run.entity !== 'users' && run.requestedById === user.id;

export const importHistoryService = createImportHistoryService({ store: importRunStore, names: userNames });
