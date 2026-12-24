import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { logger } from '../../config/logger.js';
import { Prisma, type MassAction } from '../../generated/prisma/client.js';
import type { AuditEntry } from '../../services/audit.service.js';
import { labelFromChanges } from '../../services/auditCatalog.js';
import { runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { EXTERNAL_EVENT_LOCKED, FOLLOW_UP_ACTIVITY_LOCKED } from '../activities/activity.access.js';
import { runWithChangedCustomFieldsRequired } from '../form-configs/customFieldValidator.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import type { DuplicateMatchDto } from '../duplicates/duplicate.types.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import { mergedCustomFields, withLeadStatus } from './massUpdatePatch.js';
import { canDo, hasAdminArea } from '../shared/accessControl.js';
import type { BulkDeleteResult } from '../shared/transactions.js';
import { sameMassValue } from './massAction.fields.js';
import { countOf, MASS_MODULES, UNDO_ACTION, type MassActionKind, type MassModuleInfo, type MassModuleKey, type MassRunAction } from './massAction.modules.js';
import { parseLeaverItem, SERIES_ITEM, type LeaverModuleKey, type LeaverScope } from './leaver.items.js';
import { canEditRecord, type EditableRow } from '../shared/recordEditAccess.js';
import { PARENT_LOCKED } from '../sub-opportunities/subOpportunity.core.js';

/**
 * Runs a mass update (DAT-03) over its frozen ids. Every record goes through its module's own service as the admin
 * who started the run (row access, locks, validation, SEC-07 assignment rules, follow-ups, caches and audit all apply
 * as in the UI), one record at a time, inside `runWithAuditOrigin` (every entry carries the run id as request id) and
 * `runWithQuietNotifications` (no bell notification per record). A record the service refuses is counted as failed
 * with its message; it never stops the run.
 *
 * Idempotent and resumable: the run is claimed atomically (queued → running, or running with a heartbeat older than
 * STALE_AFTER_MS), walks the ids from `processed`, writes its counters and heartbeat after every chunk and every
 * HEARTBEAT_MS (also while one slow record runs) and checks `cancelRequested` (a column, so Cancel works without Redis)
 * before each chunk. The claim stamps the row with the runner's own token: every progress / finish write only applies
 * while the row still carries it, so a runner whose run was taken over (or ended elsewhere) stops without writing anything.
 * Applying a record again is harmless: a record already at the target value is skipped ("Already set"), a deleted one
 * too ("Already deleted"). The roles snapshot is loaded before the requester is checked and refreshed every chunk (the
 * standalone worker serves no requests that would load it).
 */

/** A running run whose heartbeat is older than this was interrupted (crash, restart) and is picked up again. */
export const STALE_AFTER_MS = 2 * 60 * 1000;
/** A running run writes its heartbeat at least this often, also while one slow record runs. */
export const HEARTBEAT_MS = 15 * 1000;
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
    /** Leaver runs (several modules): the record's module (a repeating activity series: `activities`, id = the series). */
    module?: MassModuleKey;
    /**
     * A record refused by a duplicate rule (DAT-01): the records it matched, as the 409 named them to the requester
     * (`visible: false` ones carry no id or name). Served only to the requester (massAction.service.ts).
     */
    matches?: DuplicateMatchDto[];
}

/** One field a Bulk update (CRM-467) sets: the field, its type, whether it is a custom field, and the value to write. */
export interface MassFieldChange {
    fieldKey: string;
    fieldType: string;
    isCustom: boolean;
    value: unknown;
}

/** `MassAction.source`: started from Admin › Data / Admin › Users (`admin`) or a list's Bulk action menu (`list`). */
export type MassRunSource = 'admin' | 'list';
export const LIST_SOURCE: MassRunSource = 'list';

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
    /**
     * update from a list's Bulk update (CRM-467): every field it sets (instead of `fieldKey` / `value`), and with
     * `assignTo` / `assignToName` the new owner too, all in one save per record.
     */
    changes?: MassFieldChange[];
    /**
     * transfer, leaver runs: the names the record's owner may still have (LeaverParams.ownerNames). A record
     * someone else took over since the run was started is skipped, not moved. Empty / missing: any owner.
     */
    fromOwners?: string[];
    /** undo (CRM-469): the action of the run it undoes (`delete`: records are restored, which needs Delete). */
    undoAction?: MassActionKind;
}

/** `MassAction.module` of a leaver record transfer (SEC-11): several modules in one run. */
export const LEAVER_MODULE = 'leaver';

/** One module of a leaver run and its new owner. */
export interface LeaverPart {
    module: LeaverModuleKey;
    /** The new owner's username (as stored) and name. */
    assignTo: string;
    assignToName: string;
}

