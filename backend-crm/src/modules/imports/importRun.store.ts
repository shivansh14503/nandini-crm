import { createHash } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import type { ImportRun } from '../../generated/prisma/client.js';
import type { AuditOrigin } from '../../services/auditContext.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import type { DuplicateMatchDto } from '../duplicates/duplicate.types.js';
import type { ImportJobData, ImportProgress, ImportResult } from './import.processor.js';

/**
 * The ImportRun table (admin plan DAT-04, database-design §4.40): one row per bulk import. It is the history of
 * Admin › Data › Import history, the job status once the BullMQ job is gone (inline imports, jobs older than a day,
 * Redis down) and, from PR D, the undo state. `id` = the import id = the audit `requestId` of every entry the import
 * wrote, so the records it created or updated are read back from the audit log (kept forever), not stored here.
 *
 * Every write after `create` is an `updateMany` by id (and by status where it matters): a job queued before the table
 * existed has no row until `ensureRun` makes one from its job data, and a write to a missing row does nothing.
 */

export type ImportRunRow = ImportRun;

export const IMPORT_RUN_STATUSES = ['queued', 'running', 'completed', 'cancelled', 'failed', 'interrupted'] as const;
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];

/** Runs still writing rows (or waiting to): the ones the interrupted sweep looks at. */
export const ACTIVE_IMPORT_RUN_STATUSES = ['queued', 'running'] as const;
/**
 * Runs a worker may still start or finish: active ones, and `interrupted` (the sweep can't see a job BullMQ moved back
 * to the queue after a stall; when it runs after all, its outcome is what happened).
 */
const OPEN_STATUSES: string[] = ['queued', 'running', 'interrupted'];

/** At most this many rows are listed in `detailsJson`; the counts cover all of them. */
export const IMPORT_RUN_DETAILS_MAX = 500;
/** A queued or running run silent this long, with no live BullMQ job, is marked `interrupted`. */
export const IMPORT_RUN_STALE_MS = 5 * 60_000;
/** Progress (and heartbeat) is written to the run at most this often, plus at the last row. */
export const IMPORT_RUN_PROGRESS_MS = 2_000;

export const INTERRUPTED_MESSAGE = 'The import stopped before it finished (the server restarted or the job was lost). Rows imported before that stay.';
const MESSAGE_MAX = 500;

/**
 * A duplicate match as kept on the run (DAT-04, D4): which rule and field matched and the row's own value, never the
 * record matched. The run is read later by other people (Import history, the job-status fallback) whose access to that
 * record nobody checked, so its number, name, organization and owner are not stored; `id` is kept only for a record the
 * importer could open (for a later access re-check) and is never served. `redacted` tells the client the record is
 * left unnamed whoever reads it (not that the reader can't open it).
 */
export type ImportRunMatch = Omit<DuplicateMatchDto, 'score' | 'code' | 'name' | 'organizationName' | 'ownerName' | 'deleted'> & { redacted: true };

/** One row of `detailsJson`: a failed or skipped row (PR B adds updated rows while under the cap). */
export interface ImportRunDetail {
    rowNumber: number;
    /** failed | skipped_duplicate | skipped_unmatched (update mode: the row matched no record) */
    outcome: string;
    /** Why, in words that name no other record (duplicate matches: `Possible duplicate of an existing record (Mobile)`). */
    reasons: string[];
    /** What a row skipped as a possible duplicate, or failed on a Block rule, matched (`ImportRunMatch`: no record named). */
    matches?: ImportRunMatch[];
    recordId?: string;
    code?: string | null;
}

/** What a new run is made from (the job data, or a user import batch). */
export interface NewImportRun {
    id: string;
    entity: string;
    fileName?: string | null;
    mode?: 'add' | 'update';
    onWarn?: 'skip' | 'create';
    matchBy?: string | null;
    addUnmatched?: boolean;
    mappingId?: string | null;
    mappingName?: string | null;
    mapping?: Record<string, string> | null;
    headersKey?: string | null;
    total: number;
    origin?: AuditOrigin;
    user: { id: number; username: string };
}

