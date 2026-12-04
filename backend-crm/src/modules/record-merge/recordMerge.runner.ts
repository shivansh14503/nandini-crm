import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { recordMergeQueue, tryEnqueue } from '../../jobs/queues.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { currentAuditOrigin, runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { cacheService, type CachedEntity } from '../../services/cache.service.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import {
    afterFollowUpCommit,
    cancelRecordFollowUps,
    followUpActivitiesOn,
    LEAD_FOLLOW_UP_SELECT,
    leadFollowUpTarget,
    NO_OUTCOME,
    openFollowUpWhere,
    reconcileRecordFollowUp,
    relinkFollowUpActivity,
    renameOrganizationFollowUps,
    retryOnceOnUniqueViolation,
    type LeadFollowUpRow,
} from '../activities/activity.followUp.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import type { FollowUpContext } from '../activities/activity.system.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import type { ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import { MAX_HIERARCHY_DEPTH } from '../organizations/organization.service.js';
import { assertRecordAccess, canDo } from '../shared/accessControl.js';
import { isPartnerCustomerType } from '../shared/customerType.js';
import { ackChanges } from '../shared/duplicateAudit.js';
import { invalidateSyncedCaches, propagateContactName, propagateOrganizationName, syncRelatedLabel, type NameSyncCounts } from '../shared/nameSync.js';
import { acquireLocks, lockRecords, runInTransaction, softDeleteData } from '../shared/transactions.js';
import { MERGE_ADAPTERS } from './adapters/index.js';
import { delegateOf, type Db, type MergeAdapter, type MergeRow } from './adapters/types.js';
import { planEmailMerge } from './recordMerge.emails.js';
import {
    assertPicks,
    buildMergedInput,
    EMAIL_KEY,
    groupOfKey,
    groupsOf,
    mergeableFields,
    resolvePhones,
    type Dto,
    type MergeIssue,
    type MergeSide,
} from './recordMerge.fields.js';
import type { MergeModule } from './recordMerge.modules.js';
import {
    emailRepointSql,
    LEAD_ACTIVITY_ORGANIZATION_LABEL,
    LEAD_ORGANIZATION_NAME_LINK,
    MOVE_CHUNK,
    moreDefiniteResponse,
    PARTNER_NAME_LINKS,
    patchSeriesTemplate,
    RELATIONS,
    repointSql,
    seriesCandidatesSql,
    seriesWriteSql,
    textLinkSql,
    type RepointValues,
} from './recordMerge.relations.js';
import { mergeStore, type MoveRow, type RecordMergeRow } from './recordMerge.store.js';

/**
 * The record merge itself (admin plan DAT-02, system-design §3.12, build spec §4.6 / §4.9): one transaction for a merge
 * up to `MERGE_INLINE_LIMIT` related rows; above it, phase A (the records) in the request and phases B (the related
 * rows, in chunks) and C (labels, follow-ups, audit) in a background job. Straggler sweeps re-run the moves after commit
 * and 20 s later. Every move is logged in RecordMergeMove so the merge can be undone (recordMerge.undo.ts).
 */

/** Above this many related rows a merge moves them in a background job (owner decision D10). */
export const MERGE_INLINE_LIMIT = 1500;
/** The second straggler sweep runs this long after a merge finished (transactions time out at 15 s). */
export const SWEEP_DELAY_MS = 20_000;
/** A job run whose heartbeat is older than this is taken over by the resume ticker. */
export const STALE_AFTER_MS = 2 * 60_000;
/** How often the resume ticker runs (stale jobs, second sweeps). */
export const RESUME_TICK_MS = 30_000;
/** Heartbeat interval of a job run. */
const HEARTBEAT_MS = 15_000;

export interface MergeRequestInput {
    module: MergeModule;
    survivorId: string;
    loserId: string;
    picks: Record<string, MergeSide>;
    phones?: Partial<Record<string, string | null>>;
    emails?: { leaveOnLoser?: string[]; primaryId?: string };
    renameNameLinks?: boolean;
    versions: { survivor: string; loser: string };
}

/** What became of the loser's open follow-up activity (spec §4.6 step 5). */
export type FollowUpAction = 'none' | 'cancel' | 'keep' | 'relink' | 'copy';

/** The merge as stored in `picksJson`: the request plus what the later phases and the undo need. */
export interface MergePlan {
    picks: Record<string, MergeSide>;
    phones: Record<string, string | null>;
    emails: { leaveOnLoser: string[]; primaryId: string | null };
    renameNameLinks: boolean;
    survivorLabel: string;
    survivorCode: string;
    survivorLabelBefore: string;
    loserLabel: string;
    loserCode: string;
    followUp: { action: FollowUpAction; activityId: string | null };
    /** The poly repoint leaves the loser's open follow-up where it is (follow-up activities off, both have one). */
    keepOpenFollowUp: boolean;
    /** Organizations: Partner Company name links are renamed. */
    partnerRename: boolean;
    /** Leads: moved activities' organization label, from → to (owner decision Q-lead-activity-labels). */
    leadOrganization: { from: string; to: string } | null;
    /** Field labels of the compare table, for the merge details. */
    labels: Record<string, string>;
    acknowledged: unknown[];
    warnings: MergeIssue[];
}

// ── Values in the manifest ───────────────────────────────────────────────────

/** A column value as a manifest `field` row stores it (JSON; dates tagged). */
export function encodeValue(value: unknown): string {
    if (value instanceof Date) return JSON.stringify({ $date: value.toISOString() });
    return JSON.stringify(value === undefined ? null : value);
}

/** The column value of an `encodeValue` string. */
export function decodeValue(text: string | null | undefined): unknown {
    if (text === null || text === undefined) return null;
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { $date?: unknown }).$date === 'string') return new Date((value as { $date: string }).$date);
    return value;
}

const norm = (value: unknown): unknown => (value instanceof Date ? value.toISOString() : value === undefined ? null : value);

/** Whether two column values are the same (dates by instant, undefined as null). */
export const columnEqual = (a: unknown, b: unknown): boolean => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

/** The columns of `data` whose value differs from the row's. */
export function changedColumns(row: Record<string, unknown>, data: Record<string, unknown>): string[] {
    return Object.keys(data).filter((key) => !columnEqual(row[key], data[key]));
}