/**
 * What a leaver run (`module = 'leaver'`, action `transfer`) stores in `paramsJson`. Its ids are `"<module>:<id>"`
 * (and `"activity-series:<id>"` for repeating activities), walked in order.
 */
export interface LeaverParams {
    kind: 'leaver';
    leaverUserId: number;
    /** The leaver's username and name. */
    leaver: string;
    leaverName: string;
    scope: LeaverScope;
    parts: LeaverPart[];
    /**
     * The names a record may store for the leaver, as the selection matched them (username, and the full name unless
     * another user has it as username or full name). The runner only moves a record still held by one of these.
     * Missing (older runs): the username.
     */
    ownerNames?: string[];
    /**
     * When the records were picked (ISO). Occurrences of a repeating series the leaver owns that start from then on are
     * not activity items: the series item moves them, from this moment (also the ones that started since).
     */
    selectedAt?: string;
}

/** Every shape of `paramsJson`. */
export type MassRunParams = MassParams | LeaverParams;

export const isLeaverParams = (params: unknown): params is LeaverParams =>
    Boolean(params) && typeof params === 'object' && (params as { kind?: unknown }).kind === 'leaver' && Array.isArray((params as LeaverParams).parts);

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
    /** Leaver runs: the per-module counts (JSON ModuleCounts), kept exact past MAX_DETAILS and across a resume. */
    moduleCountsJson?: string;
    heartbeatAt: Date;
}

/** The run rows' storage (Prisma in massAction.store.ts; an in-memory fake in the tests). */
export interface MassActionStore {
    get(id: string): Promise<MassAction | null>;
    list(limit: number): Promise<MassAction[]>;
    /** Queued or running runs: admin runs across the app, or a user's own list runs (`{ listUserId }`). */
    countActive(scope?: { listUserId: number }): Promise<number>;
    /**
     * Creates the run unless another one of its kind is queued or running (then throws 409 MASS_ACTION_RUNNING): any
     * other admin run for an admin run, the same user's list run for a list run (`source: 'list'`).
     */
    createExclusive(data: NewMassAction): Promise<MassAction>;
    /** queued → running, or a stale running run taken over, stamped with the runner's `token`; false when the run isn't claimable. */
    claim(id: string, now: Date, staleBefore: Date, token: string): Promise<boolean>;
    /**
     * Progress of a running run, only while it still carries `token` (the runner's claim); false when the run ended or
     * another process took it over.
     */
    progress(id: string, data: MassProgress, token: string): Promise<boolean>;
    /** Ends a running run, only while it still carries `token`; false when it didn't. */
    finish(id: string, data: MassProgress & { status: MassRunStatus; message: string | null; finishedAt: Date }, token: string): Promise<boolean>;
    /** queued → cancelled at once; false when it wasn't queued. */
    cancelQueued(id: string, message: string, now: Date): Promise<boolean>;
    /** A running run nobody processes (heartbeat before `staleBefore`) → cancelled at once; false otherwise. */
    cancelStale(id: string, message: string, now: Date, staleBefore: Date): Promise<boolean>;
    /** Asks a running run to stop after its chunk; false when it wasn't running. */
    requestCancel(id: string, message: string): Promise<boolean>;
    /** Ids of runs to pick up: queued since before `staleBefore`, or running with a heartbeat before it. */
    findStale(staleBefore: Date): Promise<string[]>;
    /** The newest run about this user (`subjectUserId`: a leaver record transfer), or null. */
    latestForSubject(userId: number): Promise<MassAction | null>;
    /** The undo runs (CRM-469) of these runs (`undoOfId`). */
    undoRunsOf(runIds: string[]): Promise<MassAction[]>;
}

export type NewMassAction = Pick<
    MassAction,
    'module' | 'action' | 'criteriaJson' | 'paramsJson' | 'summary' | 'idsJson' | 'total' | 'originJson' | 'requestedById' | 'requestedBy'
> &
    Partial<Pick<MassAction, 'subjectUserId' | 'source' | 'undoOfId'>>;

/**
 * A repeating activity series moved to a new owner by a leaver run (activity.series.ts `transferOwner`), with its
 * occurrences from `since` (the run's selection time) that still belong to `fromOwners`.
 */
export type SeriesTransfer = (
    seriesId: string,
    assignTo: string,
    user: AuthUser,
    fromOwners: readonly string[],
    since?: Date,
) => Promise<{ result: 'moved' | 'gone' | 'same' | 'changed'; subject: string; owner: string }>;

/** The bell notification of a leaver run's new owners: one per owner who received at least one record. */
export interface OwnerNotice {
    runId: string;
    username: string;
    count: number;
    /** `12 leads, 3 contacts`. */
    breakdown: string;
    leaverName: string;
    actor: string;
}

