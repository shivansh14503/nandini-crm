import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { ImportRun } from '../../generated/prisma/client.js';
import { importUndoQueue, tryEnqueue } from '../../jobs/queues.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { currentAuditOrigin, runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { revertEntry, type RevertableEntry, type RevertResult } from '../audit/auditActions.service.js';
import { buildLabeler } from '../audit/auditAdmin.service.js';
import { parseChanges } from '../audit/audit.format.js';
import { planUndo, undoBlockFor, type UndoFieldPlan } from '../audit/auditUndo.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { MASS_MODULES, type MassModuleInfo, type MassModuleKey } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME } from '../mass-actions/massAction.registry.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import { ensureFresh as ensureRolesFresh, isLoaded as rolesLoaded } from '../roles/roleRegistry.js';
import { canDo, hasAdminArea } from '../shared/accessControl.js';
import type { BulkDeleteResult } from '../shared/transactions.js';
import { importRunStore, type ImportRunStore } from './importRun.store.js';
import {
    addUndoDetail,
    cancelOriginOf,
    detailKey,
    entryLabel,
    finalUndoStatus,
    IMPORT_UNDO_CHUNK,
    IMPORT_UNDO_HEARTBEAT_MS,
    IMPORT_UNDO_STALE_MS,
    parseUndoCounts,
    parseUndoDetails,
    parseUndoItem,
    parseUndoOptions,
    undoIsStale,
    type CancelOrigin,
    type UndoAuditEntry,
    type UndoCounts,
    type UndoDetail,
    type UndoOutcome,
} from './importUndo.items.js';
import {
    assertUndoAccess,
    checkCreated,
    deletesCategory,
    importModuleOf,
    loadUndoRun,
    primaryDemotionKept,
    primaryDemotionOf,
    prismaUndoReader,
    undoGuard,
    UNDO_REASONS,
    type UndoReader,
} from './importUndo.plan.js';

/**
 * "Undo this import" (DAT-04 PR D, spec §5.2-§5.4; system-design §5.11): the start / cancel calls of
 * POST /api/admin/imports/:id/undo(/cancel) and the runner. The undo's state lives on the ImportRun (RecordMerge
 * pattern): the frozen item list, a cursor, counts, details, a claim token and a heartbeat. One job per undo on its own
 * queue (`crm-import-undo`, concurrency 1), in-process without Redis; a stale one is resumed by the import run sweep.
 *
 * Items are re-checked just before each acts: updates are put back only where a field still holds the imported value
 * (`revertEntry`, never over a later change); a created record is deleted only while it is live, not merged, not
 * converted, has nothing linked to it since, and (unless the admin ticked "Also delete…") was not changed since. Every
 * item is idempotent (`findReversal`, a 404 or an already deleted record come back `already`), so a resume or a second
 * undo of a partly undone import simply carries on. Progress (cursor, counts, details) is saved after every item; an
 * item this run already wrote before a crash (its REVERT / DELETE carries this run's request id) is read back as what
 * it came to, not `already`.
 */

const MESSAGE_MAX = 300;
const clip = (text: string) => (text.length > MESSAGE_MAX ? `${text.slice(0, MESSAGE_MAX - 1)}…` : text);
const statusOf = (err: unknown) => (typeof err === 'object' && err !== null ? (err as { statusCode?: number }).statusCode : undefined);
const codeOf = (err: unknown) => (err instanceof HttpError ? err.code : undefined);
const describe = (err: unknown) => clip(err instanceof Error ? err.message : String(err));

/** The person an undo acts as, from its stored origin (`actorId`), else by username. */
export interface UndoActor {
    id: number;
    username: string;
    role: string;
    isActive: boolean;
}

export interface UndoRunnerDeps {
    store: Pick<ImportRunStore, 'get' | 'undoClaim' | 'undoBeat' | 'undoEnd'>;
    reader: UndoReader;
    loadActor(who: { id?: number; username: string }): Promise<UndoActor | null>;
    /** Admin › Roles loaded (false: access would be checked against old defaults, so the undo stops). */
    loadRoles(): Promise<boolean>;
    /** `revertEntry` inside the undo's scopes (quiet notifications, `changedOnly` duplicate rules accepting warns). */
    revert(row: RevertableEntry, admin: AuthUser): Promise<RevertResult>;
    /** The module's own delete of one record (soft delete, follow-ups cancelled, DELETE entry). */
    remove(module: MassModuleKey, id: string, admin: AuthUser): Promise<BulkDeleteResult>;
    /** Field labels of a module (`label(module, key)`), for the reasons. */
    labels(): Promise<(module: string, key: string) => string>;
    audit(entry: AuditEntry): Promise<void>;
    invalidate(module: MassModuleKey): Promise<void>;
    now(): Date;
}