/** The run of a wizard import, from its job data. */
export function runFromJob(data: ImportJobData): NewImportRun {
    return {
        id: data.importId,
        entity: data.entity,
        fileName: data.fileName ?? null,
        mode: data.match ? 'update' : 'add',
        onWarn: data.duplicates?.onWarn ?? 'skip',
        matchBy: data.match?.by ?? null,
        addUnmatched: data.match?.addUnmatched ?? false,
        mappingId: data.mappingId ?? null,
        mappingName: data.mappingName ?? null,
        mapping: data.mapping ?? null,
        headersKey: data.headersKey ?? null,
        total: data.rows.length,
        origin: data.origin,
        user: { id: data.user.id, username: data.user.username },
    };
}

/** The wizard's header normalisation (frontend importConfigs.ts `normalize`): case, spaces, `_ - . /` don't count. */
const normaliseHeader = (header: string) => header.toLowerCase().replace(/[\s_\-./]+/g, ' ').trim();

/**
 * sha256 (hex) of the file's headers, normalised, blanks dropped, de-duplicated and sorted: two files with the same
 * columns in any order get the same key, so the last mapping used for them can be recalled (PR E).
 */
export function headersKeyOf(headers: readonly string[]): string {
    const keys = [...new Set(headers.map(normaliseHeader).filter(Boolean))].sort();
    return createHash('sha256').update(JSON.stringify(keys)).digest('hex');
}

/** A match as stored on the run: no record named; `id` only when the importer could open it (never served). */
export function runMatch(match: DuplicateMatchDto | ImportRunMatch): ImportRunMatch {
    return {
        ref: '',
        ruleId: match.ruleId,
        ruleLabel: match.ruleLabel,
        action: match.action,
        acknowledged: match.acknowledged,
        field: match.field,
        fieldLabel: match.fieldLabel,
        method: match.method,
        value: match.value,
        module: match.module,
        matchedField: match.matchedField,
        matchKind: match.matchKind,
        visible: false,
        redacted: true,
        ...(match.visible && match.id ? { id: match.id } : {}),
    };
}

/**
 * Why a row was refused for its duplicate matches, naming no record (unlike `duplicateReasons`, which the importer's
 * own result uses): the Block / unconfirmed Warn matches' fields.
 */
export function neutralDuplicateReasons(matches: readonly (DuplicateMatchDto | ImportRunMatch)[], outcome: 'failed' | 'skipped'): string[] {
    const refused = matches.filter((m) => m.action === 'block' || (m.action === 'warn' && !m.acknowledged));
    const text = (label: string) => (outcome === 'failed' ? `Matches an existing record (${label})` : `Possible duplicate of an existing record (${label})`);
    const reasons = [...new Set(refused.map((m) => text(m.fieldLabel)))];
    if (reasons.length) return reasons;
    return [outcome === 'failed' ? 'Matches an existing record.' : 'Possible duplicate of an existing record.'];
}

/**
 * The rows listed on the run: failed and skipped ones, in row order, at most IMPORT_RUN_DETAILS_MAX. Duplicate matches
 * are kept as `runMatch` and described with `neutralDuplicateReasons`: a row refused by a duplicate rule (`matches` on
 * the failure) loses the importer's wording, which names the record matched.
 */
export function importRunDetails(result: Pick<ImportResult, 'failed' | 'skipped'>): ImportRunDetail[] {
    const rows: ImportRunDetail[] = [
        ...result.failed.map((f): ImportRunDetail =>
            f.matches
                ? { rowNumber: f.rowNumber, outcome: 'failed', reasons: neutralDuplicateReasons(f.matches, 'failed'), matches: f.matches.map(runMatch) }
                : { rowNumber: f.rowNumber, outcome: 'failed', reasons: f.errors },
        ),
        ...(result.skipped ?? []).map(
            (s): ImportRunDetail =>
                s.kind === 'unmatched'
                    ? { rowNumber: s.rowNumber, outcome: 'skipped_unmatched', reasons: s.reasons ?? ['No record matched this row.'] }
                    : { rowNumber: s.rowNumber, outcome: 'skipped_duplicate', reasons: neutralDuplicateReasons(s.matches, 'skipped'), matches: s.matches.map(runMatch) },
        ),
    ];
    return rows.sort((a, b) => a.rowNumber - b.rowNumber).slice(0, IMPORT_RUN_DETAILS_MAX);
}