export interface MassRunnerDeps {
    store: MassActionStore;
    services: (module: MassModuleKey) => MassRecordService;
    /** The requester now (current role, still active?). */
    loadActor: (id: number) => Promise<{ id: number; username: string; role: string; isActive: boolean } | null>;
    /**
     * Loads Admin › Roles (roles, groups, Reports to) when missing or old (`roleRegistry.ensureFresh`); false when no
     * snapshot could be loaded, so access would be checked against the role names' old defaults.
     */
    loadRoles: () => Promise<boolean>;
    /** The summary entry (`auditService.enqueue`). */
    audit: (entry: AuditEntry) => Promise<void>;
    /** Drops the module's caches once the run changed something. */
    invalidate: (module: MassModuleKey) => Promise<void>;
    /** Leaver runs: moves a repeating activity series (missing: such items fail). */
    transferSeries?: SeriesTransfer;
    /**
     * Leaver runs: the ids of the series' live, Planned, not-changed-alone occurrences starting at or after `since` that
     * still belong to one of `owners` (leaver.selection.ts `leaverSeriesLeftovers`). A series item that didn't move its
     * series moves these one by one, so the occurrences the selection left to it never stay with the leaver.
     */
    seriesLeftovers?: (seriesId: string, owners: readonly string[], since: Date) => Promise<string[]>;
    /** Leaver runs: tells each new owner what they received (missing: nobody is told). */
    notifyOwners?: (notices: OwnerNotice[]) => Promise<void>;
    /** Undo runs (CRM-469): puts back one record from an audit entry of the undone run (missing: such items fail). */
    undoEntry?: (module: MassModuleKey, entryId: string, user: AuthUser) => Promise<RecordOutcome>;
    now: () => Date;
    chunkRecords?: number;
    chunkMaxMs?: number;
    heartbeatMs?: number;
}

// ── One record ───────────────────────────────────────────────────────────────

export type RecordOutcome =
    | { kind: 'succeeded'; label: string }
    | { kind: 'skipped' | 'failed'; label: string; reason: string; matches?: DuplicateMatchDto[] };

const LOCK_CODES = new Set([FOLLOW_UP_ACTIVITY_LOCKED, EXTERNAL_EVENT_LOCKED, PARENT_LOCKED]);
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
export function recordLabel(info: Pick<MassModuleInfo, 'codeKey' | 'entityType'>, id: string, record: object | null): string {
    if (!record) return id;
    const row = record as Record<string, unknown>;
    const code = info.codeKey ? text(row[info.codeKey]) : undefined;
    const name = labelFromChanges(info.entityType, id, row);
    return [code, name].filter(Boolean).join(' · ') || id;
}

