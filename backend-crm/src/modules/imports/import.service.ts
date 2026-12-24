import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { StatusCodes } from 'http-status-codes';
import { redis } from '../../config/redis.js';
import { importQueue, isQueueAvailable, tryEnqueue } from '../../jobs/queues.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import { logger } from '../../config/logger.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { optionalText } from '../../validators/common.js';
import { hasAdminArea } from '../shared/accessControl.js';
import {
    IMPORT_ENTITIES,
    IMPORT_ON_WARN,
    importCancelKey,
    processImport,
    type ImportEntity,
    type ImportJobData,
    type ImportProgress,
    type ImportResult,
    type ImportRowFailure,
    type ImportRowSkip,
} from './import.processor.js';
import { IMPORT_MATCH_BY, IMPORT_MATCH_KEYS, matchKeysText } from './importMatch.js';
import { importMappingsService } from './importMappings.service.js';
import { headersKeyOf, importRunStore, parseRunDetails, runFromJob, servedRunDetails, type ImportRunRow, type ImportRunStore } from './importRun.store.js';

export const MAX_IMPORT_ROWS = 5_000;
/** Without Redis, imports up to this size run inside the request; larger ones need the background queue. */
export const MAX_INLINE_IMPORT_ROWS = 500;
const MAX_CELL_LENGTH = 5_000;
/** A cancel request outlives any import (5,000 rows), then expires on its own. */
const CANCEL_KEY_TTL_SECONDS = 6 * 60 * 60;
const QUEUED_STATES = new Set(['waiting', 'delayed', 'prioritized', 'waiting-children']);
/** Most file headers / mapped fields an import may describe (DAT-04: the run's mapping snapshot and headers key). */
const MAX_IMPORT_HEADERS = 500;
const MAX_IMPORT_MAPPING_KEYS = 300;

const cell = z
    .union([z.string(), z.number(), z.boolean(), z.null()])
    .transform((value) => (value === null ? '' : String(value).trim()))
    .pipe(z.string().max(MAX_CELL_LENGTH, { message: `Cells cannot exceed ${MAX_CELL_LENGTH} characters.` }));

export const importEntityParamSchema = z.object({
    entity: z.enum(IMPORT_ENTITIES, { error: `Entity must be one of: ${IMPORT_ENTITIES.join(', ')}.` }),
});

/**
 * The wizard's valid `MappedRow`s (`{ rowNumber, values }`), an optional file name for the audit log, and what to do
 * with rows that look like existing records (`duplicates.onWarn`: `skip`, the default, or `create`; DAT-01).
 * DAT-04: optionally the file's `headers` (only their sha256 `headersKey` is kept) and the column `mapping`
 * `{ fieldKey: header }` (kept on the ImportRun as a snapshot), and the saved mapping applied (`mappingId`, PR E).
 */
export const importBodySchema = z.object({
    rows: z
        .array(z.object({ rowNumber: z.coerce.number().int().min(1), values: z.record(z.string(), cell) }), { error: 'rows must be an array.' })
        .min(1, { message: 'There are no rows to import.' })
        .max(MAX_IMPORT_ROWS, { message: `At most ${MAX_IMPORT_ROWS} rows can be imported at once.` }),
    fileName: optionalText('File name', 255),
    duplicates: z
        .object({ onWarn: z.enum(IMPORT_ON_WARN, { error: `duplicates.onWarn must be one of: ${IMPORT_ON_WARN.join(', ')}.` }).default('skip') })
        .default({ onWarn: 'skip' }),
    headers: z
        .array(z.string().max(255, { message: 'A column header cannot exceed 255 characters.' }), { error: 'headers must be an array of strings.' })
        .max(MAX_IMPORT_HEADERS, { message: `At most ${MAX_IMPORT_HEADERS} column headers can be sent.` })
        .optional(),
    mapping: z
        .record(z.string().max(200), z.string().max(255, { message: 'A column header cannot exceed 255 characters.' }), { error: 'mapping must be an object of field keys to column headers.' })
        .refine((m) => Object.keys(m).length <= MAX_IMPORT_MAPPING_KEYS, { message: `At most ${MAX_IMPORT_MAPPING_KEYS} fields can be mapped.` })
        .optional(),
    mappingId: z.string().trim().min(1).max(50).optional(),
    match: z
        .object({
            by: z.enum(IMPORT_MATCH_BY, { error: `match.by must be one of: ${IMPORT_MATCH_BY.join(', ')}.` }),
            addUnmatched: z.boolean().default(false),
        })
        .optional(),
});