const parseOrigin = (json: string | null): Partial<AuditOrigin> => {
    if (!json) return {};
    try {
        return JSON.parse(json) as Partial<AuditOrigin>;
    } catch {
        return {};
    }
};

/** The job origin every entry of the undo carries: the admin's request (IP, session…), source JOB, the undo's request id. */
export const undoOrigin = (run: Pick<ImportRun, 'undoOriginJson' | 'undoRequestId' | 'id'>, actor?: Pick<UndoActor, 'id' | 'role'>) => ({
    ...parseOrigin(run.undoOriginJson),
    source: 'JOB' as const,
    route: 'job:import-undo',
    requestId: run.undoRequestId ?? `${run.id}-undo`,
    ...(actor ? { actorId: actor.id, actorRole: actor.role } : {}),
});

/** The IMPORT_UNDO summary entry (one per undo run, when it ends). */
export function undoAuditEntry(
    run: Pick<ImportRun, 'id' | 'entity' | 'fileName' | 'undoOptionsJson'>,
    outcome: string,
    counts: UndoCounts,
    changedBy: string,
    cancelled = false,
): AuditEntry {
    return {
        entityType: 'Import',
        entityId: run.id,
        action: 'IMPORT_UNDO',
        changedBy,
        changes: {
            entity: run.entity,
            fileName: run.fileName,
            outcome,
            ...counts,
            deleteChanged: parseUndoOptions(run.undoOptionsJson).deleteChanged === true,
            ...(cancelled ? { cancelled: true } : {}),
        },
    };
}

/** What one revert item came to, in words (spec §5.2). */
export function revertOutcome(result: RevertResult, label: (key: string) => string): { outcome: UndoOutcome; reason: string | null } {
    const names = (plans: readonly UndoFieldPlan[]) => [...new Set(plans.map((p) => label(p.key)))].join(', ');
    const kept: string[] = [];
    if (result.conflicts.length) kept.push(`Kept ${names(result.conflicts)}: changed since the import`);
    if (result.notReverted.length) kept.push(`${names(result.notReverted)} not taken back by the module's rules`);
    const blocked = result.blocked.filter((p) => p.reason);
    if (result.blocked.length) kept.push(`${names(result.blocked)} can't be put back${blocked[0]?.reason ? ` (${blocked[0].reason})` : ''}`);
    if (result.ready.length === 0) {
        if (kept.length) return { outcome: 'kept', reason: kept.join('; ') };
        return { outcome: 'already', reason: 'Already back as it was' };
    }
    if (result.undone.length === 0) return { outcome: 'kept', reason: kept.join('; ') || 'Not taken back' };
    if (kept.length) return { outcome: 'partial', reason: kept.join('; ') };
    return { outcome: 'reverted', reason: null };
}

interface ItemResult {
    outcome: UndoOutcome;
    label: string | null;
    reason: string | null;
    /** The module touched (cache invalidation). */
    module?: MassModuleKey;
}

interface ItemContext {
    run: ImportRun;
    admin: AuthUser;
    module: MassModuleInfo;
    deleteChanged: boolean;
    labels: (module: string, key: string) => string;
    /** The records the import created (its delete items): record id → CREATE audit id. */
    creates: Map<string, string>;
}

/** Whether a REVERT / DELETE entry was written by this undo run (its request id, since this run was queued). */
const byThisRun = (run: ImportRun, written: { requestId: string | null; createdAt: Date } | null): boolean =>
    Boolean(written && run.undoRequestId && written.requestId === run.undoRequestId && run.undoRequestedAt && written.createdAt.getTime() >= run.undoRequestedAt.getTime());