const sameUser = (a: unknown, b: string) => typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why a run skips a record the user can't edit. */
export const VIEW_ONLY_SKIP_REASON = "You can only view this record (your role can't edit it)";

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

    // A record the user can only view is left as it is, and listed with why (CRM-489); the update would refuse it too.
    if (record && !canEditRecord(user, module, record as EditableRow)) return { kind: 'skipped', label, reason: VIEW_ONLY_SKIP_REASON };

    const current = record ?? {};
    let patch: Record<string, unknown>;
    if (action === 'transfer') {
        const assignTo = params.assignTo ?? '';
        if (sameUser(current.assignedTo, assignTo)) return { kind: 'skipped', label, reason: `Already assigned to ${params.assignToName || assignTo}` };
        // Leaver runs: someone else took the record over since the run was started (no owner: the creator's, kept).
        const owner = text(current.assignedTo);
        if (owner && params.fromOwners?.length && !params.fromOwners.some((name) => sameUser(owner, name))) {
            return { kind: 'skipped', label, reason: `Now assigned to ${owner}` };
        }
        patch = { assignedTo: assignTo };
    } else if (params.changes) {
        // Bulk update (CRM-467): only the fields this record doesn't hold yet, in one save.
        patch = {};
        const custom: Record<string, unknown> = {};
        if (params.assignTo && !sameUser(current.assignedTo, params.assignTo)) patch.assignedTo = params.assignTo;
        for (const change of params.changes) {
            const now = change.isCustom ? mergedCustomFields(current, {})[change.fieldKey] : current[change.fieldKey];
            if (sameMassValue(change.fieldType, now, change.value)) continue;
            if (change.isCustom) custom[change.fieldKey] = change.value;
            else patch[change.fieldKey] = change.value;
        }
        if (Object.keys(custom).length > 0) patch.customFields = mergedCustomFields(current, custom);
        if (Object.keys(patch).length === 0) return { kind: 'skipped', label, reason: 'Already set' };
    } else {
        const key = params.fieldKey ?? '';
        const now = params.isCustom ? mergedCustomFields(current, {})[key] : current[key];
        if (sameMassValue(params.fieldType ?? 'text', now, params.value)) return { kind: 'skipped', label, reason: 'Already set' };
        // A custom field is sent with the record's other custom fields unchanged (the patch replaces the whole bag).
        patch = params.isCustom ? { customFields: mergedCustomFields(current, { [key]: params.value }) } : { [key]: params.value };
    }

    try {
        // Duplicate rules (DAT-01) run only for the match fields this item changes, even an `always` rule. A run has no
        // request to confirm a warning with, so an item that hits a warn rule fails with its message.
        await runWithDuplicatePolicy({ updateMode: 'changedOnly' }, () => service.update(id, withLeadStatus(module, current, patch), user));
        return { kind: 'succeeded', label };
    } catch (err) {
        if (isStatus(err, 404)) return { kind: 'skipped', label, reason: ALREADY_DELETED };
        // Follow-up activities and meetings organized outside the CRM keep their owner / times: their lead,
        // opportunity or organizer carries them. An opportunity with a sub-opportunity is locked for most roles (CRM-694).
        if (err instanceof HttpError && LOCK_CODES.has(err.code ?? '')) return { kind: 'skipped', label, reason: err.message };
        // A duplicate rule's refusal keeps the records it matched, so the result can show them with a View link.
        const matches = err instanceof HttpError ? err.duplicates?.matches : undefined;
        return { kind: 'failed', label, reason: describeError(err), ...(matches?.length ? { matches } : {}) };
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

export const isMassModule = (key: string): key is MassModuleKey => Object.prototype.hasOwnProperty.call(MASS_MODULES, key);

/** The run's summary audit entry (one per run, written when it ends). `extra`: more `changes` (leaver runs). */
export function massRunAuditEntry(
    run: Pick<MassAction, 'id' | 'module' | 'action' | 'summary' | 'total'>,
    outcome: MassRunStatus,
    counts: { processed: number; succeeded: number; skipped: number; failed: number },
    message: string | null,
    changedBy: string,
    extra: Record<string, unknown> = {},
): AuditEntry {
    return {
        entityType: 'MassAction',
        entityId: run.id,
        action: 'MASS_ACTION',
        changedBy,
        changes: {
            entity: run.module,
            action: run.action,
            summary: run.summary,
            outcome,
            total: run.total,
            processed: counts.processed,
            succeeded: counts.succeeded,
            skipped: counts.skipped,
            failed: counts.failed,
            ...(message ? { message } : {}),
            ...extra,
        },
    };
}

// ── Leaver runs (SEC-11) ─────────────────────────────────────────────────────

/**
 * One module of a leaver run: its items done, one count each (`succeeded + skipped + failed` = its items processed),
 * and `moved`: the occurrences moved one by one under series items that couldn't move their series (moveLeftovers),
 * records that changed owner on top of the items.
 */
export type ModuleTally = { succeeded: number; skipped: number; failed: number; moved?: number };
export type ModuleCounts = Partial<Record<MassModuleKey, ModuleTally>>;

/** The records of `module` a leaver run gave their new owner: the items moved plus the occurrences moved one by one. */
export const recordsMovedIn = (modules: ModuleCounts, module: MassModuleKey): number => (modules[module]?.succeeded ?? 0) + (modules[module]?.moved ?? 0);

/** A leaver run changed the owner of at least one record (an item, or an occurrence moved one by one). */
export const leaverMovedAny = (succeeded: number, modules: ModuleCounts): boolean => succeeded > 0 || Object.values(modules).some((tally) => (tally?.moved ?? 0) > 0);

/** The module an item of a leaver run counts under (a repeating series under activities); null when it isn't one. */
export function leaverItemModule(item: string): LeaverModuleKey | null {
    const parsed = parseLeaverItem(item);
    if (!parsed) return null;
    return parsed.module === SERIES_ITEM ? 'activities' : parsed.module;
}

/**
 * Per module of a leaver run, rebuilt from the row (only when it has no `moduleCountsJson`): the records done so far
 * (`ids` up to `processed`) less the skipped / failed ones its details list. Exact while the run kept every detail
 * (MAX_DETAILS). With the run's `totals`, the skips and failures past the kept details are never counted as moved:
 * they are taken from the last modules first (details are kept in run order, so the dropped ones are the later items).
 */
export function leaverModuleCounts(
    ids: readonly string[],
    processed: number,
    details: readonly MassDetail[],
    totals?: { skipped: number; failed: number },
): ModuleCounts {
    const out: ModuleCounts = {};
    const order: MassModuleKey[] = [];
    for (const item of ids.slice(0, processed)) {
        const module = leaverItemModule(item);
        if (!module) continue;
        if (!out[module]) {
            out[module] = { succeeded: 0, skipped: 0, failed: 0 };
            order.push(module);
        }
        out[module].succeeded += 1;
    }
    const kept = { skipped: 0, failed: 0 };
    for (const detail of details) {
        const tally = detail.module ? out[detail.module] : undefined;
        if (!tally || tally.succeeded === 0) continue;
        tally.succeeded -= 1;
        tally[detail.kind] += 1;
        kept[detail.kind] += 1;
    }
    if (totals) {
        for (const kind of ['failed', 'skipped'] as const) {
            let missing = Math.max(0, totals[kind] - kept[kind]);
            for (const module of [...order].reverse()) {
                const tally = out[module]!;
                const n = Math.min(missing, tally.succeeded);
                tally.succeeded -= n;
                tally[kind] += n;
                missing -= n;
                if (missing === 0) break;
            }
        }
    }
    return out;
}

/** The per-module counts a leaver run stored, else rebuilt from its ids and details (leaverModuleCounts). */
export function storedModuleCounts(
    run: Pick<MassAction, 'idsJson' | 'detailsJson' | 'moduleCountsJson'>,
    counts: { processed: number; skipped: number; failed: number },
): ModuleCounts {
    const stored = parse<ModuleCounts | null>(run.moduleCountsJson, null);
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) return stored;
    return leaverModuleCounts(parse<string[]>(run.idsJson, []), counts.processed, parse<MassDetail[]>(run.detailsJson, []), counts);
}