export const importIdParamSchema = z.object({ importId: z.uuid({ error: 'Invalid import id.' }) });

export type ImportStartResult =
    | { status: 'queued'; importId: string; total: number }
    | { status: 'completed'; importId: string; result: ImportResult };

export interface ImportJobStatus {
    importId: string;
    entity: ImportEntity;
    total: number;
    /** BullMQ state (waiting | active | completed | failed | delayed …), or `cancelled` for a queued import removed by Cancel. */
    state: string;
    /** 0–100: processed / total. */
    progress: number;
    /** Live counts while the rows run (and their final values once done). */
    processed: number;
    created: number;
    failedCount: number;
    /** Rows skipped as possible duplicates (DAT-01; the list is in `result.skipped` once done). */
    skippedCount: number;
    /** Rows that updated an existing record / matched one without changing it (DAT-04 update mode; 0 until PR B). */
    updatedCount: number;
    unchangedCount: number;
    /** The owner asked to cancel; the worker stops before its next row. */
    cancelRequested: boolean;
    result?: ImportResult;
    failedReason?: string;
}

/** BullMQ job progress: the processor's counts object (older jobs stored a bare percentage). */
function readProgress(raw: unknown, total: number): ImportProgress {
    if (raw && typeof raw === 'object') {
        const p = raw as Partial<ImportProgress>;
        const processed = Number(p.processed) || 0;
        return {
            processed,
            total,
            created: Number(p.created) || 0,
            failed: Number(p.failed) || 0,
            skipped: Number(p.skipped) || 0,
            updated: Number(p.updated) || 0,
            unchanged: Number(p.unchanged) || 0,
            percent: Number(p.percent) || 0,
        };
    }
    const percent = typeof raw === 'number' ? raw : 0;
    return { processed: Math.round((percent / 100) * total), total, created: 0, failed: 0, skipped: 0, updated: 0, unchanged: 0, percent };
}

/**
 * Who may read an import's status from its ImportRun (`GET /import/jobs/:importId` once the job is gone): the importer,
 * or a Data admin. Never a user import (SEC-11b): those are only listed in Import history.
 */
export function canSeeImportRun(run: Pick<ImportRunRow, 'requestedById' | 'entity'>, user: Pick<AuthUser, 'id' | 'role'>): boolean {
    if (run.entity === 'users') return false;
    return run.requestedById === user.id || hasAdminArea(user, 'data');
}

/**
 * The job status of an import whose BullMQ job is gone (an inline import, a job older than a day, Redis down), from its
 * ImportRun. The state follows BullMQ's names, so the wizard's tracker reads it as it reads a job: `waiting` / `active`
 * while it runs, `completed` (with `result.cancelled` when stopped part-way), `cancelled` for a queued import removed by
 * Cancel, `failed` for a failed or interrupted one (`failedReason` says why).
 * A finished run gives its `result` back with the row lists from the run's details: at most the first 500 failed and
 * skipped rows together, with duplicate matches that name no record (`servedRunDetails`). The top-level
 * `failedCount` / `skippedCount` are the exact totals; `result.listTruncated` says the lists are shorter.
 */