/** A `field` manifest row; `oldName` carries context the undo checks (a demoted primary contact: its organization). */
export const fieldMove = (tableName: string, rowId: string, columnName: string, oldValue: unknown, newValue: unknown, oldName?: string | null): MoveRow => ({
    kind: 'field',
    tableName,
    rowId,
    columnName,
    oldValue: encodeValue(oldValue),
    newValue: encodeValue(newValue),
    ...(oldName ? { oldName } : {}),
});

/**
 * Step 5's table: what happens to the loser's open follow-up activity. Cancelled when the survivor has its own or is
 * closed (a closed or converted lead never takes a planned follow-up); otherwise the survivor takes it (relinked, or with
 * the switch off copied with the block and moved by the plain repoint). With the switch off nothing is cancelled: it
 * stays on the loser (owner decision Q-switch-off).
 */
export function followUpAction(state: { switchOn: boolean; survivorOpen: boolean; loserOpen: boolean; survivorClosed: boolean }): FollowUpAction {
    if (!state.loserOpen) return 'none';
    if (state.survivorOpen || state.survivorClosed) return state.switchOn ? 'cancel' : 'keep';
    return state.switchOn ? 'relink' : 'copy';
}

/** The caches a merge touches: the module's own and each child module that had rows moved. */
const TABLE_CACHE: Record<string, CachedEntity | undefined> = {
    Contact: 'contacts',
    Organization: 'organizations',
    Opportunity: 'opportunities',
    Quotation: 'quotations',
    Ticket: 'tickets',
    Contract: 'contracts',
    Activity: 'activities',
    ActivityAttendee: 'activities',
    ActivitySeries: 'activities',
    BookingLink: 'activities',
    BookingLinkBooking: 'activities',
    Lead: 'leads',
};

export function cachesFor(module: MergeModule, counts: Record<string, number>): CachedEntity[] {
    const out = new Set<CachedEntity>([module]);
    for (const [key, n] of Object.entries(counts)) {
        const cache = TABLE_CACHE[key.split('.')[0]];
        if (cache && n > 0) out.add(cache);
    }
    return [...out];
}

// ── Checks ───────────────────────────────────────────────────────────────────

const notAllowed = (issues: MergeIssue[]) =>
    new HttpError(issues[0]?.message ?? 'These records can’t be merged.', 400, {
        code: 'MERGE_NOT_ALLOWED',
        errors: issues.map((issue) => ({ message: issue.message, path: [issue.field ?? issue.code] })),
    });

export const staleError = () => new HttpError('One of the records changed since the preview. Review the merge again.', 409, { code: 'MERGE_STALE' });

/** A record about to be merged: live, not merged, as previewed. */
export function assertMergeable(row: MergeRow | null, what: string, version?: string): MergeRow {
    if (!row || (row.isDeleted && !row.mergedIntoId)) throw HttpError.notFound(`${what} not found`);
    if (row.mergedIntoId) throw new HttpError(`${what} was already merged into another record.`, 409, { code: 'RECORD_MERGED' });
    if (version !== undefined && row.updatedAt.toISOString() !== new Date(version).toISOString()) throw staleError();
    return row;
}

/** Module Edit and edit access to both records (owner decision D4; no admin bypass of row access). */
export function assertMergeAccess(user: AuthUser, adapter: MergeAdapter, survivor: MergeRow, loser: MergeRow): void {
    if (!canDo(user, adapter.module, 'edit')) throw HttpError.forbidden('Your role can’t edit these records, so it can’t merge them.');
    for (const row of [survivor, loser]) {
        assertRecordAccess(user, row, adapter.module, 'edit');
        adapter.assertEditable?.(user, row);
    }
}

/** 409: a job phase or a retry found the pair changed since the merge started. */
export const mergeRetryStaleError = (message: string) => new HttpError(message, 409, { code: 'MERGE_RETRY_STALE' });

/**
 * Why a half-done merge can't carry on (pure), or null: it needs the survivor live and unmerged, and the loser still
 * hidden and merged into it. Otherwise phase B would move rows onto a hidden record, and phase C would write its MERGE
 * entry and follow-ups there.
 */
export function pairChange(survivor: Pick<MergeRow, 'isDeleted' | 'mergedIntoId'> | null, loser: Pick<MergeRow, 'isDeleted' | 'mergedIntoId'> | null, survivorId: string): string | null {
    if (!survivor || survivor.isDeleted || survivor.mergedIntoId) return 'The record to keep was deleted or merged into another record while this merge was unfinished. Undo this merge instead.';
    if (!loser || !loser.isDeleted || loser.mergedIntoId !== survivorId) return 'The merged record changed while this merge was unfinished. Undo this merge instead.';
    return null;
}

/** Throws `MERGE_RETRY_STALE` unless the pair is as the merge left it (see `pairChange`). */
export async function assertPairIntact(db: Db, adapter: Pick<MergeAdapter, 'model'>, run: Pick<RecordMergeRow, 'survivorId' | 'loserId'>): Promise<void> {
    const delegate = delegateOf(db, adapter.model);
    const select = { isDeleted: true, mergedIntoId: true };
    const [survivor, loser] = (await Promise.all([delegate.findUnique({ where: { id: run.survivorId }, select }), delegate.findUnique({ where: { id: run.loserId }, select })])) as (Pick<MergeRow, 'isDeleted' | 'mergedIntoId'> | null)[];
    const reason = pairChange(survivor, loser, run.survivorId);
    if (reason) throw mergeRetryStaleError(reason);
}

/** The organization on the survivor's parent chain whose parent is the loser (the survivor itself, possibly), or null. */
export async function parentCycleNode(db: TransactionClient | typeof prisma, survivorId: string, loserId: string): Promise<string | null> {
    let child = survivorId;
    let cursor: string | null = (await db.organization.findUnique({ where: { id: survivorId }, select: { parentOrganizationId: true } }))?.parentOrganizationId ?? null;
    const seen = new Set([survivorId]);
    for (let depth = 0; cursor && depth < MAX_HIERARCHY_DEPTH; depth++) {
        if (cursor === loserId) return child;
        if (seen.has(cursor)) return null;
        seen.add(cursor);
        child = cursor;
        cursor = (await db.organization.findUnique({ where: { id: cursor }, select: { parentOrganizationId: true } }))?.parentOrganizationId ?? null;
    }
    return null;
}