/** What a leaver run's audit entries add: who left, the scope, the new owner per module and the counts per module. */
function leaverAuditExtra(params: LeaverParams, modules: ModuleCounts): Record<string, unknown> {
    return {
        leaver: params.leaver,
        leaverName: params.leaverName,
        leaverUserId: params.leaverUserId,
        scope: params.scope,
        owners: Object.fromEntries(params.parts.map((part) => [part.module, part.assignTo])),
        modules,
    };
}

/**
 * The audit entries of a run that ended: its MASS_ACTION entry, and for a leaver run the same entry on the leaver's
 * own User trail (which Admin › Users admins can read; MassAction entries are Monitoring's).
 */
export function massRunAuditEntries(
    run: Pick<MassAction, 'id' | 'module' | 'action' | 'summary' | 'total' | 'paramsJson' | 'idsJson' | 'detailsJson' | 'moduleCountsJson'>,
    outcome: MassRunStatus,
    counts: { processed: number; succeeded: number; skipped: number; failed: number },
    message: string | null,
    changedBy: string,
    moduleCounts?: ModuleCounts,
): AuditEntry[] {
    const params = parse<unknown>(run.paramsJson, null);
    if (run.module !== LEAVER_MODULE || !isLeaverParams(params)) return [massRunAuditEntry(run, outcome, counts, message, changedBy)];
    const modules = moduleCounts ?? storedModuleCounts(run, counts);
    const entry = massRunAuditEntry(run, outcome, counts, message, changedBy, leaverAuditExtra(params, modules));
    return [entry, { ...entry, entityType: 'User', entityId: String(params.leaverUserId), changes: { ...(entry.changes as object), runId: run.id } }];
}

/** One bell notification per new owner who received at least one record (summed over their modules). */
export function ownerNotices(runId: string, params: LeaverParams, modules: ModuleCounts, actor: string): OwnerNotice[] {
    const byOwner = new Map<string, OwnerNotice & { parts: string[] }>();
    for (const part of params.parts) {
        const n = recordsMovedIn(modules, part.module);
        if (n <= 0) continue;
        const key = part.assignTo.toLowerCase();
        const notice = byOwner.get(key) ?? { runId, username: part.assignTo, count: 0, breakdown: '', leaverName: params.leaverName || params.leaver, actor, parts: [] };
        notice.count += n;
        notice.parts.push(countOf(MASS_MODULES[part.module], n));
        byOwner.set(key, notice);
    }
    return [...byOwner.values()].map(({ parts, ...notice }) => ({ ...notice, breakdown: parts.join(', ') }));
}

/** `moved`: the occurrences a series item moved one by one (moveLeftovers), counted apart from the item itself. */
type ItemOutcome = RecordOutcome & { module?: MassModuleKey; moved?: number };

/** The names a leaver run moves records from (leaver.service.ts stores them; older runs: the username). */
export const leaverOwnerNames = (params: LeaverParams): string[] => (params.ownerNames?.length ? params.ownerNames : [params.leaver]).filter(Boolean);