export function statusFromRun(run: ImportRunRow, cancelRequested = false): ImportJobStatus {
    const entity = run.entity as ImportEntity;
    const counts = {
        processed: run.processed,
        created: run.created,
        failedCount: run.failed,
        skippedCount: run.skipped,
        updatedCount: run.updated,
        unchangedCount: run.unchanged,
    };
    const base = { importId: run.id, entity, total: run.total, ...counts, cancelRequested: false };
    const percent = run.total ? Math.min(100, Math.floor((run.processed / run.total) * 100)) : 0;
    switch (run.status) {
        case 'queued':
            return { ...base, state: 'waiting', progress: 0, cancelRequested };
        case 'running':
            return { ...base, state: 'active', progress: percent, cancelRequested };
        case 'failed':
        case 'interrupted':
            return { ...base, state: 'failed', progress: percent, failedReason: run.message ?? 'The import stopped with an error.' };
        case 'cancelled':
            // Removed from the queue before any row ran.
            if (!run.startedAt) return { ...base, state: 'cancelled', progress: 0, cancelRequested: true };
            break;
        default:
            break;
    }
    const details = servedRunDetails(parseRunDetails(run.detailsJson));
    const failed: ImportRowFailure[] = details.filter((d) => d.outcome === 'failed').map((d) => ({ rowNumber: d.rowNumber, errors: d.reasons ?? [] }));
    const skipped: ImportRowSkip[] = details
        .filter((d) => d.outcome === 'skipped_duplicate' || d.outcome === 'skipped_unmatched')
        .map((d) =>
            d.outcome === 'skipped_unmatched'
                ? { rowNumber: d.rowNumber, matches: [], kind: 'unmatched' as const, reasons: d.reasons }
                : { rowNumber: d.rowNumber, matches: d.matches ?? [], kind: 'duplicate' as const },
        );
    const result: ImportResult = {
        importId: run.id,
        entity,
        total: run.total,
        processed: run.processed,
        created: run.created,
        failed,
        skipped,
        warnedCreated: run.warnedCreated,
        updated: run.updated,
        unchanged: run.unchanged,
        cancelled: run.status === 'cancelled',
        ...(failed.length < run.failed || skipped.length < run.skipped ? { listTruncated: true } : {}),
    };
    return { ...base, state: 'completed', progress: 100, result };
}

/** "Leads" for messages. */
const pluralLabel = (entity: ImportEntity) => {
    const words = entity.replace('-', ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * Update mode's body rules (DAT-04 PR B): the module must offer the key (quotations, activities, sub-opportunities
 * and documents can only be added), and rows added in update mode always skip possible duplicates (`duplicates.onWarn: 'create'` is refused).
 */
export function assertImportMatch(entity: ImportEntity, body: Pick<z.infer<typeof importBodySchema>, 'match' | 'duplicates'>): void {
    if (!body.match) return;
    if (!IMPORT_MATCH_KEYS[entity].includes(body.match.by)) {
        throw new HttpError(matchKeysText(entity, pluralLabel(entity)), StatusCodes.BAD_REQUEST, { code: 'IMPORT_MATCH_UNSUPPORTED' });
    }
    if (body.duplicates?.onWarn === 'create') {
        throw new HttpError('An update import skips rows that look like existing records: "Add it anyway" is only for adding records.', StatusCodes.BAD_REQUEST, { code: 'IMPORT_MATCH_MODE' });
    }
}

/** Logs instead of throwing: the run is the history, never a reason to fail the import or its answer. */
async function quietly(importId: string, step: string, write: () => Promise<unknown>): Promise<void> {
    try {
        await write();
    } catch (err) {
        logger.warn({ importId, err: (err as Error).message }, `Import run ${step} could not be saved`);
    }
}

/** What the service needs of an import's BullMQ job (a fake in the tests). */
export interface ImportJobHandle {
    data: unknown;
    returnvalue: unknown;
    progress: unknown;
    failedReason?: string;
    getState(): Promise<string>;
    remove(): Promise<void>;
}

/** The service's outside world: the ImportRun store, the queue, Redis's cancel key and the processor. */
export interface ImportServiceDeps {
    store: Pick<ImportRunStore, 'create' | 'fail' | 'get' | 'cancelQueued'>;
    /** Queues the job (id = the import id); null when it could not be (no Redis, or the add timed out). */
    enqueue(data: ImportJobData): Promise<string | null>;
    queueAvailable(): boolean;
    getJob(importId: string): Promise<ImportJobHandle | null | undefined>;
    cancelRequested(importId: string): Promise<boolean>;
    requestCancel(importId: string): Promise<void>;
    process(data: ImportJobData): Promise<ImportResult>;
    /** The saved mapping an import applied, if the importer may use it (its last use is recorded); PR E. */
    mappingUsed?(id: string, entity: ImportEntity, user: AuthUser): Promise<{ id: string; name: string } | null>;
}

/** Waits at most `ms` for a best-effort Redis step (a late answer is ignored). */
function within(ms: number, work: Promise<unknown>): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([
        work.then(() => undefined),
        new Promise<void>((resolve) => {
            timer = setTimeout(resolve, ms);
        }),
    ]).finally(() => clearTimeout(timer));
}
const LATE_JOB_REMOVE_MS = 2_000;