/**
 * The stored rows as served to anyone (Import history, the job-status fallback): every match through `runMatch` again
 * without its `id`, so nothing but the rule, field and the row's own value is ever sent.
 */
export function servedRunDetails(details: readonly ImportRunDetail[]): ImportRunDetail[] {
    return details.map((d) => (d.matches ? { ...d, matches: d.matches.map((m) => runMatch({ ...m, visible: false })) } : d));
}

/** `detailsJson` parsed; [] when empty or unreadable. */
export function parseRunDetails(json: string | null): ImportRunDetail[] {
    if (!json) return [];
    try {
        const rows = JSON.parse(json) as unknown;
        return Array.isArray(rows) ? (rows as ImportRunDetail[]) : [];
    } catch {
        return [];
    }
}

/**
 * The import's progress writer to its run: at most every IMPORT_RUN_PROGRESS_MS, plus always the last row (so the run
 * ends with the final counts even when its `finish` write fails).
 */
export function runProgressWriter(write: (progress: ImportProgress) => Promise<unknown>, now: () => number = Date.now) {
    let last = -Infinity;
    return async (progress: ImportProgress): Promise<void> => {
        const at = now();
        if (progress.processed < progress.total && at - last < IMPORT_RUN_PROGRESS_MS) return;
        last = at;
        await write(progress);
    };
}

/** The counts of a finished import, as stored on the run. */
export function resultCounts(result: ImportResult) {
    return {
        total: result.total,
        processed: result.processed,
        created: result.created,
        updated: result.updated ?? 0,
        unchanged: result.unchanged ?? 0,
        skipped: result.skipped?.length ?? 0,
        failed: result.failed.length,
        warnedCreated: result.warnedCreated ?? 0,
    };
}

const clip = (text: string | null | undefined, max = MESSAGE_MAX) => (text ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : null);

/** The ImportRun calls the store makes (Prisma in production, an in-memory table in the tests). */
export interface ImportRunDb {
    importRun: {
        create(args: { data: Record<string, unknown> }): Promise<unknown>;
        updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
        findUnique(args: { where: { id: string } }): Promise<ImportRunRow | null>;
        findMany(args: { where?: Record<string, unknown>; orderBy?: unknown; take?: number; select?: Record<string, boolean> }): Promise<ImportRunRow[]>;
    };
}

/** Which runs `list` returns. `entity: { not: 'users' }` hides user imports from admins without the Users area. */
export interface ImportRunFilter {
    entity?: string | { not: string };
    requestedBy?: string;
    /** Only this user's imports (the importer's own list, CRM-475). */
    requestedById?: number;
    status?: string;
}

/** A run is stale when it was last heard of (heartbeat, or creation while it never started) before `staleBefore`. */
const staleWhere = (staleBefore: Date) => ({
    OR: [{ heartbeatAt: { lt: staleBefore } }, { heartbeatAt: null, createdAt: { lt: staleBefore } }],
});