// ── Phase A: the records ─────────────────────────────────────────────────────

interface PhaseAArgs {
    req: MergeRequestInput;
    user: AuthUser;
    fieldConfig: ModuleFieldConfig;
    context: FollowUpContext;
    mode: 'inline' | 'job';
    estimatedRows: number;
    origin: AuditOrigin | undefined;
}

interface MergeOutcome {
    run: RecordMergeRow;
    rows: ActivityCommitRow[];
    synced?: NameSyncCounts;
    survivor?: Dto;
    counts?: Record<string, number>;
}

const exec = (db: TransactionClient | typeof prisma, stmt: { sql: string; params: unknown[] }) => db.$executeRawUnsafe(stmt.sql, ...stmt.params);

async function auditIdOf(tx: TransactionClient, entityType: string, entityId: string, action: string): Promise<bigint | null> {
    const row = await tx.auditLog.findFirst({ where: { entityType, entityId, action }, orderBy: { id: 'desc' }, select: { id: true } });
    return row?.id ?? null;
}

/** Step 4: the loser's attendances and logged-email links that collide with the survivor's are deleted (full row kept). */
async function dedupeRows(tx: TransactionClient, module: MergeModule, mergeId: string, survivorId: string, loserId: string): Promise<MoveRow[]> {
    const moves: MoveRow[] = [];
    if (module === 'contacts') {
        const losers = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
            'SELECT l.* FROM [dbo].[ActivityAttendee] l WHERE l.[contactId] = @P1 AND EXISTS (SELECT 1 FROM [dbo].[ActivityAttendee] s WHERE s.[activityId] = l.[activityId] AND s.[contactId] = @P2)',
            loserId,
            survivorId,
        );
        if (losers.length > 0) {
            const survivors = await tx.$queryRawUnsafe<{ id: string; activityId: string; responseStatus: string; respondedAt: Date | null }[]>(
                'SELECT s.[id], s.[activityId], s.[responseStatus], s.[respondedAt] FROM [dbo].[ActivityAttendee] s WHERE s.[contactId] = @P2 AND EXISTS (SELECT 1 FROM [dbo].[ActivityAttendee] l WHERE l.[activityId] = s.[activityId] AND l.[contactId] = @P1)',
                loserId,
                survivorId,
            );
            const byActivity = new Map(survivors.map((row) => [row.activityId, row]));
            for (const row of losers) {
                const keep = byActivity.get(String(row.activityId));
                if (keep && moreDefiniteResponse(String(row.responseStatus), keep.responseStatus)) {
                    await tx.activityAttendee.update({ where: { id: keep.id }, data: { responseStatus: String(row.responseStatus), respondedAt: (row.respondedAt as Date | null) ?? keep.respondedAt } });
                    moves.push(fieldMove('ActivityAttendee', keep.id, 'responseStatus', keep.responseStatus, row.responseStatus));
                    moves.push(fieldMove('ActivityAttendee', keep.id, 'respondedAt', keep.respondedAt, (row.respondedAt as Date | null) ?? keep.respondedAt));
                }
                moves.push({ kind: 'deleted', tableName: 'ActivityAttendee', rowId: String(row.id), columnName: 'contactId', oldValue: loserId, rowJson: JSON.stringify(row) });
            }
            await deleteByIds(tx, 'activityAttendee', losers.map((row) => String(row.id)));
        }
    }
    if (module === 'contacts' || module === 'leads') {
        const links = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
            'SELECT l.* FROM [dbo].[LoggedEmailLink] l WHERE l.[module] = @P3 AND l.[recordId] = @P1 AND EXISTS (SELECT 1 FROM [dbo].[LoggedEmailLink] s WHERE s.[emailId] = l.[emailId] AND s.[module] = l.[module] AND s.[recordId] = @P2)',
            loserId,
            survivorId,
            module,
        );
        for (const row of links) moves.push({ kind: 'deleted', tableName: 'LoggedEmailLink', rowId: String(row.id), columnName: 'recordId', oldValue: loserId, rowJson: JSON.stringify(row) });
        await deleteByIds(tx, 'loggedEmailLink', links.map((row) => String(row.id)));
    }
    void mergeId;
    return moves;
}

async function deleteByIds(tx: TransactionClient, model: 'activityAttendee' | 'loggedEmailLink' | 'entityEmail', ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 1000) {
        const chunk = ids.slice(i, i + 1000);
        if (model === 'activityAttendee') await tx.activityAttendee.deleteMany({ where: { id: { in: chunk } } });
        else if (model === 'loggedEmailLink') await tx.loggedEmailLink.deleteMany({ where: { id: { in: chunk } } });
        else await tx.entityEmail.deleteMany({ where: { id: { in: chunk } } });
    }
}

/**
 * Steps 1 to 7 (and, inline, 8 to 10) inside the caller's transaction: locks, checks, the RecordMerge row, the loser
 * hidden and marked, colliding rows, the lead follow-up, the survivor's update and the emails. The MERGED_INTO entry
 * is written here in both modes.
 */