/** One item of a leaver run: a record through its module's service, or a repeating series through the series service. */
async function applyLeaverItem(params: LeaverParams, item: string, user: AuthUser, deps: MassRunnerDeps, since: Date): Promise<ItemOutcome> {
    const parsed = parseLeaverItem(item);
    if (!parsed) return { kind: 'failed', label: item, reason: 'Not a record this transfer can move.' };
    const module: LeaverModuleKey = parsed.module === SERIES_ITEM ? 'activities' : parsed.module;
    const info = MASS_MODULES[module];
    const part = params.parts.find((p) => p.module === module);
    if (!part) return { kind: 'skipped', module, label: parsed.id, reason: `This transfer doesn't move ${info.plural}.` };
    // Rights can change while the run goes: that module's records fail, the others carry on.
    if (!canDo(user, info.permission, 'edit')) return { kind: 'failed', module, label: parsed.id, reason: `You no longer have edit rights on ${info.plural}.` };
    const fromOwners = leaverOwnerNames(params);
    const transferParams: MassParams = { assignTo: part.assignTo, assignToName: part.assignToName, fromOwners };

    if (parsed.module !== SERIES_ITEM) {
        const outcome = await applyRecord(module, 'transfer', transferParams, deps.services(module), user, parsed.id);
        return { ...outcome, module };
    }
    const seriesLabel = (subject: string) => (subject ? `Repeating activity · ${subject}` : 'Repeating activity');
    let outcome: ItemOutcome;
    try {
        if (!deps.transferSeries) throw new HttpError('Repeating activities can’t be moved here.', 500);
        const result = await deps.transferSeries(parsed.id, part.assignTo, user, fromOwners, since);
        const label = seriesLabel(result.subject);
        // Moved: the series item moved its occurrences from `since` too.
        if (result.result === 'moved') return { kind: 'succeeded', module, label };
        const reason =
            result.result === 'same'
                ? `Already assigned to ${part.assignToName || part.assignTo}`
                : result.result === 'changed'
                  ? `Now assigned to ${result.owner}`
                  : 'The series was deleted.';
        outcome = { kind: 'skipped', module, label, reason };
    } catch (err) {
        outcome = isStatus(err, 404)
            ? { kind: 'skipped', module, label: seriesLabel(''), reason: ALREADY_DELETED }
            : { kind: 'failed', module, label: seriesLabel(''), reason: describeError(err) };
    }
    return { ...(await moveLeftovers(parsed.id, outcome, transferParams, fromOwners, user, deps, since, params.leaverName || params.leaver)), module };
}

/**
 * A series item that didn't move its series: the occurrences the selection left to it (from `since`, still the
 * leaver's) move one by one as single activities (each becomes an exception of its series), so none stays with the
 * leaver unreported. The item keeps its own outcome, with what happened to them added; any that couldn't move fail it.
 * `moved`: how many changed owner (the run counts them per module, for its notices, audit and cache drop).
 */
async function moveLeftovers(
    seriesId: string,
    outcome: RecordOutcome,
    params: MassParams,
    fromOwners: readonly string[],
    user: AuthUser,
    deps: MassRunnerDeps,
    since: Date,
    leaverName: string,
): Promise<RecordOutcome & { moved?: number }> {
    if (!deps.seriesLeftovers) return outcome;
    const reason = outcome.kind === 'succeeded' ? '' : outcome.reason;
    let ids: string[];
    try {
        ids = await deps.seriesLeftovers(seriesId, fromOwners, since);
    } catch (err) {
        logger.warn({ err: (err as Error).message, seriesId }, 'Could not read the leftover occurrences of a series');
        const lead = reason && !/[.!?]$/.test(reason) ? `${reason}.` : reason;
        return { kind: 'failed', label: outcome.label, reason: `${lead} Its future events still with ${leaverName} could not be checked.`.trim() };
    }
    if (ids.length === 0) return outcome;
    let moved = 0;
    const problems: string[] = [];
    const service = deps.services('activities');
    for (const id of ids) {
        const one = await applyRecord('activities', 'transfer', params, service, user, id);
        if (one.kind === 'succeeded') moved += 1;
        else if (one.kind === 'failed') problems.push(one.reason);
    }
    // "Now assigned to kumar" → "Now assigned to kumar." before what follows.
    const notes = [reason && !/[.!?]$/.test(reason) ? `${reason}.` : reason];
    if (moved > 0) notes.push(`${moved} future ${moved === 1 ? 'event' : 'events'} still with ${leaverName} moved one by one.`);
    if (problems.length > 0) notes.push(`${problems.length} could not be moved: ${problems[0]}`);
    const text = notes.filter(Boolean).join(' ').slice(0, 500);
    if (problems.length > 0) return { kind: 'failed', label: outcome.label, reason: text, moved };
    return outcome.kind === 'succeeded' ? { ...outcome, moved } : { ...outcome, reason: text, moved };
}

/**
 * Claims and processes run `runId` (no-op when another process holds it or it has ended). Never throws: a server
 * error ends the run as failed with a message.
 */
