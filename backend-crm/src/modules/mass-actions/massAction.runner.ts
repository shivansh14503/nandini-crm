import { ZodError } from 'zod';
import { logger } from '../../config/logger.js';
import { Prisma, type MassAction } from '../../generated/prisma/client.js';
import type { AuditEntry } from '../../services/audit.service.js';
import { labelFromChanges } from '../../services/auditCatalog.js';
import { runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { EXTERNAL_EVENT_LOCKED, FOLLOW_UP_ACTIVITY_LOCKED } from '../activities/activity.access.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import { canDo, hasAdminArea } from '../shared/accessControl.js';
import type { BulkDeleteResult } from '../shared/transactions.js';
import { sameMassValue } from './massAction.fields.js';
import { MASS_MODULES, type MassActionKind, type MassModuleInfo, type MassModuleKey } from './massAction.modules.js';

/**
 * Runs a mass update (DAT-03) over its frozen ids. Every record goes through its module's own service as the admin
 * who started the run (row access, locks, validation, SEC-07 assignment rules, follow-ups, caches and audit all apply
 * as in the UI), one record at a time, inside `runWithAuditOrigin` (every entry carries the run id as request id) and
 * `runWithQuietNotifications` (no bell notification per record). A record the service refuses is counted as failed
 * with its message; it never stops the run.
 *
 * Idempotent and resumable: the run is claimed atomically (queued → running, or running with a heartbeat older than
 * STALE_AFTER_MS), walks the ids from `processed`, writes its counters and heartbeat after every chunk and checks
 * `cancelRequested` (a column, so Cancel works without Redis) before each chunk. Applying a record again is harmless:
 * a record already at the target value is skipped ("Already set"), a deleted one too ("Already deleted").
 */

/** A running run whose heartbeat is older than this was interrupted (crash, restart) and is picked up again. */
export const STALE_AFTER_MS = 2 * 60 * 1000;
/** Records per chunk (progress, heartbeat and cancel check after each). */
export const CHUNK_RECORDS = 25;
/** A chunk starts no new record after this long, so the heartbeat stays fresh with slow records. */
export const CHUNK_MAX_MS = 5_000;
/** Failure / skip details kept on the run (the counts cover all). */
export const MAX_DETAILS = 500;

export type MassRunStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
export const ACTIVE_STATUSES: readonly MassRunStatus[] = ['queued', 'running'];

/** One record the run skipped or couldn't change. */
export interface MassDetail {
    id: string;
    label: string;
    reason: string;
    kind: 'failed' | 'skipped';
}

/** What a run stores in `paramsJson`. */
export interface MassParams {
    /** transfer: the new owner's username (as stored) and name. */
    assignTo?: string;
    assignToName?: string;
    /** update: the field, its type, whether it is a custom field, and the value to write. */
    fieldKey?: string;
    fieldType?: string;
    isCustom?: boolean;
    value?: unknown;
}

/** What the run needs from a module's service (the `*Service` objects match it). */
export interface MassRecordService {
    getById(id: string, user: AuthUser): Promise<object>;
    update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<object>;
    bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult>;
}

/** Progress written after a chunk / when the run ends. */
export interface MassProgress {
    processed: number;
    succeeded: number;
    skipped: number;
    failed: number;
    detailsJson: string;
    heartbeatAt: Date;
}

/** The run rows' storage (Prisma in massAction.store.ts; an in-memory fake in the tests). */
export interface MassActionStore {
    get(id: string): Promise<MassAction | null>;
    list(limit: number): Promise<MassAction[]>;
    countActive(): Promise<number>;
    /** Creates the run unless another one is queued or running (then throws 409 MASS_ACTION_RUNNING). */
    createExclusive(data: NewMassAction): Promise<MassAction>;
    /** queued → running, or a stale running run taken over; false when the run isn't claimable. */
    claim(id: string, now: Date, staleBefore: Date): Promise<boolean>;
    /** Progress of a running run (ignored once it isn't running). */
    progress(id: string, data: MassProgress): Promise<void>;
    /** Ends a running run. */
    finish(id: string, data: MassProgress & { status: MassRunStatus; message: string | null; finishedAt: Date }): Promise<void>;
    /** queued → cancelled at once; false when it wasn't queued. */
    cancelQueued(id: string, message: string, now: Date): Promise<boolean>;
    /** Asks a running run to stop after its chunk; false when it wasn't running. */
    requestCancel(id: string, message: string): Promise<boolean>;
    /** Ids of runs to pick up: queued since before `staleBefore`, or running with a heartbeat before it. */
    findStale(staleBefore: Date): Promise<string[]>;
}

export type NewMassAction = Pick<
    MassAction,
    'module' | 'action' | 'criteriaJson' | 'paramsJson' | 'summary' | 'idsJson' | 'total' | 'originJson' | 'requestedById' | 'requestedBy'
>;

export interface MassRunnerDeps {
    store: MassActionStore;
    services: (module: MassModuleKey) => MassRecordService;
    /** The requester now (current role, still active?). */
    loadActor: (id: number) => Promise<{ id: number; username: string; role: string; isActive: boolean } | null>;
    /** The summary entry (`auditService.enqueue`). */
    audit: (entry: AuditEntry) => Promise<void>;
    /** Drops the module's caches once the run changed something. */
    invalidate: (module: MassModuleKey) => Promise<void>;
    now: () => Date;
    chunkRecords?: number;
    chunkMaxMs?: number;
}

// ── One record ───────────────────────────────────────────────────────────────

export type RecordOutcome = { kind: 'succeeded'; label: string } | { kind: 'skipped' | 'failed'; label: string; reason: string };

const LOCK_CODES = new Set([FOLLOW_UP_ACTIVITY_LOCKED, EXTERNAL_EVENT_LOCKED]);
const isStatus = (err: unknown, status: number) => err instanceof HttpError && err.statusCode === status;
const ALREADY_DELETED = 'Already deleted';

/** A refusal as one readable line (the service's message, its field messages, or a generic one). */
export function describeError(err: unknown): string {
    if (err instanceof ZodError) return [...new Set(err.issues.map((issue) => issue.message))].join(' ');
    if (err instanceof HttpError) {
        const extra = (err.errors ?? []).map((e) => e.message).filter((m) => m && m !== err.message);
        return [err.message, ...new Set(extra)].join(' ').slice(0, 500);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'A record with these details already exists.';
    logger.error({ err }, 'Unexpected error in a mass update record');
    return 'Unexpected error: the record was not changed.';
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** `LD-0012 · Asha Traders` (record number and name, whichever it has), else the id. */
export function recordLabel(info: MassModuleInfo, id: string, record: object | null): string {
    if (!record) return id;
    const row = record as Record<string, unknown>;
    const code = info.codeKey ? text(row[info.codeKey]) : undefined;
    const name = labelFromChanges(info.entityType, id, row);
    return [code, name].filter(Boolean).join(' · ') || id;
}

const sameUser = (a: unknown, b: string) => typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The patch a lead edit needs to change only what was asked: the lead service moves a New lead to In Process on any
 * edit without `status`, so the lead's own status is sent back unchanged.
 */
function withLeadStatus(module: MassModuleKey, record: Record<string, unknown>, patch: Record<string, unknown>) {
    const status = text(record.status);
    return module === 'leads' && status ? { ...patch, status } : patch;
}

/** Applies the run's action to one record through the module's service. */
export async function applyRecord(
    module: MassModuleKey,
    action: MassActionKind,
    params: MassParams,
    service: MassRecordService,
    user: AuthUser,
    id: string,
): Promise<RecordOutcome> {
    const info = MASS_MODULES[module];
    let record: Record<string, unknown> | null = null;
    try {
        record = (await service.getById(id, user)) as Record<string, unknown>;
    } catch (err) {
        if (isStatus(err, 404)) return { kind: 'skipped', label: id, reason: ALREADY_DELETED };
        // A delete may still be allowed when viewing isn't (the service decides).
        if (action !== 'delete') return { kind: 'failed', label: id, reason: describeError(err) };
    }
    const label = recordLabel(info, id, record);

    if (action === 'delete') {
        try {
            const result = await service.bulkRemove([id], user);
            if (result.deleted > 0) return { kind: 'succeeded', label };
            const skipped = result.skipped?.find((s) => s.id === id) ?? result.skipped?.[0];
            return { kind: 'skipped', label, reason: skipped?.reason ?? ALREADY_DELETED };
        } catch (err) {
            if (isStatus(err, 404)) return { kind: 'skipped', label, reason: ALREADY_DELETED };
            return { kind: 'failed', label, reason: describeError(err) };
        }
    }

    const current = record ?? {};
    let patch: Record<string, unknown>;
    if (action === 'transfer') {
        const assignTo = params.assignTo ?? '';
        if (sameUser(current.assignedTo, assignTo)) return { kind: 'skipped', label, reason: `Already assigned to ${params.assignToName || assignTo}` };
        patch = { assignedTo: assignTo };
    } else {
        const key = params.fieldKey ?? '';
        const customFields = (current.customFields && typeof current.customFields === 'object' ? current.customFields : {}) as Record<string, unknown>;
        const now = params.isCustom ? customFields[key] : current[key];
        if (sameMassValue(params.fieldType ?? 'text', now, params.value)) return { kind: 'skipped', label, reason: 'Already set' };
        // A custom field is sent with the record's other custom fields unchanged (the patch replaces the whole bag).
        patch = params.isCustom ? { customFields: { ...customFields, [key]: params.value } } : { [key]: params.value };
    }

    try {
        await service.update(id, withLeadStatus(module, current, patch), user);
        return { kind: 'succeeded', label };
    } catch (err) {
        if (isStatus(err, 404)) return { kind: 'skipped', label, reason: ALREADY_DELETED };
        // Follow-up activities and meetings organized outside the CRM keep their owner / times: their lead,
        // opportunity or organizer carries them.
        if (isStatus(err, 409) && LOCK_CODES.has((err as HttpError).code ?? '')) return { kind: 'skipped', label, reason: (err as HttpError).message };
        return { kind: 'failed', label, reason: describeError(err) };
    }
}

// ── The run ──────────────────────────────────────────────────────────────────

const parse = <T>(json: string | null | undefined, fallback: T): T => {
    if (!json) return fallback;
    try {
        return JSON.parse(json) as T;
    } catch {
        return fallback;
    }
};

export const staleBefore = (now: Date) => new Date(now.getTime() - STALE_AFTER_MS);

const isMassModule = (key: string): key is MassModuleKey => Object.prototype.hasOwnProperty.call(MASS_MODULES, key);

/**
 * Claims and processes run `runId` (no-op when another process holds it or it has ended). Never throws: a server
 * error ends the run as failed with a message.
 */
export async function runMassAction(runId: string, deps: MassRunnerDeps): Promise<void> {
    const startedAt = deps.now();
    if (!(await deps.store.claim(runId, startedAt, staleBefore(startedAt)))) return;
    const run = await deps.store.get(runId);
    if (!run) return;

    const ids = parse<string[]>(run.idsJson, []);
    const params = parse<MassParams>(run.paramsJson, {});
    const origin = parse<Partial<AuditOrigin> | null>(run.originJson, null);
    const action = run.action as MassActionKind;
    const counts = { processed: run.processed, succeeded: run.succeeded, skipped: run.skipped, failed: run.failed };
    const details = parse<MassDetail[]>(run.detailsJson, []);
    const progress = (): MassProgress => ({ ...counts, detailsJson: JSON.stringify(details), heartbeatAt: deps.now() });

    let actorName = run.requestedBy;
    const end = async (status: MassRunStatus, message: string | null) => {
        await deps.store.finish(runId, { ...progress(), status, message, finishedAt: deps.now() });
        if (counts.succeeded > 0 && isMassModule(run.module)) {
            await deps.invalidate(run.module).catch((err: Error) => logger.warn({ err: err.message, runId }, 'Could not drop caches after a mass update'));
        }
        await deps
            .audit({
                entityType: 'MassAction',
                entityId: run.id,
                action: 'MASS_ACTION',
                changedBy: actorName,
                changes: {
                    entity: run.module,
                    action: run.action,
                    summary: run.summary,
                    outcome: status,
                    total: run.total,
                    processed: counts.processed,
                    succeeded: counts.succeeded,
                    skipped: counts.skipped,
                    failed: counts.failed,
                    ...(message ? { message } : {}),
                },
            })
            .catch((err: Error) => logger.warn({ err: err.message, runId }, 'Could not audit a mass update'));
    };

    try {
        if (!isMassModule(run.module)) return await end('failed', `Unknown module "${run.module}".`);
        const module = run.module;
        const info = MASS_MODULES[module];
        const actor = await deps.loadActor(run.requestedById);
        if (!actor || !actor.isActive) return await end('failed', `${run.requestedBy} is no longer an active user, so the run stopped.`);
        actorName = actor.username;
        const user: AuthUser = { id: actor.id, username: actor.username, role: actor.role };
        const needed = action === 'delete' ? 'delete' : 'edit';
        if (!hasAdminArea(user, 'data') || !canDo(user, info.permission, needed)) {
            return await end('failed', `${actor.username} can no longer ${needed} ${info.plural} from the Data admin area, so the run stopped.`);
        }
        const service = deps.services(module);
        const chunkRecords = deps.chunkRecords ?? CHUNK_RECORDS;
        const chunkMaxMs = deps.chunkMaxMs ?? CHUNK_MAX_MS;

        const walk = async () => {
            while (counts.processed < ids.length) {
                const fresh = await deps.store.get(runId);
                // Ended or taken over elsewhere: stop without touching it.
                if (!fresh || fresh.status !== 'running') return;
                if (fresh.cancelRequested) return end('cancelled', fresh.message ?? 'Cancelled.');
                const chunkStart = Date.now();
                let done = 0;
                while (counts.processed < ids.length && done < chunkRecords && (done === 0 || Date.now() - chunkStart < chunkMaxMs)) {
                    const id = ids[counts.processed];
                    const outcome = await applyRecord(module, action, params, service, user, id);
                    counts[outcome.kind] += 1;
                    if (outcome.kind !== 'succeeded' && details.length < MAX_DETAILS) details.push({ id, label: outcome.label, reason: outcome.reason, kind: outcome.kind });
                    counts.processed += 1;
                    done += 1;
                }
                await deps.store.progress(runId, progress());
            }
            return end('completed', null);
        };
        await runWithAuditOrigin(
            { ...origin, source: 'JOB', requestId: run.id, actorId: user.id, actorRole: user.role, route: origin?.route ?? 'job:mass-action' },
            () => runWithQuietNotifications(walk),
        );
    } catch (err) {
        logger.error({ err: (err as Error).message, runId }, 'Mass update failed');
        await end('failed', `The run stopped because of a server error after ${counts.processed} of ${run.total} records. Start it again to finish the rest.`).catch(
            (finishErr: Error) => logger.error({ err: finishErr.message, runId }, 'Could not mark a mass update as failed'),
        );
    }
}