/** Of `ids`, the undo's verdict on each record the import created: whether it is deleted now (re-checked), and its label. */
async function createdVerdicts(deps: UndoRunnerDeps, ctx: ItemContext, ids: string[]): Promise<Map<string, { deletes: boolean; label: string }>> {
    const out = new Map<string, { deletes: boolean; label: string }>();
    if (ctx.module.entityType !== 'Contact') return out;
    const entries: UndoAuditEntry[] = [];
    for (const id of ids) {
        const auditId = ctx.creates.get(id);
        if (!auditId) continue;
        const create = await deps.reader.entry(auditId);
        entries.push({ id: BigInt(auditId), action: 'CREATE', entityType: ctx.module.entityType, entityId: id, entityCode: create?.entityCode ?? null, entityLabel: create?.entityLabel ?? null });
    }
    const checks = await checkCreated(deps.reader, ctx.module, entries, ctx.run, ctx.admin);
    for (const e of entries) out.set(e.entityId, { deletes: deletesCategory(checks.get(e.entityId)!.category, ctx.deleteChanged), label: entryLabel(e) });
    return out;
}

/**
 * A revert item whose entry already has a REVERT: `already`, unless this run wrote it (a crash lost the item's outcome
 * before it was saved). Then the record is compared with the entry again to say what that write came to.
 */
async function alreadyReverted(deps: UndoRunnerDeps, ctx: ItemContext, row: NonNullable<Awaited<ReturnType<UndoReader['entry']>>>, label: string, module: MassModuleKey): Promise<ItemResult> {
    if (!byThisRun(ctx.run, await deps.reader.reversal(String(row.id)))) return { outcome: 'already', label, reason: 'Already undone' };
    const record = await deps.reader.record(row.entityType, row.entityId, ctx.admin).catch(() => null);
    if (!record) return { outcome: 'reverted', label, reason: null, module };
    const plans = planUndo(parseChanges(row.changesJson), record, undoBlockFor(row, record));
    const undone = plans.filter((p) => p.status === 'already');
    // A field that still holds the imported value after this run's write: the module didn't take it back.
    const notReverted = plans.filter((p) => p.status === 'ready');
    const result: RevertResult = {
        chosen: plans,
        ready: [...undone, ...notReverted],
        conflicts: plans.filter((p) => p.status === 'conflict'),
        blocked: plans.filter((p) => p.status === 'blocked'),
        undone,
        notReverted,
    };
    return { ...revertOutcome(result, (key) => ctx.labels(row.module, key)), label, module };
}

async function revertItem(deps: UndoRunnerDeps, ctx: ItemContext, auditId: string): Promise<ItemResult> {
    const row = await deps.reader.entry(auditId);
    if (!row) return { outcome: 'failed', label: null, reason: 'The audit entry of this change is missing' };
    const label = entryLabel(row);
    const info = importModuleOf(row.entityType);
    if (!info) return { outcome: 'kept', label, reason: 'Not a CRM record' };
    if (!canDo(ctx.admin, info.permission, 'edit')) return { outcome: 'kept', label, reason: `You can't edit ${info.plural}` };
    if (row.action === 'FOLLOW_UP') return { outcome: 'kept', label, reason: 'A recorded follow-up isn’t undone: change it on the record' };
    // Making a demoted primary contact primary again demotes the organization's primary now: only one this undo deletes.
    if (primaryDemotionOf(row)) {
        const kept = await primaryDemotionKept(deps.reader, row.entityId, (ids) => createdVerdicts(deps, ctx, ids));
        if (kept) return { outcome: 'kept', label, reason: kept };
    }
    try {
        const result = await deps.revert(row, ctx.admin);
        const verdict = revertOutcome(result, (key) => ctx.labels(row.module, key));
        return { ...verdict, label, module: info.key };
    } catch (err) {
        if (codeOf(err) === 'ALREADY_REVERSED') return await alreadyReverted(deps, ctx, row, label, info.key);
        if (statusOf(err) === 404) return { outcome: 'kept', label, reason: UNDO_REASONS.deletedSince };
        if (statusOf(err) === 403) return { outcome: 'kept', label, reason: UNDO_REASONS.noEdit };
        return { outcome: 'failed', label, reason: describe(err) };
    }
}