export function createImportRunStore(db: () => ImportRunDb = () => prisma as unknown as ImportRunDb, now: () => Date = () => new Date()) {
    const store = {
        get: (id: string) => db().importRun.findUnique({ where: { id } }),

        /** A new run, `queued` (a wizard import before it is enqueued or run inline). */
        async create(run: NewImportRun, status: ImportRunStatus = 'queued', extra: Record<string, unknown> = {}): Promise<void> {
            await db().importRun.create({
                data: {
                    id: run.id,
                    entity: run.entity,
                    fileName: run.fileName ?? null,
                    mode: run.mode ?? 'add',
                    onWarn: run.onWarn ?? 'skip',
                    matchBy: run.matchBy ?? null,
                    addUnmatched: run.addUnmatched ?? false,
                    mappingId: run.mappingId ?? null,
                    mappingName: run.mappingName ?? null,
                    mappingJson: run.mapping ? JSON.stringify(run.mapping) : null,
                    headersKey: run.headersKey ?? null,
                    status,
                    total: run.total,
                    originJson: run.origin ? JSON.stringify(run.origin) : null,
                    requestedById: run.user.id,
                    requestedBy: run.user.username,
                    ...extra,
                },
            });
        },

        /**
         * The worker's first step: the run of a job queued before ImportRun existed (or whose row was lost) is made from
         * its job data. True when it made one.
         */
        async ensureRun(run: NewImportRun): Promise<boolean> {
            if (await db().importRun.findUnique({ where: { id: run.id } })) return false;
            try {
                await store.create(run);
                return true;
            } catch (err) {
                if (isUniqueViolation(err)) return false;
                throw err;
            }
        },

        /**
         * The rows are starting. Also reopens a run `failed` before any row started: `importService.start` fails the run
         * of a file too big to run inline when its enqueue timed out, but a timed-out `queue.add` can still land, and
         * then the worker runs it after all. A run that failed while running always has `startedAt`, so it stays failed.
         */
        start: (id: string) => {
            const at = now();
            return db().importRun.updateMany({
                where: { id, OR: [{ status: { in: OPEN_STATUSES } }, { status: 'failed', startedAt: null }] },
                data: { status: 'running', startedAt: at, heartbeatAt: at, message: null, finishedAt: null },
            });
        },

        /** Live counts and the heartbeat (throttled by the caller to IMPORT_RUN_PROGRESS_MS). */
        progress: (id: string, p: ImportProgress) =>
            db().importRun.updateMany({
                where: { id, status: 'running' },
                data: { processed: p.processed, created: p.created, updated: p.updated ?? 0, unchanged: p.unchanged ?? 0, skipped: p.skipped, failed: p.failed, heartbeatAt: now() },
            }),

        /** The import ended: `completed`, or `cancelled` when the owner stopped it part-way. */
        finish: (id: string, result: ImportResult, details: ImportRunDetail[]) => {
            const at = now();
            return db().importRun.updateMany({
                where: { id, status: { in: OPEN_STATUSES } },
                data: {
                    status: result.cancelled ? 'cancelled' : 'completed',
                    ...resultCounts(result),
                    detailsJson: JSON.stringify(details.slice(0, IMPORT_RUN_DETAILS_MAX)),
                    message: null,
                    finishedAt: at,
                    heartbeatAt: at,
                },
            });
        },

        /** The import stopped with an error (the worker's or the inline path's catch). Rows written before it stay. */
        fail: (id: string, message: string) => {
            const at = now();
            return db().importRun.updateMany({ where: { id, status: { in: OPEN_STATUSES } }, data: { status: 'failed', message: clip(message), finishedAt: at, heartbeatAt: at } });
        },

        /** A queued job removed by Cancel before any row ran. */
        cancelQueued: (id: string) =>
            db().importRun.updateMany({ where: { id, status: 'queued' }, data: { status: 'cancelled', message: 'Cancelled before it started.', finishedAt: now() } }),

        /**
         * Queued / running runs not heard of since `staleBefore` (the interrupted sweep's candidates), oldest first (ties
         * by id), after `after`: the sweep pages past the runs it leaves (jobs still waiting), so they never hide newer ones.
         */
        findStale: (staleBefore: Date, take = 20, after?: { createdAt: Date; id: string }) =>
            db().importRun.findMany({
                where: {
                    status: { in: [...ACTIVE_IMPORT_RUN_STATUSES] },
                    ...staleWhere(staleBefore),
                    // In AND: `staleWhere` already uses the OR key.
                    ...(after ? { AND: [{ OR: [{ createdAt: { gt: after.createdAt } }, { createdAt: after.createdAt, id: { gt: after.id } }] }] } : {}),
                },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                take,
            }),

        /** Marks a run `interrupted`, only while it is still active and stale (another process may have just written it). */
        markInterrupted: (id: string, staleBefore: Date) =>
            db().importRun.updateMany({
                where: { id, status: { in: [...ACTIVE_IMPORT_RUN_STATUSES] }, ...staleWhere(staleBefore) },
                data: { status: 'interrupted', message: INTERRUPTED_MESSAGE, finishedAt: now() },
            }),

        /** Import history, newest first (ties by id), after `cursor`. */
        list: (filter: ImportRunFilter, cursor: { createdAt: Date; id: string } | null, take: number) =>
            db().importRun.findMany({
                where: {
                    ...(filter.entity ? { entity: filter.entity } : {}),
                    ...(filter.requestedBy ? { requestedBy: filter.requestedBy } : {}),
                    ...(filter.requestedById !== undefined ? { requestedById: filter.requestedById } : {}),
                    ...(filter.status ? { status: filter.status } : {}),
                    ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { gt: cursor.id } }] } : {}),
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
                take,
            }),

        /**
         * Admin › Users › Bulk add (SEC-11b): each batch the dialog sends (same import id) adds its counts to the run, which
         * is `completed` after every batch (a batch is done when its request answers). A batch sent again counts only the
         * rows it added this time (`created`); its failed rows count again. The run is the admin's own: an import id of
         * another admin's run (or of a wizard import) is never touched.
         */
        async recordUserBatch(batch: { id: string; fileName?: string | null; user: { id: number; username: string }; origin?: AuditOrigin; rows: number; created: number; failed: number }): Promise<void> {
            const at = now();
            const add = () =>
                db().importRun.updateMany({
                    where: { id: batch.id, entity: 'users', requestedById: batch.user.id },
                    data: {
                        total: { increment: batch.rows },
                        processed: { increment: batch.rows },
                        created: { increment: batch.created },
                        failed: { increment: batch.failed },
                        status: 'completed',
                        finishedAt: at,
                        heartbeatAt: at,
                        ...(batch.fileName ? { fileName: batch.fileName } : {}),
                    },
                });
            if ((await add()).count > 0) return;
            try {
                await store.create(
                    { id: batch.id, entity: 'users', fileName: batch.fileName ?? null, total: batch.rows, origin: batch.origin, user: batch.user },
                    'completed',
                    { processed: batch.rows, created: batch.created, failed: batch.failed, startedAt: at, finishedAt: at, heartbeatAt: at },
                );
            } catch (err) {
                // Another batch of the same import made the row meanwhile: add to it (does nothing for someone else's id).
                if (!isUniqueViolation(err)) throw err;
                await add();
            }
        },

        // ── Undo (DAT-04 PR D, RecordMerge pattern; importUndo.runner.ts) ──────────────────────────────────────────

        /**
         * Queues an undo: from no undo yet, or a finished `partly_undone` / `undo_failed` one (a fresh plan: items
         * re-frozen, counts and details reset). Conditional, so two admins pressing Undo at once queue it once. The
         * request id of an earlier run is kept, so every entry of the import's undo shares it.
         */
        undoQueue: (id: string, data: { requestId: string; originJson: string | null; optionsJson: string; items: string[]; requestedBy: string }) => {
            const at = now();
            return db().importRun.updateMany({
                where: { id, status: { notIn: [...ACTIVE_IMPORT_RUN_STATUSES] }, OR: [{ undoStatus: null }, { undoStatus: { in: ['partly_undone', 'undo_failed'] } }] },
                data: {
                    undoStatus: 'queued',
                    undoRequestId: data.requestId,
                    undoOriginJson: data.originJson,
                    undoOptionsJson: data.optionsJson,
                    undoItemsJson: JSON.stringify(data.items),
                    undoTotal: data.items.length,
                    undoProcessed: 0,
                    undoCountsJson: null,
                    undoDetailsJson: null,
                    undoRequestedBy: data.requestedBy,
                    undoRequestedAt: at,
                    undoFinishedAt: null,
                    undoClaimToken: null,
                    undoHeartbeatAt: null,
                },
            });
        },

        /** Takes a queued / running undo for a runner: unclaimed, its heartbeat stale, or already this token's. */
        undoClaim: (id: string, token: string, staleBefore: Date) =>
            db().importRun.updateMany({
                where: { id, undoStatus: { in: ['queued', 'running'] }, OR: [{ undoClaimToken: null }, { undoHeartbeatAt: null }, { undoHeartbeatAt: { lt: staleBefore } }, { undoClaimToken: token }] },
                data: { undoStatus: 'running', undoClaimToken: token, undoHeartbeatAt: now() },
            }),

        /** Progress and heartbeat, only by the runner holding the undo (count 0: the claim was lost or the undo ended). */
        undoBeat: (id: string, token: string, data: { undoProcessed?: number; undoCountsJson?: string; undoDetailsJson?: string } = {}) =>
            db().importRun.updateMany({ where: { id, undoClaimToken: token, undoStatus: 'running' }, data: { ...data, undoHeartbeatAt: now() } }),

        /** The runner ends the undo (items dropped: a later undo plans afresh). */
        undoEnd: (id: string, token: string, status: string, data: { undoProcessed: number; undoCountsJson: string; undoDetailsJson: string }) => {
            const at = now();
            return db().importRun.updateMany({
                where: { id, undoClaimToken: token },
                data: { ...data, undoStatus: status, undoItemsJson: null, undoClaimToken: null, undoFinishedAt: at, undoHeartbeatAt: at },
            });
        },

        /** Cancel of an undo no runner holds (queued, or its runner gone): ends it `partly_undone` here. */
        undoCancelIdle: (id: string, staleBefore: Date) => {
            const at = now();
            return db().importRun.updateMany({
                where: { id, undoStatus: { in: ['queued', 'running'] }, OR: [{ undoClaimToken: null }, { undoHeartbeatAt: null }, { undoHeartbeatAt: { lt: staleBefore } }] },
                data: { undoStatus: 'partly_undone', undoItemsJson: null, undoClaimToken: null, undoFinishedAt: at },
            });
        },

        /** Cancel of a running undo: its runner stops at the next chunk (`cancel` in its options). */
        undoRequestCancel: (id: string, optionsJson: string) => db().importRun.updateMany({ where: { id, undoStatus: 'running' }, data: { undoOptionsJson: optionsJson } }),

        /**
         * Whether some undo is running now (heartbeat at or after `staleBefore`): a queued undo never claimed is then
         * waiting its turn in the concurrency-1 queue, not abandoned (`undoIsStale`'s `queueBusy`).
         */
        liveUndoRunning: async (staleBefore: Date): Promise<boolean> =>
            (await db().importRun.findMany({ where: { undoStatus: 'running', undoHeartbeatAt: { gte: staleBefore } }, take: 1, select: { id: true } })).length > 0,

        /**
         * Queued / running undos nobody works on (the resume sweep's candidates), oldest first: a claimed one whose
         * heartbeat is old, or one never claimed whose request is old, unless `queueBusy` (it is waiting behind a live undo).
         */
        findStaleUndos: (staleBefore: Date, take = 20, queueBusy = false) =>
            db().importRun.findMany({
                where: {
                    undoStatus: { in: ['queued', 'running'] },
                    OR: [{ undoHeartbeatAt: { lt: staleBefore } }, ...(queueBusy ? [] : [{ undoHeartbeatAt: null, undoRequestedAt: { lt: staleBefore } }])],
                },
                orderBy: [{ undoRequestedAt: 'asc' }, { id: 'asc' }],
                take,
            }),
    };
    return store;
}

export type ImportRunStore = ReturnType<typeof createImportRunStore>;

export const importRunStore = createImportRunStore();