async function phaseA(tx: TransactionClient, args: PhaseAArgs): Promise<MergeOutcome> {
    const { req, user, fieldConfig, context, mode } = args;
    const adapter = MERGE_ADAPTERS[req.module];
    const module = req.module;
    const delegate = delegateOf(tx, adapter.model);
    const now = new Date();
    const { survivorId, loserId } = req;

    // 1. Locks: both records (sorted), then the primary-contact keys.
    const pre = await Promise.all([adapter.load(tx, survivorId), adapter.load(tx, loserId)]);
    await lockRecords(tx, adapter.entity, [survivorId, loserId]);
    if (pre[0] && pre[1]) await acquireLocks(tx, adapter.extraLocks(pre[0], pre[1]));

    // 2. Reload and check.
    const survivor = assertMergeable(await adapter.load(tx, survivorId), 'The record to keep', req.versions.survivor);
    const loser = assertMergeable(await adapter.load(tx, loserId), 'The record to merge', req.versions.loser);
    assertMergeAccess(user, adapter, survivor, loser);
    const { blockers } = adapter.checks(survivor, loser);
    if (blockers.length > 0) throw notAllowed(blockers);
    await mergeStore.assertNoneActive(tx, [survivorId, loserId]);

    const sDto = adapter.toDto(survivor);
    const lDto = adapter.toDto(loser);
    const fields = mergeableFields(module, fieldConfig, sDto, lDto);
    assertPicks(module, req.picks, fields);
    const phones = resolvePhones(module, sDto, lDto, req.phones);
    const built = buildMergedInput(module, sDto, lDto, req.picks, phones.slots);
    // The survivor's parent was the loser: it moves up to the loser's parent (spec §4.4).
    if (module === 'organizations' && built.warnings.some((w) => w.code === 'PARENT_WAS_LOSER') && loser.parentOrganizationId !== survivorId) {
        built.merged.memberOf = lDto.memberOf ?? '';
    }
    const emailPlan = planEmailMerge(adapter.emails(survivor), adapter.emails(loser), { leaveOnLoser: req.emails?.leaveOnLoser, primaryId: req.emails?.primaryId });

    // 5 (read part). The open follow-ups, read directly (the helpers return early with the switch off).
    let action: FollowUpAction = 'none';
    let loserOpenId: string | null = null;
    let closingStatuses: ReadonlySet<string> = new Set();
    if (module === 'leads') {
        closingStatuses = (await loadRatingConfig(tx)).closingStatuses;
        const [sOpen, lOpen] = await Promise.all([
            tx.activity.findFirst({ where: openFollowUpWhere('leads', survivorId), select: { id: true } }),
            tx.activity.findFirst({ where: openFollowUpWhere('leads', loserId), select: { id: true } }),
        ]);
        await lockRecords(tx, 'activity', [sOpen?.id, lOpen?.id].filter((id): id is string => Boolean(id)));
        loserOpenId = lOpen?.id ?? null;
        action = followUpAction({ switchOn: followUpActivitiesOn(context), survivorOpen: Boolean(sOpen), loserOpen: Boolean(lOpen), survivorClosed: closingStatuses.has(String(survivor.status)) });
        if (action === 'relink' || action === 'copy') {
            for (const key of ['followupType', 'nextFollowupDate', 'nextFollowupTime']) built.merged[key] = lDto[key];
        }
    }

    const labels: Record<string, string> = Object.fromEntries(fields.map((f) => [f.key, f.label]));
    const plan: MergePlan = {
        picks: req.picks,
        phones: phones.slots,
        emails: { leaveOnLoser: emailPlan.leave, primaryId: req.emails?.primaryId ?? null },
        renameNameLinks: req.renameNameLinks !== false,
        survivorLabel: adapter.label(survivor),
        survivorCode: adapter.code(survivor),
        survivorLabelBefore: adapter.label(survivor),
        loserLabel: adapter.label(loser),
        loserCode: adapter.code(loser),
        followUp: { action, activityId: loserOpenId },
        keepOpenFollowUp: action === 'keep',
        partnerRename: false,
        leadOrganization: null,
        labels,
        acknowledged: [],
        warnings: [...built.warnings, ...phones.warnings],
    };
    const origin = args.origin;
    const run = await mergeStore.create(tx, {
        requestId: origin?.requestId ?? randomUUID(),
        originJson: origin ? JSON.stringify(origin) : null,
        module,
        survivorId,
        loserId,
        status: 'running',
        mode,
        phase: mode === 'job' ? 'move' : null,
        picksJson: JSON.stringify(plan),
        fieldsJson: '[]',
        survivorBeforeJson: JSON.stringify(sDto),
        loserSnapshotJson: JSON.stringify(lDto),
        estimatedRows: args.estimatedRows,
        requestedBy: user.username,
    });
    const moves: MoveRow[] = [];

    // 3. The loser is hidden and marked first, so the survivor may take its name (filtered unique name index).
    await delegate.update({ where: { id: loserId }, data: { ...softDeleteData(user), mergedIntoId: survivorId, mergedAt: now, mergedBy: user.username } });

    // 4. Colliding attendances and logged-email links.
    moves.push(...(await dedupeRows(tx, module, run.id, survivorId, loserId)));

    // 5. The loser's follow-up, when the survivor can't take it.
    const rows: ActivityCommitRow[] = [];
    if (action === 'cancel' && loserOpenId) {
        const cancelled = await cancelRecordFollowUps(tx, 'leads', [loserId], user.username, now, { context, notify: false });
        rows.push(...cancelled.rows);
        moves.push(fieldMove('Activity', loserOpenId, 'status', 'Planned', 'Cancelled'));
    }

    // 6. The survivor.
    const submitted = new Set<string>();
    for (const [key, side] of Object.entries(req.picks)) {
        if (side !== 'loser') continue;
        const group = groupsOf(module).find((g) => g.key === key);
        for (const k of group ? group.keys : [key]) submitted.add(k);
    }
    const write = await adapter.survivorData(tx, { merged: built.merged, groupSides: built.groupSides, survivor, loser, user, fieldConfig, submitted });
    const finalEmails = emailPlan.final.map((e) => ({ email: e.email, isPrimary: e.isPrimary, isOptedOut: e.isOptedOut, isInvalidBounce: e.isInvalidBounce }));
    const { acknowledged } = await enforceDuplicateRules(
        tx,
        { module, trigger: 'update', recordId: survivorId, values: { ...write.ruleValues, [EMAIL_KEY[module]]: finalEmails }, previous: { ...sDto } },
        user,
    );
    plan.acknowledged = acknowledged;
    const changed = changedColumns(survivor, write.data);
    if (changed.length > 0) {
        await delegate.update({ where: { id: survivorId }, data: { ...Object.fromEntries(changed.map((key) => [key, write.data[key]])), updatedBy: user.username } });
        for (const key of changed) moves.push(fieldMove(adapter.auditEntity, survivorId, key, survivor[key], write.data[key]));
    }
    const saved = (await adapter.load(tx, survivorId))!;

    // A contact that is now its organization's primary: other live primaries of it are demoted.
    if (module === 'contacts' && saved.isPrimaryContact === true && saved.organizationId) {
        const others = await tx.contact.findMany({ where: { organizationId: String(saved.organizationId), isPrimaryContact: true, isDeleted: false, NOT: { id: survivorId } }, select: { id: true } });
        if (others.length > 0) {
            await tx.contact.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { isPrimaryContact: false } });
            for (const o of others) moves.push(fieldMove('Contact', o.id, 'isPrimaryContact', true, false, String(saved.organizationId)));
        }
    }

    // The survivor takes the loser's open follow-up (lead conversion's precedent: no calendar churn).
    if (action === 'relink' && loserOpenId) {
        const target = leadFollowUpTarget(saved as unknown as LeadFollowUpRow, closingStatuses);
        const relinked = await relinkFollowUpActivity(tx, { module: 'leads', id: loserId }, target, user.username, now, { context, notify: false });
        rows.push(...relinked.rows);
        moves.push(fieldMove('Activity', loserOpenId, 'relatedId', loserId, survivorId));
    }

    // 7. Emails: collisions deleted (flags OR'd onto the survivor's row), the rest moved by id, then flags and order.
    if (emailPlan.remove.length > 0) {
        const full = await tx.entityEmail.findMany({ where: { id: { in: emailPlan.remove.map((r) => r.row.id) } } });
        for (const row of full) moves.push({ kind: 'deleted', tableName: 'EntityEmail', rowId: row.id, columnName: 'email', oldValue: loserId, oldName: row.email, rowJson: JSON.stringify(row) });
        await deleteByIds(tx, 'entityEmail', full.map((row) => row.id));
    }
    if (emailPlan.move.length > 0) await exec(tx, emailRepointSql(module, emailPlan.move, { mergeId: run.id, survivorId, loserId }));
    for (const change of emailPlan.changes) {
        await tx.entityEmail.update({ where: { id: change.id }, data: { [change.column]: change.newValue } });
        moves.push(fieldMove('EntityEmail', change.id, change.column, change.oldValue, change.newValue));
    }

    // The parent-cycle fix (§4.4), before the loser's children move: an organization under the survivor whose parent
    // was the loser moves up to the loser's parent (the survivor itself took it through its own `memberOf`).
    if (module === 'organizations') {
        const node = await parentCycleNode(tx, survivorId, loserId);
        if (node && node !== survivorId) {
            const before = await tx.organization.findUnique({ where: { id: node }, select: { parentOrganizationId: true, memberOf: true } });
            const parentId = (loser.parentOrganizationId as string | null) ?? null;
            const parentName = parentId ? ((await tx.organization.findUnique({ where: { id: parentId }, select: { organizationName: true } }))?.organizationName ?? null) : null;
            await tx.organization.update({ where: { id: node }, data: { parentOrganizationId: parentId, memberOf: parentName } });
            moves.push(fieldMove('Organization', node, 'parentOrganizationId', before?.parentOrganizationId ?? null, parentId));
            moves.push(fieldMove('Organization', node, 'memberOf', before?.memberOf ?? null, parentName));
            plan.warnings.push({ code: 'PARENT_CYCLE_FIXED', message: `An organization under ${plan.survivorLabel} was under ${plan.loserLabel}; it now sits under ${parentName ?? 'no parent'}.` });
        }
    }
    await mergeStore.addMoves(tx, run.id, moves);

    plan.survivorLabel = adapter.label(saved);
    plan.survivorCode = adapter.code(saved);
    if (module === 'organizations') {
        plan.partnerRename =
            plan.renameNameLinks &&
            isPartnerCustomerType(loser.customerType as string | null) &&
            isPartnerCustomerType(saved.customerType as string | null) &&
            plan.loserLabel.trim().toLowerCase() !== plan.survivorLabel.trim().toLowerCase();
    }
    if (module === 'leads') {
        const from = String(loser.organizationName ?? '').trim();
        const to = String(saved.organizationName ?? '').trim();
        plan.leadOrganization = from && to && from.toLowerCase() !== to.toLowerCase() ? { from: String(loser.organizationName), to: String(saved.organizationName) } : null;
    }

    // The loser's entry: it never gets a DELETE (so it never emits `deleted`).
    await auditService.record(tx, {
        entityType: adapter.auditEntity,
        entityId: loserId,
        action: 'MERGED_INTO',
        changedBy: user.username,
        changes: { _merge: { mergeId: run.id, role: 'loser', label: plan.loserLabel, code: plan.loserCode, survivor: { id: survivorId, code: plan.survivorCode, label: plan.survivorLabel } } },
    });
    const loserAuditId = await auditIdOf(tx, adapter.auditEntity, loserId, 'MERGED_INTO');
    const updated = await mergeStore.update(tx, run.id, {
        picksJson: JSON.stringify(plan),
        loserAuditId,
        ...(mode === 'job' ? { phase: 'move', heartbeatAt: null, claimToken: null } : {}),
    });
    return { run: updated, rows };
}