async function deleteItem(deps: UndoRunnerDeps, ctx: ItemContext, recordId: string, createAuditId: string): Promise<ItemResult> {
    const create = await deps.reader.entry(createAuditId);
    const entry = { id: BigInt(createAuditId), action: 'CREATE', entityType: ctx.module.entityType, entityId: recordId, entityCode: create?.entityCode ?? null, entityLabel: create?.entityLabel ?? null };
    const label = entryLabel(entry);
    // Re-checked now, whatever the plan said (spec §5.3).
    const check = (await checkCreated(deps.reader, ctx.module, [entry], ctx.run, ctx.admin)).get(recordId)!;
    if (!deletesCategory(check.category, ctx.deleteChanged)) {
        if (check.category === 'alreadyDeleted') {
            // Deleted by this run before a crash lost the item's outcome: it still counts as deleted.
            if (byThisRun(ctx.run, await deps.reader.lastDelete(ctx.module.entityType, recordId))) return { outcome: 'deleted', label, reason: null, module: ctx.module.key };
            return { outcome: 'already', label, reason: check.reason };
        }
        const reason = check.category === 'changedSince' ? `${UNDO_REASONS.changed} (not chosen for deleting)` : check.reason;
        return { outcome: 'kept', label, reason };
    }
    try {
        const result = await deps.remove(ctx.module.key, recordId, ctx.admin);
        if (result.deleted > 0) return { outcome: 'deleted', label, reason: null, module: ctx.module.key };
        return { outcome: 'already', label, reason: UNDO_REASONS.deleted };
    } catch (err) {
        if (statusOf(err) === 404) return { outcome: 'already', label, reason: UNDO_REASONS.deleted };
        if (statusOf(err) === 403) return { outcome: 'kept', label, reason: UNDO_REASONS.noDelete };
        return { outcome: 'failed', label, reason: describe(err) };
    }
}

/**
 * The user who asked for the undo as the runner checks them now: active, Admin › Roles loaded, and either the Data
 * area or the importer themselves (CRM-475: an importer may undo their own import). Null (with why) when they can't.
 */
async function currentAdmin(deps: UndoRunnerDeps, run: ImportRun): Promise<{ admin: AuthUser } | { stop: string }> {
    const origin = parseOrigin(run.undoOriginJson);
    const who = run.undoRequestedBy ?? run.requestedBy;
    const actor = await deps.loadActor({ id: origin.actorId, username: who });
    if (!actor || !actor.isActive) return { stop: `${who} is no longer an active user, so the undo stopped.` };
    if (!(await deps.loadRoles())) return { stop: 'Admin › Roles could not be loaded, so the undo stopped. Undo the import again to carry on.' };
    const admin: AuthUser = { id: actor.id, username: actor.username, role: actor.role };
    if (!hasAdminArea(admin, 'data') && actor.id !== run.requestedById) return { stop: `${actor.username} no longer has the Data admin area, so the undo stopped.` };
    return { admin };
}

/**
 * Runs (or carries on) the undo of import `importId`: claims it, works through its frozen items from the cursor in
 * chunks, and ends it. Does nothing when the undo isn't queued / running, or another live runner holds it.
 */