export function createImportService(deps: ImportServiceDeps) {
    /** The owner's BullMQ job, or null (no job, Redis down or unreachable, or someone else's import). */
    async function ownJob(importId: string, user: AuthUser): Promise<{ job: ImportJobHandle; data: ImportJobData } | null> {
        if (!deps.queueAvailable()) return null;
        try {
            const job = await deps.getJob(importId);
            const data = job?.data as ImportJobData | undefined;
            if (!job || !data || data.user.id !== user.id) return null;
            return { job, data };
        } catch (err) {
            logger.warn({ importId, err: (err as Error).message }, 'Import job could not be read; answering from its run');
            return null;
        }
    }

    async function jobStatus(importId: string, job: ImportJobHandle, data: ImportJobData): Promise<ImportJobStatus> {
        const total = data.rows.length;
        const state = await job.getState();
        const result = (job.returnvalue as ImportResult | null) ?? undefined;
        const progress = result
            ? {
                  processed: result.processed ?? total,
                  created: result.created,
                  failed: result.failed.length,
                  skipped: result.skipped?.length ?? 0,
                  updated: result.updated ?? 0,
                  unchanged: result.unchanged ?? 0,
                  percent: 100,
              }
            : readProgress(job.progress, total);
        return {
            importId,
            entity: data.entity,
            total,
            state,
            progress: progress.percent,
            processed: progress.processed,
            created: progress.created,
            failedCount: progress.failed,
            skippedCount: progress.skipped,
            updatedCount: progress.updated ?? 0,
            unchangedCount: progress.unchanged ?? 0,
            cancelRequested: !result && (await deps.cancelRequested(importId)),
            result,
            failedReason: job.failedReason || undefined,
        };
    }

    /** The import's status from its ImportRun (DAT-04), for whoever may see it; else 404 (503 when Redis is down). */
    async function statusFromStoredRun(importId: string, user: AuthUser, opts: { ownerOnly?: boolean } = {}): Promise<ImportJobStatus> {
        const run = await deps.store.get(importId);
        const allowed = run && canSeeImportRun(run, user) && (!opts.ownerOnly || run.requestedById === user.id);
        if (run && allowed) {
            const cancelRequested = run.status === 'running' && deps.queueAvailable() && (await deps.cancelRequested(importId));
            return statusFromRun(run, cancelRequested);
        }
        if (!deps.queueAvailable()) {
            throw new HttpError('Import status is temporarily unavailable.', StatusCodes.SERVICE_UNAVAILABLE, { code: 'IMPORT_QUEUE_UNAVAILABLE' });
        }
        throw HttpError.notFound('Import not found');
    }

    const service = {
        /** Queues the import (202) or, when Redis is down and the file is small enough, runs it now (200). */
        async start(entity: ImportEntity, body: z.infer<typeof importBodySchema>, user: AuthUser): Promise<ImportStartResult> {
            assertImportMatch(entity, body);
            const importId = randomUUID();
            const savedMapping = body.mappingId && deps.mappingUsed ? await deps.mappingUsed(body.mappingId, entity, user) : null;
            const data: ImportJobData = {
                importId,
                entity,
                rows: body.rows,
                user,
                fileName: body.fileName,
                origin: currentAuditOrigin(),
                duplicates: body.duplicates,
                ...(body.match ? { match: { by: body.match.by, addUnmatched: body.match.addUnmatched } } : {}),
                ...(body.mapping ? { mapping: body.mapping } : {}),
                ...(body.headers?.length ? { headersKey: headersKeyOf(body.headers) } : {}),
                ...(savedMapping ? { mappingId: savedMapping.id, mappingName: savedMapping.name } : {}),
            };
            // The history row first (DAT-04): a worker that picks the job up at once finds it. Best effort like every
            // run write: a failed insert never stops the import (a queued job's worker makes the row with `ensureRun`).
            await quietly(importId, 'create', () => deps.store.create(runFromJob(data)));

            const jobId = await deps.enqueue(data);
            if (jobId) return { status: 'queued', importId, total: body.rows.length };

            if (body.rows.length > MAX_INLINE_IMPORT_ROWS) {
                const message = `Background imports are temporarily unavailable. Import at most ${MAX_INLINE_IMPORT_ROWS} rows at a time, or try again later.`;
                // An add that timed out may still land: remove it if it did, so the 503 is what happens. If it can't be
                // removed (a worker took it), the worker reopens the run (`importRunStore.start`), so its history is right.
                if (deps.queueAvailable()) {
                    await within(
                        LATE_JOB_REMOVE_MS,
                        deps
                            .getJob(importId)
                            .then((job) => job?.remove())
                            .catch(() => undefined),
                    );
                }
                await quietly(importId, 'fail', () => deps.store.fail(importId, message));
                throw new HttpError(message, StatusCodes.SERVICE_UNAVAILABLE, { code: 'IMPORT_QUEUE_UNAVAILABLE' });
            }
            try {
                return { status: 'completed', importId, result: await deps.process(data) };
            } catch (err) {
                await quietly(importId, 'fail', () => deps.store.fail(importId, (err as Error).message || 'The import stopped with an error.'));
                throw err;
            }
        },

        /**
         * Status of an import: from its BullMQ job for its owner, else (no job: inline, older than a day, Redis down; or
         * another importer's job) from its ImportRun for the owner or a Data admin (never a user import). 404 when neither
         * answers (503 when Redis is down and there is no run either).
         */
        async status(importId: string, user: AuthUser): Promise<ImportJobStatus> {
            const own = await ownJob(importId, user);
            if (own) return jobStatus(importId, own.job, own.data);
            return statusFromStoredRun(importId, user);
        },

        /**
         * Cancels the owner's import. A queued one is removed before any row runs (its run becomes `cancelled`); a
         * running one stops before its next row (the rows already imported stay) and finishes with `result.cancelled`.
         * A finished one, or one whose job is gone, is returned as is (to its owner only).
         */
        async cancel(importId: string, user: AuthUser): Promise<ImportJobStatus> {
            // Cancel works through Redis (job removal, the cancel key): without it, nothing can be cancelled.
            if (!deps.queueAvailable()) {
                throw new HttpError('Import cancel is temporarily unavailable.', StatusCodes.SERVICE_UNAVAILABLE, { code: 'IMPORT_QUEUE_UNAVAILABLE' });
            }
            const own = await ownJob(importId, user);
            if (!own) return statusFromStoredRun(importId, user, { ownerOnly: true });
            const { job, data } = own;
            const state = await job.getState();
            if (QUEUED_STATES.has(state)) {
                try {
                    await job.remove();
                    await quietly(importId, 'cancel', () => deps.store.cancelQueued(importId));
                    const total = data.rows.length;
                    return {
                        importId,
                        entity: data.entity,
                        total,
                        state: 'cancelled',
                        progress: 0,
                        processed: 0,
                        created: 0,
                        failedCount: 0,
                        skippedCount: 0,
                        updatedCount: 0,
                        unchangedCount: 0,
                        cancelRequested: true,
                    };
                } catch {
                    // A worker picked it up meanwhile (a locked job can't be removed): cancel it as a running one.
                }
            }
            if (state !== 'completed' && state !== 'failed') await deps.requestCancel(importId);
            return service.status(importId, user);
        },
    };
    return service;
}

export const importService = createImportService({
    store: importRunStore,
    enqueue: (data) => tryEnqueue(importQueue, data.entity, data, { jobId: data.importId }),
    queueAvailable: isQueueAvailable,
    getJob: (importId) => importQueue().getJob(importId) as Promise<ImportJobHandle | undefined>,
    cancelRequested: (importId) =>
        redis
            .exists(importCancelKey(importId))
            .then((n) => n === 1)
            .catch(() => false),
    requestCancel: async (importId) => {
        await redis.set(importCancelKey(importId), '1', 'EX', CANCEL_KEY_TTL_SECONDS);
    },
    process: (data) => processImport(data),
    mappingUsed: (id, entity, user) => importMappingsService.used(id, entity, user),
});