// ── Phase B: the related rows ────────────────────────────────────────────────

const planOf = (run: RecordMergeRow): MergePlan => JSON.parse(run.picksJson) as MergePlan;

const repointValues = (run: RecordMergeRow, plan: MergePlan, now: Date): RepointValues => ({
    mergeId: run.id,
    survivorId: run.survivorId,
    loserId: run.loserId,
    label: plan.survivorLabel,
    code: plan.survivorCode,
    now,
});

/** Every `fk` / `poly` move of the merge, whole (inline, and the sweeps). Returns the rows moved. */
async function moveAll(db: TransactionClient, run: RecordMergeRow, now: Date): Promise<number> {
    const plan = planOf(run);
    let moved = 0;
    for (const spec of RELATIONS[run.module as MergeModule]) moved += await exec(db, repointSql(spec, repointValues(run, plan, now), { keepOpenFollowUp: plan.keepOpenFollowUp }));
    return moved;
}

/** Phase B: each relation in chunks of `MOVE_CHUNK`, one transaction per chunk, until none is left. Idempotent. */
async function moveInChunks(run: RecordMergeRow, token: string): Promise<void> {
    // A resumed or retried run doesn't repoint rows onto a survivor deleted or merged in the meantime.
    await assertPairIntact(prisma, MERGE_ADAPTERS[run.module as MergeModule], run);
    const plan = planOf(run);
    let lastBeat = Date.now();
    let moved = run.movedRows;
    for (const spec of RELATIONS[run.module as MergeModule]) {
        for (;;) {
            const n = await runInTransaction((tx) => exec(tx, repointSql(spec, repointValues(run, plan, new Date()), { top: MOVE_CHUNK, keepOpenFollowUp: plan.keepOpenFollowUp })));
            moved += n;
            if (Date.now() - lastBeat >= HEARTBEAT_MS || n === 0) {
                if (!(await mergeStore.beat(run.id, token, { movedRows: moved }))) throw new Error('The merge run was taken over by another runner.');
                lastBeat = Date.now();
            }
            if (n < MOVE_CHUNK) break;
        }
    }
    await mergeStore.beat(run.id, token, { phase: 'finish' });
}