export async function runImportUndoWith(importId: string, deps: UndoRunnerDeps): Promise<void> {
    const head = await deps.store.get(importId);
    if (!head || (head.undoStatus !== 'queued' && head.undoStatus !== 'running')) return;
    const token = randomUUID();
    const staleBefore = new Date(deps.now().getTime() - IMPORT_UNDO_STALE_MS);
    if ((await deps.store.undoClaim(importId, token, staleBefore)).count !== 1) return;
    const run = (await deps.store.get(importId))!;
    const items: string[] = (() => {
        try {
            return JSON.parse(run.undoItemsJson ?? '[]') as string[];
        } catch {
            return [];
        }
    })();
    const counts = parseUndoCounts(run.undoCountsJson);
    const details = parseUndoDetails(run.undoDetailsJson);
    let processed = run.undoProcessed;
    const touched = new Set<MassModuleKey>();
    let lost = false;
    const heartbeat = setInterval(() => {
        void deps.store
            .undoBeat(importId, token)
            .then((r) => {
                if (r.count !== 1) lost = true;
            })
            .catch(() => undefined);
    }, IMPORT_UNDO_HEARTBEAT_MS);
    heartbeat.unref();

    const progress = () => ({ undoProcessed: processed, undoCountsJson: JSON.stringify(counts), undoDetailsJson: JSON.stringify(details) });
    let changedBy = run.undoRequestedBy ?? run.requestedBy;
    /** `by`: the admin who cancelled the undo (their request's origin), whose summary entry it then is. */
    const end = async (status: 'undone' | 'partly_undone' | 'undo_failed', cancelled = false, by?: { username: string; origin: CancelOrigin | undefined }) => {
        if ((await deps.store.undoEnd(importId, token, status, progress())).count !== 1) return;
        await Promise.allSettled([...touched].map((m) => deps.invalidate(m)));
        const who = by?.username ?? changedBy;
        const origin = undoOrigin(by ? { ...run, undoOriginJson: JSON.stringify(by.origin ?? {}) } : run);
        await runWithAuditOrigin(origin, () => deps.audit(undoAuditEntry(run, status, counts, who, cancelled))).catch((err: Error) =>
            logger.warn({ importId, err: err.message }, 'Import undo: summary audit entry failed'),
        );
        logger.info({ importId, status, counts, cancelled }, 'Import undo finished');
    };

    try {
        const module = MASS_MODULES[run.entity as MassModuleKey];
        if (!module) {
            addUndoDetail(details, { item: 'run', label: null, outcome: 'failed', reason: 'This import can’t be undone.' });
            return await end('undo_failed');
        }
        const labeler = await deps.labels();
        const deleteChanged = parseUndoOptions(run.undoOptionsJson).deleteChanged === true;
        const creates = new Map<string, string>();
        for (const item of items) {
            const parsed = parseUndoItem(item);
            if (parsed?.kind === 'c') creates.set(parsed.recordId, parsed.auditId);
        }
        while (processed < items.length) {
            // Before each chunk: still ours, not cancelled, and the admin may still do it (spec §5.4).
            const now = (await deps.store.get(importId))!;
            if (lost || now.undoClaimToken !== token) return;
            const opts = parseUndoOptions(now.undoOptionsJson);
            if (opts.cancel) return await end('partly_undone', true, opts.cancelledBy ? { username: opts.cancelledBy, origin: opts.cancelOrigin } : undefined);
            const who = await currentAdmin(deps, run);
            if ('stop' in who) {
                addUndoDetail(details, { item: 'run', label: null, outcome: 'failed', reason: who.stop });
                return await end('undo_failed');
            }
            changedBy = who.admin.username;
            const ctx: ItemContext = { run, admin: who.admin, module, deleteChanged, labels: labeler, creates };
            const actor = { id: who.admin.id, role: who.admin.role };
            const chunk = items.slice(processed, processed + IMPORT_UNDO_CHUNK);
            await runWithAuditOrigin(undoOrigin(run, actor), () =>
                runWithQuietNotifications(async () => {
                    for (const item of chunk) {
                        const parsed = parseUndoItem(item);
                        const result: ItemResult = !parsed
                            ? { outcome: 'failed', label: null, reason: 'Unreadable item' }
                            : parsed.kind === 'u'
                              ? await revertItem(deps, ctx, parsed.auditId)
                              : await deleteItem(deps, ctx, parsed.recordId, parsed.auditId);
                        counts[result.outcome]++;
                        if (result.module && (result.outcome === 'deleted' || result.outcome === 'reverted' || result.outcome === 'partial')) touched.add(result.module);
                        addUndoDetail(details, { item: detailKey(item), label: result.label, outcome: result.outcome, reason: result.reason } satisfies UndoDetail);
                        processed++;
                        // Saved after every item, so a resume re-runs at most the item that was mid-write.
                        if ((await deps.store.undoBeat(importId, token, progress())).count !== 1) {
                            lost = true;
                            return;
                        }
                    }
                }),
            );
            if (lost) return;
        }
        await end(finalUndoStatus(counts));
    } catch (err) {
        logger.error({ importId, err: (err as Error).message }, 'Import undo failed');
        addUndoDetail(details, { item: 'run', label: null, outcome: 'failed', reason: describe(err) });
        await end('undo_failed').catch(() => undefined);
    } finally {
        clearInterval(heartbeat);
    }
}

// ── Production wiring ───────────────────────────────────────────────────────

/** The scopes every write of an undo runs in: notifications quiet, duplicate rules only on changed values, warns accepted. */
const undoScopes = <T>(fn: () => Promise<T>): Promise<T> =>
    runWithQuietNotifications(() => runWithDuplicatePolicy({ updateMode: 'changedOnly', onWarn: 'accept' }, fn));