export async function runMassAction(runId: string, deps: MassRunnerDeps): Promise<void> {
    const startedAt = deps.now();
    // The runner's claim: only the runner whose token the row carries writes progress or the outcome.
    const token = randomUUID();
    if (!(await deps.store.claim(runId, startedAt, staleBefore(startedAt), token))) return;
    const run = await deps.store.get(runId);
    if (!run) return;

    const ids = parse<string[]>(run.idsJson, []);
    const params = parse<MassRunParams>(run.paramsJson, {});
    const leaver = run.module === LEAVER_MODULE && isLeaverParams(params) ? params : null;
    const origin = parse<Partial<AuditOrigin> | null>(run.originJson, null);
    const action = run.action as MassRunAction;
    const counts = { processed: run.processed, succeeded: run.succeeded, skipped: run.skipped, failed: run.failed };
    const details = parse<MassDetail[]>(run.detailsJson, []);
    // Leaver runs: per module, as stored with the progress (a resumed run), then counted on per item.
    const moduleCounts: ModuleCounts = leaver ? storedModuleCounts(run, counts) : {};
    // The occurrences of the leaver's series the selection left to the series items start from here.
    const since = leaver?.selectedAt && !Number.isNaN(Date.parse(leaver.selectedAt)) ? new Date(leaver.selectedAt) : run.createdAt;
    const progress = (): MassProgress => ({
        ...counts,
        detailsJson: JSON.stringify(details),
        ...(leaver ? { moduleCountsJson: JSON.stringify(moduleCounts) } : {}),
        heartbeatAt: deps.now(),
    });

    // Row reads and writes go one at a time (the heartbeat timer writes too).
    let lost = false;
    let pending: Promise<unknown> = Promise.resolve();
    const serial = <T>(fn: () => Promise<T>): Promise<T> => {
        const next = pending.then(fn);
        pending = next.catch(() => undefined);
        return next;
    };
    const markLost = () => {
        if (!lost) logger.warn({ runId }, 'Mass update taken over or ended elsewhere; this runner stops');
        lost = true;
        return false;
    };
    const save = () =>
        serial(async () => {
            if (lost) return false;
            const data = progress();
            if (!(await deps.store.progress(runId, data, token))) return markLost();
            return true;
        });
    let ticker: NodeJS.Timeout | undefined;
    const stopTicker = () => {
        clearInterval(ticker);
        ticker = undefined;
    };

    let actorName = run.requestedBy;
    const end = async (status: MassRunStatus, message: string | null) => {
        stopTicker();
        const finished = await serial(async () => {
            if (lost) return false;
            if (await deps.store.finish(runId, { ...progress(), status, message, finishedAt: deps.now() }, token)) return true;
            return markLost();
        });
        // Taken over or ended elsewhere: whoever holds the run writes its outcome.
        if (!finished) return;
        const touched: MassModuleKey[] = leaver ? [...new Set(leaver.parts.map((p) => p.module))] : isMassModule(run.module) ? [run.module] : [];
        if (leaver ? leaverMovedAny(counts.succeeded, moduleCounts) : counts.succeeded > 0) {
            for (const module of touched) {
                await deps.invalidate(module).catch((err: Error) => logger.warn({ err: err.message, runId }, 'Could not drop caches after a mass update'));
            }
        }
        for (const entry of massRunAuditEntries(run, status, counts, message, actorName, leaver ? moduleCounts : undefined)) {
            await deps.audit(entry).catch((err: Error) => logger.warn({ err: err.message, runId }, 'Could not audit a mass update'));
        }
        if (leaver && deps.notifyOwners) {
            const notices = ownerNotices(run.id, leaver, moduleCounts, actorName);
            if (notices.length > 0) await deps.notifyOwners(notices).catch((err: Error) => logger.warn({ err: err.message, runId }, 'Could not notify the new owners'));
        }
    };

    try {
        if (run.module === LEAVER_MODULE) {
            if (!leaver || action !== 'transfer') return await end('failed', 'This record transfer is incomplete, so it stopped.');
        } else if (!isMassModule(run.module)) {
            return await end('failed', `Unknown module "${run.module}".`);
        }
        // Fail closed: without Admin › Roles every check would use the role names' old defaults.
        if (!(await deps.loadRoles())) return await end('failed', 'Roles could not be loaded, so the run stopped. Start it again.');
        const actor = await deps.loadActor(run.requestedById);
        if (!actor || !actor.isActive) return await end('failed', `${run.requestedBy} is no longer an active user, so the run stopped.`);
        actorName = actor.username;
        const user: AuthUser = { id: actor.id, username: actor.username, role: actor.role };
        let applyItem: (item: string) => Promise<ItemOutcome>;
        if (leaver) {
            // A leaver run is started from Admin › Users; each module's edit right is checked per record.
            if (!hasAdminArea(user, 'users')) return await end('failed', `${actor.username} can no longer manage users, so the run stopped.`);
            applyItem = (item) => applyLeaverItem(leaver, item, user, deps, since);
        } else {
            const module = run.module as MassModuleKey;
            const info = MASS_MODULES[module];
            const undoParams = params as MassParams;
            // Undoing a delete restores records, which needs Delete as the delete did.
            const needed = action === 'delete' || (action === UNDO_ACTION && undoParams.undoAction === 'delete') ? 'delete' : 'edit';
            // A list's Bulk update (CRM-467) needs only the module right; Mass Update also the Data admin area.
            if (run.source === LIST_SOURCE) {
                if (!canDo(user, info.permission, needed)) return await end('failed', `${actor.username} can no longer ${needed} ${info.plural}, so the run stopped.`);
            } else if (!hasAdminArea(user, 'data') || !canDo(user, info.permission, needed)) {
                return await end('failed', `${actor.username} can no longer ${needed} ${info.plural} from the Data admin area, so the run stopped.`);
            }
            if (action === UNDO_ACTION) {
                const undoEntry = deps.undoEntry;
                applyItem = undoEntry ? (entryId) => undoEntry(module, entryId, user) : async (entryId) => ({ kind: 'failed', label: entryId, reason: 'Undo is not available.' });
            } else {
                const service = deps.services(module);
                applyItem = (id) => applyRecord(module, action, params as MassParams, service, user, id);
            }
        }
        const chunkRecords = deps.chunkRecords ?? CHUNK_RECORDS;
        const chunkMaxMs = deps.chunkMaxMs ?? CHUNK_MAX_MS;
        ticker = setInterval(() => void save().catch((err: Error) => logger.warn({ err: err.message, runId }, 'Could not write a mass update heartbeat')), deps.heartbeatMs ?? HEARTBEAT_MS);
        ticker.unref();

        const walk = async () => {
            while (counts.processed < ids.length) {
                const fresh = await serial(() => deps.store.get(runId));
                // Ended, or taken over by another process (the row carries another claim): stop without touching it.
                if (!fresh || fresh.status !== 'running' || fresh.claimToken !== token) return void markLost();
                if (fresh.cancelRequested) return end('cancelled', fresh.message ?? 'Cancelled.');
                // Roles, groups and Reports to as they are now (a long run outlives the snapshot).
                if (!(await deps.loadRoles())) return end('failed', `Roles could not be loaded, so the run stopped after ${counts.processed} of ${run.total} records. Start it again to finish the rest.`);
                const chunkStart = Date.now();
                let done = 0;
                while (!lost && counts.processed < ids.length && done < chunkRecords && (done === 0 || Date.now() - chunkStart < chunkMaxMs)) {
                    const item = ids[counts.processed];
                    const outcome = await applyItem(item);
                    counts[outcome.kind] += 1;
                    if (outcome.module) {
                        const tally = (moduleCounts[outcome.module] ??= { succeeded: 0, skipped: 0, failed: 0 });
                        tally[outcome.kind] += 1;
                        // Occurrences a series item moved one by one: owners changed, apart from the item's own count.
                        if (outcome.moved) tally.moved = (tally.moved ?? 0) + outcome.moved;
                    }
                    if (outcome.kind !== 'succeeded' && details.length < MAX_DETAILS) {
                        // A leaver item's id is the record's (or the series'), with its module.
                        const id = leaver ? (parseLeaverItem(item)?.id ?? item) : item;
                        details.push({
                            id,
                            label: outcome.label,
                            reason: outcome.reason,
                            kind: outcome.kind,
                            ...(outcome.module ? { module: outcome.module } : {}),
                            ...('matches' in outcome && outcome.matches ? { matches: outcome.matches } : {}),
                        });
                    }
                    counts.processed += 1;
                    done += 1;
                }
                if (!(await save())) return;
            }
            return end('completed', null);
        };
        await runWithAuditOrigin(
            { ...origin, source: 'JOB', requestId: run.id, actorId: user.id, actorRole: user.role, route: origin?.route ?? 'job:mass-action' },
            () => runWithQuietNotifications(() => runWithChangedCustomFieldsRequired(walk)),
        );
    } catch (err) {
        logger.error({ err: (err as Error).message, runId }, 'Mass update failed');
        await end('failed', `The run stopped because of a server error after ${counts.processed} of ${run.total} records. Start it again to finish the rest.`).catch(
            (finishErr: Error) => logger.error({ err: finishErr.message, runId }, 'Could not mark a mass update as failed'),
        );
    } finally {
        stopTicker();
    }
}