// ── Phase C: labels, follow-ups, audit ───────────────────────────────────────

async function finishMerge(tx: TransactionClient, run: RecordMergeRow, user: AuthUser, context: FollowUpContext): Promise<MergeOutcome> {
    const module = run.module as MergeModule;
    const adapter = MERGE_ADAPTERS[module];
    const plan = planOf(run);
    const now = new Date();
    const { survivorId, loserId } = run;
    await lockRecords(tx, adapter.entity, [survivorId, loserId]);
    if (module === 'organizations') await acquireLocks(tx, adapter.extraLocks({ id: survivorId } as MergeRow, { id: loserId } as MergeRow));
    // A job run (or a retry) finishes only on the pair as phase A left it: no MERGE entry or follow-ups on a hidden survivor.
    await assertPairIntact(tx, adapter, run);
    const moves: MoveRow[] = [];

    // Moved primary contacts: the survivor's own live primary stays; otherwise the first moved one does.
    if (module === 'organizations') {
        const moved = await tx.$queryRawUnsafe<{ id: string }[]>(
            "SELECT c.[id] FROM [dbo].[Contact] c WHERE c.[organizationId] = @P1 AND c.[isPrimaryContact] = 1 AND c.[isDeleted] = 0 AND c.[id] IN (SELECT m.[rowId] FROM [dbo].[RecordMergeMove] m WHERE m.[mergeId] = @P2 AND m.[tableName] = N'Contact' AND m.[columnName] = N'organizationId') ORDER BY c.[createdAt]",
            survivorId,
            run.id,
        );
        if (moved.length > 0) {
            const movedIds = new Set(moved.map((m) => m.id));
            const own = await tx.contact.count({ where: { organizationId: survivorId, isPrimaryContact: true, isDeleted: false, id: { notIn: [...movedIds] } } });
            const demote = own > 0 ? moved : moved.slice(1);
            if (demote.length > 0) {
                await tx.contact.updateMany({ where: { id: { in: demote.map((d) => d.id) } }, data: { isPrimaryContact: false } });
                // They were primaries of the loser, and go back to it on undo (`oldName`: the organization the flag belongs to).
                for (const d of demote) moves.push(fieldMove('Contact', d.id, 'isPrimaryContact', true, false, loserId));
            }
        }
    }

    // Series templates (`json`): occurrences keep being created from them.
    const series = await tx.$queryRawUnsafe<{ id: string; templateJson: string }[]>(seriesCandidatesSql(loserId).sql, ...seriesCandidatesSql(loserId).params);
    for (const row of series) {
        const after = patchSeriesTemplate(row.templateJson, { module, loserId, survivorId, label: plan.survivorLabel });
        if (after) await exec(tx, seriesWriteSql({ mergeId: run.id, id: row.id, before: row.templateJson, after, now }));
    }

    // Name-only links (`text`).
    if (module === 'organizations' && plan.partnerRename) {
        for (const spec of PARTNER_NAME_LINKS) await exec(tx, textLinkSql(spec, { mergeId: run.id, survivorId, from: plan.loserLabel, to: plan.survivorLabel, now }));
    }
    if (module === 'organizations' && plan.renameNameLinks && plan.loserLabel.trim().toLowerCase() !== plan.survivorLabel.trim().toLowerCase()) {
        await exec(tx, textLinkSql(LEAD_ORGANIZATION_NAME_LINK, { mergeId: run.id, survivorId, from: plan.loserLabel, to: plan.survivorLabel, now }));
    }
    if (module === 'leads' && plan.leadOrganization) {
        await exec(tx, textLinkSql(LEAD_ACTIVITY_ORGANIZATION_LABEL, { mergeId: run.id, survivorId, from: plan.leadOrganization.from, to: plan.leadOrganization.to, now }));
    }
    await mergeStore.addMoves(tx, run.id, moves);

    // 9. Labels of the survivor's own rows when its name changed, and the related label / code everywhere.
    let synced: NameSyncCounts | undefined;
    const renamed = plan.survivorLabelBefore !== plan.survivorLabel;
    if (renamed && module === 'organizations') synced = await propagateOrganizationName(tx, survivorId, plan.survivorLabel, user);
    if (renamed && module === 'contacts') synced = await propagateContactName(tx, survivorId, plan.survivorLabel, user);
    await syncRelatedLabel(tx, module, survivorId, plan.survivorLabel, plan.survivorCode);

    const rows: ActivityCommitRow[] = [];
    const opts = { context, notify: false };
    if (module === 'organizations') {
        rows.push(...(await renameOrganizationFollowUps(tx, survivorId, plan.loserLabel, user.username, now, opts)).rows);
        if (renamed) rows.push(...(await renameOrganizationFollowUps(tx, survivorId, plan.survivorLabelBefore, user.username, now, opts)).rows);
    }
    if (module === 'leads') {
        const { closingStatuses } = await loadRatingConfig(tx);
        const lead = await tx.lead.findUniqueOrThrow({ where: { id: survivorId }, select: LEAD_FOLLOW_UP_SELECT });
        rows.push(...(await reconcileRecordFollowUp(tx, leadFollowUpTarget(lead, closingStatuses), NO_OUTCOME, user.username, now, opts)).rows);
    }

    // 10. MERGE on the survivor, with the counts; the run is done.
    const survivorDto = adapter.toDto((await adapter.load(tx, survivorId))!);
    const before = JSON.parse(run.survivorBeforeJson) as Dto;
    const diff = diffRecords(before, survivorDto);
    const { counts, total } = await mergeStore.counts(tx, run.id);
    await auditService.record(tx, {
        entityType: adapter.auditEntity,
        entityId: survivorId,
        action: 'MERGE',
        changedBy: user.username,
        changes: {
            ...diff,
            _merge: { mergeId: run.id, role: 'survivor', label: plan.survivorLabel, code: plan.survivorCode, loser: { id: loserId, code: plan.loserCode, label: plan.loserLabel }, counts, mode: run.mode },
            ...ackChanges(plan.acknowledged),
        },
    });
    const fieldsJson = Object.entries(diff).map(([key, change]) => ({ key, label: plan.labels[key] ?? groupOfKey(module, key)?.label ?? key, before: change.from, after: change.to }));
    const done = await mergeStore.update(tx, run.id, {
        status: 'done',
        phase: null,
        countsJson: JSON.stringify(counts),
        movedRows: total,
        mergeAuditId: await auditIdOf(tx, adapter.auditEntity, survivorId, 'MERGE'),
        fieldsJson: JSON.stringify(fieldsJson),
        finishedAt: new Date(),
        claimToken: null,
        error: null,
    });
    return { run: done, rows, synced, survivor: survivorDto, counts };
}