export const undoRunnerDeps: UndoRunnerDeps = {
    store: importRunStore,
    reader: prismaUndoReader,
    loadActor: async (who) => {
        const select = { id: true, username: true, role: true, isActive: true } as const;
        if (who.id) {
            const byId = await prisma.user.findUnique({ where: { id: who.id }, select });
            if (byId) return byId;
        }
        return prisma.user.findFirst({ where: { username: who.username }, select });
    },
    loadRoles: async () => {
        await ensureRolesFresh();
        return rolesLoaded();
    },
    revert: (row, admin) => revertEntry(row, admin, { wrap: undoScopes }),
    remove: (module, id, admin) => undoScopes(() => MASS_RUNTIME[module].service.bulkRemove([id], admin)),
    labels: async () => {
        const labeler = await buildLabeler(await companyFormatsService.load());
        return (module, key) => labeler.label(module, key);
    },
    audit: (entry) => auditService.record(prisma as unknown as TransactionClient, entry),
    invalidate: (module) => cacheService.invalidateEntityCaches(module),
    now: () => new Date(),
};

export const runImportUndo = (importId: string): Promise<void> => runImportUndoWith(importId, undoRunnerDeps);

/** Hands the undo to its queue, or runs it in this process without Redis (detached from the request). */
export async function dispatchImportUndo(importId: string, resume = false): Promise<void> {
    // A resume gets one job id per stale window, so every sweeping process adds one job for it, not one each.
    const jobId = resume ? `${importId}-undo-resume-${Math.floor(Date.now() / IMPORT_UNDO_STALE_MS)}` : `${importId}-undo-${Date.now()}`;
    const queued = await tryEnqueue(importUndoQueue, 'undo', { importId }, { jobId }).catch(() => null);
    if (!queued) void runImportUndo(importId).catch((err: Error) => logger.error({ importId, err: err.message }, 'Import undo failed'));
}

/** Queued / running undos nobody works on any more are picked up again (the import run sweep, every minute). */
export async function resumeStaleUndos(
    store: Pick<ImportRunStore, 'findStaleUndos' | 'liveUndoRunning'> = importRunStore,
    dispatch: (id: string) => Promise<void> = (id) => dispatchImportUndo(id, true),
    now = new Date(),
): Promise<string[]> {
    const staleBefore = new Date(now.getTime() - IMPORT_UNDO_STALE_MS);
    // While an undo runs, a queued one never claimed is waiting its turn in the queue, not abandoned.
    const stale = await store.findStaleUndos(staleBefore, 20, await store.liveUndoRunning(staleBefore));
    for (const run of stale) await dispatch(run.id);
    if (stale.length) logger.info({ undos: stale.map((r) => r.id) }, 'Import undo: resumed stale undos');
    return stale.map((r) => r.id);
}

// ── POST /api/admin/imports/:id/undo and /undo/cancel ───────────────────────

export const importUndoBodySchema = z.object({ deleteChanged: z.boolean().optional() }).strict();

export interface UndoServiceDeps {
    store: Pick<ImportRunStore, 'get' | 'undoQueue' | 'undoCancelIdle' | 'undoRequestCancel' | 'liveUndoRunning'>;
    reader: UndoReader;
    dispatch(importId: string, resume: boolean): Promise<void>;
    audit(entry: AuditEntry): Promise<void>;
    now(): Date;
}