/** After commit: caches, the follow-up writes' notifications, the actor's recent views. */
async function afterCommit(outcome: MergeOutcome, user: AuthUser): Promise<void> {
    const module = outcome.run.module as MergeModule;
    const counts = outcome.counts ?? (JSON.parse(outcome.run.countsJson ?? '{}') as Record<string, number>);
    await Promise.allSettled([...cachesFor(module, counts).map((entity) => cacheService.invalidateEntityCaches(entity)), invalidateSyncedCaches(outcome.synced)]);
    await afterFollowUpCommit(outcome.rows, user);
    if (module === 'organizations') await recentViewsService.forget('organizations', user.id, [outcome.run.loserId]).catch(() => undefined);
}

// ── Straggler sweeps ─────────────────────────────────────────────────────────

/**
 * One sweep inside its transaction. It takes the two record locks an undo takes, then re-reads the run and the loser
 * under them: a sweep that waited behind an undo sees `undoing` / `undone` (or the loser back) and moves nothing, so it
 * can never carry the restored loser's rows back to the survivor. Returns the rows moved and the run as re-read.
 */
export async function sweepInTx(tx: TransactionClient, head: RecordMergeRow): Promise<{ n: number; run: RecordMergeRow }> {
    const adapter = MERGE_ADAPTERS[head.module as MergeModule];
    await lockRecords(tx, adapter.entity, [head.survivorId, head.loserId]);
    const run = await mergeStore.get(head.id, tx);
    if (!run || run.status !== 'done') return { n: 0, run: run ?? head };
    const loser = (await delegateOf(tx, adapter.model).findUnique({ where: { id: run.loserId }, select: { isDeleted: true, mergedIntoId: true } })) as Pick<MergeRow, 'isDeleted' | 'mergedIntoId'> | null;
    if (!loser || !loser.isDeleted || loser.mergedIntoId !== run.survivorId) return { n: 0, run };
    const n = await moveAll(tx, run, new Date());
    if (n > 0) {
        const { counts, total } = await mergeStore.counts(tx, run.id);
        // Only while still `done` (the locks already ensure it; a 0 here rolls the sweep back).
        const updated = await tx.recordMerge.updateMany({ where: { id: run.id, status: 'done' }, data: { movedRows: total, countsJson: JSON.stringify(counts) } });
        if (updated.count !== 1) throw new Error('The merge changed during its straggler sweep.');
        return { n, run: { ...run, movedRows: total, countsJson: JSON.stringify(counts) } };
    }
    return { n, run };
}

/**
 * Re-runs every move of a finished merge for rows linked to the loser since (a writer that read the loser before the
 * merge and committed after it). Logged to the same merge; `movedRows` and the counts follow.
 */
export async function sweepMerge(mergeId: string, which: 1 | 2): Promise<number> {
    const head = await mergeStore.get(mergeId);
    if (!head || head.status !== 'done') return 0;
    const { n: moved, run } = await runInTransaction((tx) => sweepInTx(tx, head));
    logger.info({ mergeId, sweep: which, moved }, 'Record merge straggler sweep');
    if (moved > 0) await Promise.allSettled(cachesFor(run.module as MergeModule, JSON.parse(run.countsJson ?? '{}') as Record<string, number>).map((entity) => cacheService.invalidateEntityCaches(entity)));
    return moved;
}

// ── Entry points ─────────────────────────────────────────────────────────────

/** The wrappers every merge transaction runs in: quiet notifications, the loser excluded from the duplicate rules. */
const wrap = <T>(module: MergeModule, loserId: string, fn: () => Promise<T>): Promise<T> =>
    runWithQuietNotifications(() => runWithDuplicatePolicy({ exclude: [{ module, id: loserId }] }, () => retryOnceOnUniqueViolation(fn)));

/**
 * Runs a merge from the request: inline (one transaction, then sweep 1) or, above the limit, phase A then the job.
 * Runs in the request's own audit store (its session, IP and `X-Duplicate-Ack` tokens).
 */
export async function runMerge(args: Omit<PhaseAArgs, 'origin'>): Promise<{ run: RecordMergeRow; survivor?: Dto }> {
    const origin = currentAuditOrigin();
    const { req, user, context } = args;
    if (args.mode === 'inline') {
        const outcome = await wrap(req.module, req.loserId, () =>
            runInTransaction(async (tx) => {
                const a = await phaseA(tx, { ...args, origin });
                await moveAll(tx, a.run, new Date());
                const c = await finishMerge(tx, a.run, user, context);
                return { ...c, rows: [...a.rows, ...c.rows] };
            }),
        );
        await afterCommit(outcome, user);
        await sweepMerge(outcome.run.id, 1).catch((err: Error) => logger.warn({ err: err.message, mergeId: outcome.run.id }, 'Record merge sweep failed'));
        return { run: outcome.run, survivor: outcome.survivor };
    }
    const a = await wrap(req.module, req.loserId, () => runInTransaction((tx) => phaseA(tx, { ...args, origin })));
    await Promise.allSettled([cacheService.invalidateEntityCaches(req.module)]);
    await afterFollowUpCommit(a.rows, user);
    await dispatchRecordMerge(a.run.id);
    return { run: a.run };
}