export function createImportUndoService(deps: UndoServiceDeps) {
    /** `own`: the importer's route (CRM-475), their own imports only; else the Data admin route. */
    const load = async (params: unknown, admin: AuthUser, own = false) => {
        const run = await loadUndoRun(params, (id) => deps.store.get(id));
        assertUndoAccess(run, admin, own);
        return run;
    };
    return {
        /**
         * POST /:id/undo { deleteChanged? } → 202 { undoStatus: 'queued' | 'running' }. A stale queued / running undo is
         * resumed; a `partly_undone` / `undo_failed` one starts again from a fresh plan. 409 refusals and 403 as the plan.
         */
        async start(params: unknown, body: unknown, admin: AuthUser, opts: { own?: boolean } = {}): Promise<{ undoStatus: string }> {
            const { deleteChanged = false } = importUndoBodySchema.parse(body ?? {});
            const run = await load(params, admin, opts.own);
            const now = deps.now();
            const queueBusy = await deps.store.liveUndoRunning(new Date(now.getTime() - IMPORT_UNDO_STALE_MS));
            if ((run.undoStatus === 'queued' || run.undoStatus === 'running') && undoIsStale(run, now, queueBusy)) {
                await deps.dispatch(run.id, true);
                return { undoStatus: run.undoStatus };
            }
            const { plan, items } = await undoGuard(run, admin, deps.reader, now, queueBusy);
            const actionable = plan.created.ready + (deleteChanged ? plan.created.changedSince : 0) + plan.updated.ready + plan.side.otherReverts;
            if (actionable === 0) {
                throw new HttpError(
                    plan.created.changedSince > 0
                        ? 'Nothing to undo unless you also delete the added records changed since the import.'
                        : 'Nothing left to undo: every record of this import is already deleted, kept or back as it was.',
                    409,
                    { code: 'IMPORT_UNDO_NOTHING' },
                );
            }
            const origin = currentAuditOrigin();
            const queued = await deps.store.undoQueue(run.id, {
                requestId: run.undoRequestId ?? origin?.requestId ?? randomUUID(),
                originJson: origin ? JSON.stringify(origin) : null,
                optionsJson: JSON.stringify({ deleteChanged }),
                items: items.items,
                requestedBy: admin.username,
            });
            if (queued.count !== 1) throw new HttpError('This import is already being undone.', 409, { code: 'IMPORT_UNDO_RUNNING' });
            await deps.dispatch(run.id, false);
            return { undoStatus: 'queued' };
        },

        /**
         * POST /:id/undo/cancel → { undoStatus }: a queued (or abandoned) undo ends `partly_undone` at once; a running one
         * stops before its next chunk (`undoStatus: 'running', cancelRequested: true`). 409 IMPORT_UNDO_NOT_RUNNING.
         * Either way the IMPORT_UNDO summary entry is the canceller's (their name, IP, session), not the starter's.
         */
        async cancel(params: unknown, admin: AuthUser, opts: { own?: boolean } = {}): Promise<{ undoStatus: string; cancelRequested?: boolean }> {
            const run = await load(params, admin, opts.own);
            if (run.undoStatus !== 'queued' && run.undoStatus !== 'running') {
                throw new HttpError('This import isn’t being undone.', 409, { code: 'IMPORT_UNDO_NOT_RUNNING' });
            }
            const staleBefore = new Date(deps.now().getTime() - IMPORT_UNDO_STALE_MS);
            const live = currentAuditOrigin();
            if ((await deps.store.undoCancelIdle(run.id, staleBefore)).count === 1) {
                const counts = parseUndoCounts(run.undoCountsJson);
                const write = () => deps.audit(undoAuditEntry(run, 'partly_undone', counts, admin.username, true));
                // The live request's origin (this admin's IP, session, impersonator if any), joined to the undo's entries by its request id.
                const requestId = run.undoRequestId ?? `${run.id}-undo`;
                await (live ? runWithAuditOrigin({ ...live, requestId }, write) : runWithAuditOrigin({ source: 'API', requestId, actorId: admin.id, actorRole: admin.role }, write)).catch(
                    (err: Error) => logger.warn({ importId: run.id, err: err.message }, 'Import undo: summary audit entry failed'),
                );
                return { undoStatus: 'partly_undone' };
            }
            const options = parseUndoOptions(run.undoOptionsJson);
            const asked = await deps.store.undoRequestCancel(
                run.id,
                JSON.stringify({ ...options, cancel: true, cancelledBy: admin.username, cancelledById: admin.id, cancelOrigin: cancelOriginOf(live, admin) }),
            );
            if (asked.count !== 1) {
                // The undo ended (or was taken idle) in between: say how it stands now.
                const now = await deps.store.get(run.id);
                return { undoStatus: now?.undoStatus ?? 'partly_undone' };
            }
            return { undoStatus: 'running', cancelRequested: true };
        },
    };
}

export const importUndoService = createImportUndoService({
    store: importRunStore,
    reader: prismaUndoReader,
    dispatch: dispatchImportUndo,
    audit: (entry) => auditService.record(prisma as unknown as TransactionClient, entry),
    now: () => new Date(),
});