/** The user a job phase acts as: the requester, from the stored origin. */
export function actorOf(run: Pick<RecordMergeRow, 'requestedBy' | 'originJson'>, username = run.requestedBy, originJson = run.originJson): AuthUser {
    const origin = (originJson ? JSON.parse(originJson) : {}) as Partial<AuditOrigin>;
    return { id: origin.actorId ?? 0, username, role: origin.actorRole ?? '' };
}

const jobOrigin = (originJson: string | null, requestId: string, route: string) => {
    const origin = (originJson ? JSON.parse(originJson) : {}) as Partial<AuditOrigin>;
    return { ...origin, source: 'JOB' as const, route, requestId };
};

/** Undo phases, registered by recordMerge.undo.ts (it imports this file). */
let undoJob: ((run: RecordMergeRow, token: string) => Promise<void>) | undefined;
export const registerUndoJob = (fn: (run: RecordMergeRow, token: string) => Promise<void>) => {
    undoJob = fn;
};

/**
 * A job run (the worker, the in-process fallback, the resume ticker): claims the run, then carries on from its phase.
 * Phases B and C are idempotent, so a run taken over after a crash simply continues.
 */
export async function runRecordMergeJob(mergeId: string): Promise<void> {
    const run = await mergeStore.get(mergeId);
    if (!run || (run.status !== 'running' && run.status !== 'undoing')) return;
    const token = randomUUID();
    const now = new Date();
    if (!(await mergeStore.claim(mergeId, [run.status as 'running' | 'undoing'], now, new Date(now.getTime() - STALE_AFTER_MS), token))) return;
    const claimed = (await mergeStore.get(mergeId))!;
    if (claimed.status === 'undoing') {
        if (!undoJob) throw new Error('Record merge undo is not registered.');
        return undoJob(claimed, token);
    }
    const user = actorOf(claimed);
    try {
        await runWithAuditOrigin(jobOrigin(claimed.originJson, claimed.requestId, 'job:record-merge'), async () => {
            if (claimed.phase === 'move') await moveInChunks(claimed, token);
            const { loadFollowUpContext } = await import('../activities/activity.system.js');
            const context = await loadFollowUpContext();
            const current = (await mergeStore.get(mergeId))!;
            const outcome = await wrap(claimed.module as MergeModule, claimed.loserId, () =>
                runInTransaction(async (tx) => {
                    const fresh = (await mergeStore.get(mergeId, tx))!;
                    if (fresh.claimToken !== token) throw new Error('The merge run was taken over by another runner.');
                    return finishMerge(tx, current, user, context);
                }),
            );
            await afterCommit(outcome, user);
            await sweepMerge(mergeId, 1);
        });
    } catch (err) {
        logger.error({ err: (err as Error).message, mergeId }, 'Record merge job failed');
        await prisma.recordMerge.updateMany({ where: { id: mergeId, claimToken: token }, data: { status: 'failed', error: String((err as Error).message).slice(0, 1000), claimToken: null } });
    }
}

/** Queues a job run (BullMQ), or runs it in this process without Redis. */
export async function dispatchRecordMerge(mergeId: string, resume = false): Promise<void> {
    const jobId = resume ? `${mergeId}-resume-${Math.floor(Date.now() / STALE_AFTER_MS)}` : `${mergeId}-${Date.now()}`;
    const queued = await tryEnqueue(recordMergeQueue, 'run', { mergeId }, { jobId }).catch(() => null);
    if (!queued) void runRecordMergeJob(mergeId).catch((err: Error) => logger.error({ err: err.message, mergeId }, 'Record merge failed'));
}

/**
 * One tick: stale job runs carry on; finished merges get their second sweep (≥ 20 s after they finished). Each run is
 * handled on its own: a failing sweep is logged and the run still marked swept (sweep 2 is best effort), so one run
 * that always fails can't hold back every merge after it. `sweep` is replaceable for tests.
 */
export async function recordMergeTick(now = new Date(), sweep: (mergeId: string, which: 1 | 2) => Promise<number> = sweepMerge): Promise<void> {
    try {
        for (const run of await mergeStore.findStale(new Date(now.getTime() - STALE_AFTER_MS))) await dispatchRecordMerge(run.id, true);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Record merge resume tick failed');
    }
    let unswept: { id: string }[] = [];
    try {
        unswept = await mergeStore.findUnswept(new Date(now.getTime() - SWEEP_DELAY_MS));
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Record merge sweep lookup failed');
        return;
    }
    for (const run of unswept) {
        try {
            const row = await mergeStore.get(run.id);
            if (!row) continue;
            await runWithAuditOrigin(jobOrigin(row.originJson, row.requestId, 'job:record-merge-sweep'), () => sweep(run.id, 2));
        } catch (err) {
            logger.error({ err: (err as Error).message, mergeId: run.id }, 'Record merge second sweep failed');
        }
        await mergeStore.markSwept(run.id).catch((err: Error) => logger.warn({ err: err.message, mergeId: run.id }, 'Record merge sweep mark failed'));
    }
}

let resumeTimer: NodeJS.Timeout | undefined;

/** In the API and the standalone worker, from start-up (with or without Redis): `recordMergeTick` now and every 30 s. */
export function startRecordMergeResume(): void {
    void recordMergeTick();
    if (resumeTimer) return;
    resumeTimer = setInterval(() => void recordMergeTick(), RESUME_TICK_MS);
    resumeTimer.unref();
}

/** At shutdown, before the workers stop. */
export function stopRecordMergeResume(): void {
    clearInterval(resumeTimer);
    resumeTimer = undefined;
}

export { planOf };
