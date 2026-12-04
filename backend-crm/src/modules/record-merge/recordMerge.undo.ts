import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { currentAuditOrigin, runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import {
    afterFollowUpCommit,
    LEAD_FOLLOW_UP_SELECT,
    leadFollowUpTarget,
    NO_OUTCOME,
    openFollowUpWhere,
    reconcileRecordFollowUp,
    relinkFollowUpActivity,
    renameOrganizationFollowUps,
    retryOnceOnUniqueViolation,
} from '../activities/activity.followUp.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import { loadFollowUpContext, type FollowUpContext } from '../activities/activity.system.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import { assertRecordAccess } from '../shared/accessControl.js';
import { restoreAckChanges } from '../shared/duplicateAudit.js';
import { invalidateSyncedCaches, propagateContactName, propagateOrganizationName, syncRelatedLabel, type NameSyncCounts } from '../shared/nameSync.js';
import { acquireLocks, lockRecords, restoreData, runInTransaction } from '../shared/transactions.js';
import { MERGE_ADAPTERS } from './adapters/index.js';
import { delegateOf, type MergeAdapter, type MergeRow } from './adapters/types.js';
import type { Dto } from './recordMerge.fields.js';
import type { MergeModule } from './recordMerge.modules.js';
import { EMAIL_OWNER_COLUMN, MOVE_CHUNK, moveBackSql, RELATIONS, seriesBackSql, TEXT_LINKS, textBackSql, type Sql } from './recordMerge.relations.js';
import { cachesFor, columnEqual, decodeValue, dispatchRecordMerge, MERGE_INLINE_LIMIT, planOf, registerUndoJob, actorOf, type MergePlan } from './recordMerge.runner.js';
import { mergeStore, type RecordMergeMoveRow, type RecordMergeRow } from './recordMerge.store.js';

/**
 * Undo of a record merge (admin plan DAT-02, build spec §6): the loser comes back, the rows the merge moved go back to
 * it where they still point at the survivor, and the survivor fields the user ticks are put back. No time limit: drift
 * is the limit (owner decision D5). An undo can't itself be undone; merge again instead.
 */

export type UndoFieldStatus = 'ready' | 'conflict' | 'already' | 'blocked';

export interface UndoFieldPlan {
    key: string;
    label: string;
    before: unknown;
    after: unknown;
    current: unknown;
    status: UndoFieldStatus;
    reason?: string;
    /** Columns put back with this one (name keys, city ids, street lines). */
    columns: string[];
}

/** A survivor `field` row of the manifest. */
export interface SurvivorFieldMove {
    columnName: string;
    oldValue: string | null;
    newValue: string | null;
}

/** Columns derived from another one, put back with it. */
export function companionSource(column: string): string | null {
    if (column === 'nameKey') return 'organizationName';
    if (column === 'tradeNameKey') return 'tradeName';
    const city = /^(\w+)CityId$/.exec(column);
    if (city) return `${city[1]}City`;
    const street = /^(\w+)Street$/.exec(column);
    if (street) return `${street[1]}Address`;
    return null;
}

const keyOf = (column: string) => (column === 'customDataJson' ? 'customFields' : column);
const display = (column: string, value: unknown): unknown => {
    if (column !== 'customDataJson' || typeof value !== 'string') return value;
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
};

/**
 * The survivor's fields the merge changed, each with its undo status (pure): `ready` (still what the merge wrote),
 * `conflict` (changed since), `already` (back to the original) or `blocked` (no longer a column of the record).
 * Companion columns (name keys, city ids, street lines) are not listed; they go back with their source column.
 */
export function planUndoFields(moves: readonly SurvivorFieldMove[], current: Record<string, unknown>, labels: Record<string, string>): UndoFieldPlan[] {
    const byColumn = new Map(moves.map((m) => [m.columnName, m]));
    const out: UndoFieldPlan[] = [];
    for (const move of moves) {
        const source = companionSource(move.columnName);
        if (source && byColumn.has(source)) continue;
        const before = decodeValue(move.oldValue);
        const after = decodeValue(move.newValue);
        const key = keyOf(move.columnName);
        const columns = [move.columnName, ...moves.filter((m) => companionSource(m.columnName) === move.columnName).map((m) => m.columnName)];
        const label = labels[key] ?? (key === 'customFields' ? 'Custom fields' : key);
        if (!(move.columnName in current)) {
            out.push({ key, label, before: display(move.columnName, before), after: display(move.columnName, after), current: null, status: 'blocked', reason: 'No longer a field of this record.', columns });
            continue;
        }
        const now = current[move.columnName];
        const status: UndoFieldStatus = columnEqual(now, before) ? 'already' : columnEqual(now, after) ? 'ready' : 'conflict';
        out.push({
            key,
            label,
            before: display(move.columnName, before),
            after: display(move.columnName, after),
            current: display(move.columnName, now),
            status,
            ...(status === 'conflict' ? { reason: 'Changed since the merge.' } : {}),
            columns,
        });
    }
    return out;
}

/** The columns an undo puts back: ticked `ready` fields, and ticked `conflict` ones when conflicts are accepted. */
export function columnsToRevert(plan: readonly UndoFieldPlan[], ticked: readonly string[], acceptConflicts: boolean): string[] {
    const wanted = new Set(ticked);
    return plan.filter((f) => wanted.has(f.key) && (f.status === 'ready' || (f.status === 'conflict' && acceptConflicts))).flatMap((f) => f.columns);
}

const refuse = (code: string, message: string) => new HttpError(message, 409, { code });

/** Why a merge can't be undone (pure part), or null. */
export function undoRefusal(input: {
    status: string;
    reversed: boolean;
    survivorId: string;
    survivor: Pick<MergeRow, 'isDeleted' | 'mergedIntoId'> | null;
    loser: Pick<MergeRow, 'isDeleted' | 'mergedIntoId'> | null;
    survivorCode: string;
    laterCode?: string | null;
    manifestRows: number;
    movedRows: number;
}): HttpError | null {
    if (input.status === 'undone' || input.reversed) return refuse('ALREADY_REVERSED', 'This merge was already undone.');
    if (input.status !== 'done' && input.status !== 'failed') return refuse('MERGE_UNDO_STATUS', input.status === 'running' || input.status === 'undoing' ? 'This merge is still running.' : 'This merge can’t be undone.');
    if (input.survivor?.mergedIntoId) return refuse('MERGE_UNDO_ORDER', `${input.survivorCode} was merged into ${input.laterCode ?? 'another record'} since. Undo that merge first.`);
    if (!input.survivor || input.survivor.isDeleted) return refuse('MERGE_UNDO_SURVIVOR_DELETED', `${input.survivorCode} is deleted. Restore ${input.survivorCode} first.`);
    if (!input.loser || !input.loser.isDeleted || input.loser.mergedIntoId !== input.survivorId) return refuse('MERGE_UNDO_LOSER_CHANGED', 'The merged record changed since the merge, so it can’t be brought back by an undo.');
    if (input.status === 'done' && input.manifestRows !== input.movedRows) return refuse('MERGE_UNDO_INCOMPLETE', 'The merge record is incomplete, so this merge can’t be undone.');
    return null;
}

// ── Plan ─────────────────────────────────────────────────────────────────────

export interface UndoContext {
    run: RecordMergeRow;
    plan: MergePlan;
    adapter: MergeAdapter;
    module: MergeModule;
    survivor: MergeRow;
    loser: MergeRow;
    fields: UndoFieldPlan[];
}

/** Reads and checks everything an undo needs; 409 when it can't be undone. */
async function undoContext(db: TransactionClient | typeof prisma, mergeId: string, user: AuthUser): Promise<UndoContext> {
    const run = await mergeStore.get(mergeId, db);
    if (!run) throw HttpError.notFound('Merge not found');
    const module = run.module as MergeModule;
    const adapter = MERGE_ADAPTERS[module];
    const plan = planOf(run);
    const [survivor, loser] = await Promise.all([adapter.load(db, run.survivorId), adapter.load(db, run.loserId)]);
    const reversed = run.mergeAuditId !== null && (await db.auditLog.findFirst({ where: { revertsId: run.mergeAuditId }, select: { id: true } })) !== null;
    const later = survivor?.mergedIntoId ? await adapter.load(db, survivor.mergedIntoId) : null;
    const manifestRows = await db.recordMergeMove.count({ where: { mergeId } });
    const refusal = undoRefusal({
        status: run.status,
        reversed,
        survivorId: run.survivorId,
        survivor,
        loser,
        survivorCode: survivor ? adapter.code(survivor) : plan.survivorCode,
        laterCode: later ? adapter.code(later) : null,
        manifestRows,
        movedRows: run.movedRows,
    });
    if (refusal) throw refusal;
    const s = survivor!;
    const l = loser!;
    // Edit access to both records, as for the merge (owner decision D4): the undo brings the loser back and moves its rows.
    for (const row of [s, l]) {
        assertRecordAccess(user, row, module, 'edit');
        adapter.assertEditable?.(user, row);
    }
    // A lead converted after the merge: rows moved back would leave its conversion pointing at a split history.
    if (module === 'leads' && s.status === CONVERTED_STATUS && (JSON.parse(run.survivorBeforeJson) as Dto).status !== CONVERTED_STATUS) {
        const back = await db.recordMergeMove.count({ where: { mergeId, kind: 'repoint' } });
        if (back > 0) throw refuse('MERGE_UNDO_CONVERTED', `${adapter.code(s)} was converted after the merge, so the merged lead’s records can’t move back to it.`);
    }
    const moves = await db.recordMergeMove.findMany({ where: { mergeId, kind: 'field', tableName: adapter.auditEntity, rowId: run.survivorId }, orderBy: { id: 'asc' } });
    const fields = planUndoFields(moves, s, plan.labels);
    return { run, plan, adapter, module, survivor: s, loser: l, fields };
}

/** An organization's code when the user may view it, else "Another organization" (the name checks below). */
function holderName(user: AuthUser, holder: { accountCode: string; assignedTo: string | null; createdBy: string }): string {
    try {
        assertRecordAccess(user, holder, 'organizations', 'view');
        return holder.accountCode;
    } catch {
        return 'Another organization';
    }
}

const HOLDER_SELECT = { id: true, accountCode: true, assignedTo: true, createdBy: true } as const;

/**
 * The organization name checks: no other live organization (and not the survivor, after the ticked fields) may hold the
 * loser's name; and when Organization Name goes back, no other live organization may hold the survivor's old name.
 * For the plan (`revert` null) the second one marks the Organization Name field `blocked` instead of refusing, so it
 * isn't ticked by default and the rest of the undo still works.
 */
export async function assertNameFree(db: TransactionClient | typeof prisma, ctx: UndoContext, revert: readonly string[] | null, user: AuthUser): Promise<void> {
    if (ctx.module !== 'organizations') return;
    const name = String(ctx.loser.organizationName ?? '');
    const holder = await db.organization.findFirst({ where: { organizationName: name, isDeleted: false, NOT: { id: ctx.survivor.id } }, select: HOLDER_SELECT });
    if (holder) throw refuse('MERGE_UNDO_NAME_TAKEN', `${holderName(user, holder)} now holds the name “${name}”. Rename it first.`);

    // The survivor's old name (column collation is case-insensitive, as is the unique index).
    const nameField = ctx.fields.find((f) => f.key === 'organizationName');
    const oldName = typeof nameField?.before === 'string' ? nameField.before.trim() : '';
    const currentName = String(ctx.survivor.organizationName ?? '').trim();
    if (nameField && nameField.status !== 'blocked' && oldName && oldName.toLowerCase() !== currentName.toLowerCase()) {
        const oldHolder = await db.organization.findFirst({ where: { organizationName: oldName, isDeleted: false, NOT: { id: ctx.survivor.id } }, select: HOLDER_SELECT });
        if (oldHolder) {
            const message = `${holderName(user, oldHolder)} now holds the name “${oldName}”.`;
            if (revert === null) Object.assign(nameField, { status: 'blocked', reason: message });
            else if (revert.includes('organizationName')) throw refuse('MERGE_UNDO_NAME_TAKEN', `${message} Untick Organization Name or rename it first.`);
        }
    }
    if (revert === null) return;
    const survivorName = String(ctx.survivor.organizationName ?? '');
    const stillHolds = survivorName.trim().toLowerCase() === name.trim().toLowerCase() && !revert.includes('organizationName');
    if (stillHolds) throw refuse('MERGE_UNDO_NAME_TAKEN', `${ctx.adapter.code(ctx.survivor)} still holds the name “${name}”. Tick Organization Name to put its old name back, or rename it first.`);
}

/** Per table: manifest rows still pointing at the survivor (`back`) and the rest (`drifted`). */
async function rowCounts(db: TransactionClient | typeof prisma, run: RecordMergeRow): Promise<{ table: string; label?: string; back: number; drifted: number }[]> {
    const module = run.module as MergeModule;
    const groups = await db.recordMergeMove.groupBy({ by: ['tableName', 'columnName'], where: { mergeId: run.id, kind: 'repoint' }, _count: { _all: true } });
    const out: { table: string; label?: string; back: number; drifted: number }[] = [];
    for (const g of groups) {
        const spec = RELATIONS[module].find((r) => r.table === g.tableName && r.column === g.columnName);
        const column = spec?.column ?? g.columnName;
        if (g.tableName !== 'EntityEmail' && !spec) continue;
        const moduleFilter = spec?.moduleColumn ? ` AND t.[${spec.moduleColumn}] = @P3` : '';
        const rows = await db.$queryRawUnsafe<{ n: number }[]>(
            `SELECT COUNT_BIG(*) AS [n] FROM [dbo].[${g.tableName}] t JOIN [dbo].[RecordMergeMove] m ON m.[rowId] = t.[id] AND m.[mergeId] = @P1 AND m.[kind] = N'repoint' AND m.[tableName] = N'${g.tableName}' AND m.[columnName] = N'${column}' WHERE t.[${column}] = @P2${moduleFilter}`,
            run.id,
            run.survivorId,
            ...(spec?.moduleColumn ? [spec.moduleValue] : []),
        );
        const back = Number(rows[0]?.n ?? 0);
        out.push({ table: `${g.tableName}.${g.columnName}`, label: spec?.label ?? (g.tableName === 'EntityEmail' ? 'Emails' : undefined), back, drifted: Math.max(0, g._count._all - back) });
    }
    return out;
}

const ref = (run: RecordMergeRow, plan: MergePlan) => ({
    survivor: { id: run.survivorId, code: plan.survivorCode, label: plan.survivorLabel },
    loser: { id: run.loserId, code: plan.loserCode, label: plan.loserLabel },
});

/** GET /record-merge/:id/undo */
export async function getUndoPlan(mergeId: string, user: AuthUser) {
    const ctx = await undoContext(prisma, mergeId, user);
    await mergeStore.assertNoneActive(prisma, [ctx.run.survivorId, ctx.run.loserId], mergeId);
    await assertNameFree(prisma, ctx, null, user);
    const [rows, recreate, unchanged] = await Promise.all([
        rowCounts(prisma, ctx.run),
        prisma.recordMergeMove.count({ where: { mergeId, kind: 'deleted' } }),
        prisma.recordMergeMove.count({ where: { mergeId, kind: { in: ['json', 'text'] } } }),
    ]);
    return {
        mergeId,
        ...ref(ctx.run, ctx.plan),
        fields: ctx.fields.map(({ columns: _columns, ...f }) => f),
        rows,
        recreate,
        unchanged,
    };
}

// ── Execute ──────────────────────────────────────────────────────────────────

/** What the undo stores on the run (job phases read it back). */
interface UndoState {
    /** Who undoes it (the job phases act as them). */
    by: string;
    revert: string[];
    before: Dto;
    acknowledged: unknown[];
    counts?: { back: number; drifted: number; recreated: number };
    /** A job undo's running tally, saved with each chunk (phase `undo_move`). */
    progress?: Tally;
}

const undoStateOf = (run: RecordMergeRow): UndoState => (JSON.parse(run.picksJson) as MergePlan & { undo?: UndoState }).undo ?? { by: run.requestedBy, revert: [], before: {}, acknowledged: [] };

async function saveUndoState(tx: TransactionClient, run: RecordMergeRow, state: UndoState, data: Record<string, unknown> = {}) {
    const stored = { ...(JSON.parse(run.picksJson) as MergePlan), undo: state };
    return mergeStore.update(tx, run.id, { picksJson: JSON.stringify(stored), ...data });
}

/** Steps 1 to 3: locks, checks, the ticked survivor fields, the loser restored. */
export async function undoStart(tx: TransactionClient, mergeId: string, body: { fields: string[]; acceptConflicts?: boolean }, user: AuthUser, mode: 'inline' | 'job', origin: AuditOrigin | undefined): Promise<{ run: RecordMergeRow; acknowledged: unknown[] }> {
    const head = await mergeStore.get(mergeId, tx);
    if (!head) throw HttpError.notFound('Merge not found');
    const adapter = MERGE_ADAPTERS[head.module as MergeModule];
    await lockRecords(tx, adapter.entity, [head.survivorId, head.loserId]);
    const pre = await Promise.all([adapter.load(tx, head.survivorId), adapter.load(tx, head.loserId)]);
    if (pre[0] && pre[1]) await acquireLocks(tx, adapter.extraLocks(pre[0], pre[1]));
    // Spec §4.7: no other merge or undo may be running (or half done) on either record, e.g. a job merge into the same
    // survivor whose phase C would write labels from before this undo.
    await mergeStore.assertNoneActive(tx, [head.survivorId, head.loserId], mergeId);
    const ctx = await undoContext(tx, mergeId, user);
    const revert = columnsToRevert(ctx.fields, body.fields, body.acceptConflicts === true);
    await assertNameFree(tx, ctx, revert, user);
    const before = adapter.toDto(ctx.survivor);

    // 2. The ticked survivor fields, from the manifest (column values: no input schema runs).
    const moves = await tx.recordMergeMove.findMany({ where: { mergeId, kind: 'field', tableName: adapter.auditEntity, rowId: ctx.run.survivorId } });
    const data: Record<string, unknown> = {};
    for (const move of moves) if (revert.includes(move.columnName)) data[move.columnName] = decodeValue(move.oldValue);
    if (Object.keys(data).length > 0) await delegateOf(tx, adapter.model).update({ where: { id: ctx.run.survivorId }, data: { ...data, updatedBy: user.username } });

    // 3. The loser, re-checked against the duplicate rules (third records; a warn passes, a block refuses).
    const { acknowledged } = await runWithDuplicatePolicy({ exclude: [{ module: ctx.module, id: ctx.run.survivorId }], onWarn: 'accept' }, () =>
        enforceDuplicateRules(tx, { module: ctx.module, trigger: 'restore', recordId: ctx.run.loserId }, user),
    );
    await delegateOf(tx, adapter.model).update({ where: { id: ctx.run.loserId }, data: { ...restoreData(user), mergedIntoId: null, mergedAt: null, mergedBy: null } });

    const run = await saveUndoState(tx, ctx.run, { by: user.username, revert: Object.keys(data), before, acknowledged }, {
        status: 'undoing',
        phase: mode === 'job' ? 'undo_move' : null,
        undoRequestId: origin?.requestId ?? randomUUID(),
        undoOriginJson: origin ? JSON.stringify(origin) : null,
        heartbeatAt: null,
        claimToken: null,
        error: null,
    });
    return { run, acknowledged };
}

const DATE_COLUMNS = new Set(['verifiedAt', 'respondedAt', 'createdAt', 'sentAt']);
const reviveDates = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, DATE_COLUMNS.has(k) && typeof v === 'string' ? new Date(v) : v]));

/** Rows moved back (`back`, of the manifest's `repoint` rows) and rows re-created, by a step of the undo. */
interface Tally {
    back: number;
    recreated: number;
}

/**
 * Step 4's set-based statements, in order: series templates and name-only links first, then the polymorphic and id
 * links (reverse of the merge). `counts`: its rows are manifest `repoint` rows moved back. `top`: job chunks.
 */
export function moveBackStatements(run: Pick<RecordMergeRow, 'id' | 'module' | 'survivorId' | 'picksJson'>, now: Date, top?: number): { stmt: Sql; counts: boolean }[] {
    const plan = planOf(run as RecordMergeRow);
    return [
        { stmt: seriesBackSql({ mergeId: run.id, now }, { top }), counts: false },
        ...TEXT_LINKS.map((spec) => ({ stmt: textBackSql(spec, { mergeId: run.id, now }, { top }), counts: false })),
        ...[...RELATIONS[run.module as MergeModule]]
            .reverse()
            .map((spec) => ({ stmt: moveBackSql(spec, { mergeId: run.id, survivorId: run.survivorId, mergedLabel: plan.survivorLabel, mergedCode: plan.survivorCode, now }, { top }), counts: true })),
    ];
}

/** The manifest rows each per-row step of the undo reads (and the order it reads them in). */
const ROW_STEPS = {
    emails: (run: RecordMergeRow) => ({ where: { mergeId: run.id, kind: 'repoint', tableName: 'EntityEmail' }, desc: false }),
    deleted: (run: RecordMergeRow) => ({ where: { mergeId: run.id, kind: 'deleted' }, desc: false }),
    // Newest first: a later change to the same row is undone before an earlier one.
    fields: (run: RecordMergeRow) => ({ where: { mergeId: run.id, kind: 'field', NOT: [{ tableName: 'Activity' }, { rowId: run.survivorId }] }, desc: true }),
} as const;
type RowStep = keyof typeof ROW_STEPS;

/** 4a. Emails: by id, else by address (a survivor email edit re-inserts rows with new ids), else re-created. */
async function emailsBack(tx: TransactionClient, run: RecordMergeRow, moves: readonly RecordMergeMoveRow[]): Promise<Tally> {
    const owner = EMAIL_OWNER_COLUMN[run.module as MergeModule];
    const snapshot = JSON.parse(run.loserSnapshotJson) as Dto;
    const snapshotEmails = (snapshot.emailAddress ?? snapshot.corporateEmails ?? []) as { email: string; isPrimary?: boolean; isOptedOut?: boolean; isInvalidBounce?: boolean }[];
    const tally: Tally = { back: 0, recreated: 0 };
    for (const move of moves) {
        const byId = await tx.entityEmail.updateMany({ where: { id: move.rowId, [owner]: run.survivorId }, data: { [owner]: run.loserId } });
        if (byId.count === 1) {
            tally.back++;
            continue;
        }
        const address = move.oldName ?? '';
        const same = await tx.entityEmail.findFirst({ where: { [owner]: run.survivorId, email: address }, select: { id: true } });
        if (same) {
            await tx.entityEmail.update({ where: { id: same.id }, data: { [owner]: run.loserId } });
            tally.back++;
            continue;
        }
        if (await tx.entityEmail.findFirst({ where: { [owner]: run.loserId, email: address }, select: { id: true } })) continue;
        const from = snapshotEmails.find((e) => e.email.toLowerCase() === address.toLowerCase());
        await tx.entityEmail.create({ data: { email: address, isPrimary: from?.isPrimary === true, isOptedOut: from?.isOptedOut === true, isInvalidBounce: from?.isInvalidBounce === true, sortOrder: 99, [owner]: run.loserId } });
        tally.recreated++;
    }
    return tally;
}

/** 5. Deleted collision rows, re-inserted where their unique key is free. */
async function deletedBack(tx: TransactionClient, run: RecordMergeRow, moves: readonly RecordMergeMoveRow[]): Promise<Tally> {
    const owner = EMAIL_OWNER_COLUMN[run.module as MergeModule];
    const tally: Tally = { back: 0, recreated: 0 };
    for (const move of moves) {
        const row = reviveDates(JSON.parse(move.rowJson ?? '{}') as Record<string, unknown>);
        if (move.tableName === 'ActivityAttendee') {
            const free = !(await tx.activityAttendee.findFirst({ where: { activityId: String(row.activityId), contactId: run.loserId }, select: { id: true } }));
            const live = await tx.activity.findUnique({ where: { id: String(row.activityId) }, select: { id: true } });
            if (free && live) {
                await tx.activityAttendee.create({ data: row as never });
                tally.recreated++;
            }
        } else if (move.tableName === 'LoggedEmailLink') {
            const free = !(await tx.loggedEmailLink.findFirst({ where: { emailId: String(row.emailId), module: String(row.module), recordId: run.loserId }, select: { id: true } }));
            const email = await tx.loggedEmail.findUnique({ where: { id: String(row.emailId) }, select: { id: true } });
            if (free && email) {
                await tx.loggedEmailLink.create({ data: row as never });
                tally.recreated++;
            }
        } else if (move.tableName === 'EntityEmail') {
            const free = !(await tx.entityEmail.findFirst({ where: { [owner]: run.loserId, email: String(row.email) }, select: { id: true } }));
            if (free) {
                const taken = await tx.entityEmail.findUnique({ where: { id: String(row.id) }, select: { id: true } });
                const { id, ...rest } = row;
                await tx.entityEmail.create({ data: { ...(taken ? rest : { id, ...rest }), [owner]: run.loserId } as never });
                tally.recreated++;
            }
        }
    }
    return tally;
}

/**
 * The organization a demoted primary contact's flag belongs to: the one stored on the move (`oldName`), else, for an
 * organization merge, the loser (its moved primaries go back to it in step 4).
 */
export const demotedPrimaryOrganization = (module: MergeModule, run: Pick<RecordMergeRow, 'loserId'>, move: Pick<RecordMergeMoveRow, 'oldName'>): string | null =>
    move.oldName ?? (module === 'organizations' ? run.loserId : null);

/**
 * 6. Flags, primary demotions and the parent-cycle fix, where they still hold what the merge wrote. A demoted primary
 * contact gets its flag back only while it is still a live contact of the organization it was primary of, and that
 * organization has no other live primary (so an organization never ends up with two).
 */
export async function fieldsBack(tx: TransactionClient, run: RecordMergeRow, moves: readonly RecordMergeMoveRow[]): Promise<void> {
    const module = run.module as MergeModule;
    const models: Record<string, 'contact' | 'organization' | 'entityEmail' | 'activityAttendee'> = { Contact: 'contact', Organization: 'organization', EntityEmail: 'entityEmail', ActivityAttendee: 'activityAttendee' };
    for (const move of moves) {
        if (move.tableName === 'Contact' && move.columnName === 'isPrimaryContact') {
            const organizationId = demotedPrimaryOrganization(module, run, move);
            if (!organizationId) continue;
            const taken = await tx.contact.count({ where: { organizationId, isPrimaryContact: true, isDeleted: false, NOT: { id: move.rowId } } });
            if (taken === 0) await tx.contact.updateMany({ where: { id: move.rowId, organizationId, isDeleted: false, isPrimaryContact: false }, data: { isPrimaryContact: true } });
            continue;
        }
        const model = models[move.tableName];
        if (!model) continue;
        const delegate = (tx as unknown as Record<string, { updateMany(args: unknown): Promise<{ count: number }> }>)[model];
        await delegate.updateMany({ where: { id: move.rowId, [move.columnName]: decodeValue(move.newValue) }, data: { [move.columnName]: decodeValue(move.oldValue) } });
    }
}

const ROW_STEP_FN: Record<RowStep, (tx: TransactionClient, run: RecordMergeRow, moves: readonly RecordMergeMoveRow[]) => Promise<Tally | void>> = {
    emails: emailsBack,
    deleted: deletedBack,
    fields: fieldsBack,
};

/** Each record keeps exactly one primary email. */
async function fixPrimaryEmails(tx: TransactionClient, run: RecordMergeRow): Promise<void> {
    const owner = EMAIL_OWNER_COLUMN[run.module as MergeModule];
    for (const id of [run.survivorId, run.loserId]) {
        const rows = await tx.entityEmail.findMany({ where: { [owner]: id }, orderBy: { sortOrder: 'asc' }, select: { id: true, isPrimary: true } });
        const primaries = rows.filter((r) => r.isPrimary);
        if (rows.length > 0 && primaries.length === 0) await tx.entityEmail.update({ where: { id: rows[0].id }, data: { isPrimary: true } });
        if (primaries.length > 1) await tx.entityEmail.updateMany({ where: { id: { in: primaries.slice(1).map((p) => p.id) } }, data: { isPrimary: false } });
    }
}

const readRowStep = (tx: TransactionClient, run: RecordMergeRow, step: RowStep, cursor: bigint | null, take?: number) => {
    const { where, desc } = ROW_STEPS[step](run);
    return tx.recordMergeMove.findMany({
        where: { ...where, ...(cursor !== null ? { id: desc ? { lt: cursor } : { gt: cursor } } : {}) },
        orderBy: { id: desc ? 'desc' : 'asc' },
        ...(take ? { take } : {}),
    }) as Promise<RecordMergeMoveRow[]>;
};

/** Steps 4 to 6 in one transaction (an inline undo: at most `MERGE_INLINE_LIMIT` rows). */
async function undoMoves(tx: TransactionClient, run: RecordMergeRow): Promise<{ back: number; drifted: number; recreated: number }> {
    const total = await tx.recordMergeMove.count({ where: { mergeId: run.id, kind: 'repoint' } });
    const tally: Tally = { back: 0, recreated: 0 };
    for (const { stmt, counts } of moveBackStatements(run, new Date())) {
        const n = await tx.$executeRawUnsafe(stmt.sql, ...stmt.params);
        if (counts) tally.back += n;
    }
    for (const step of Object.keys(ROW_STEPS) as RowStep[]) {
        const r = await ROW_STEP_FN[step](tx, run, await readRowStep(tx, run, step, null));
        if (r) {
            tally.back += r.back;
            tally.recreated += r.recreated;
        }
    }
    await fixPrimaryEmails(tx, run);
    return { back: tally.back, drifted: Math.max(0, total - tally.back), recreated: tally.recreated };
}

/** Manifest rows a job undo reads per transaction in the per-row steps. */
export const UNDO_ROW_PAGE = 200;

type RunTx = <T>(fn: (tx: TransactionClient) => Promise<T>) => Promise<T>;

/**
 * Steps 4 to 6 of a job undo (phase `undo_move`), the way phase B moves rows: each statement in `TOP (MOVE_CHUNK)`
 * chunks and the per-row steps in pages of `UNDO_ROW_PAGE` manifest rows, one short transaction each (so none holds
 * thousands of row locks or runs into the 15 s transaction timeout). Each chunk takes the two record locks, checks the
 * run is still this runner's, and adds its tally to the stored undo state with the heartbeat, so a resumed or retried
 * run carries on from the last committed chunk with the right counts. Every chunk is idempotent: a row moved back no
 * longer points at the survivor, a re-insert needs its key free, and a field goes back only while it holds what the
 * merge wrote. Ends with the counts saved and phase `undo_finish`. `runTx` is replaceable for tests.
 */
export async function undoMovesInChunks(run: RecordMergeRow, token: string, runTx: RunTx = runInTransaction): Promise<{ back: number; drifted: number; recreated: number }> {
    const adapter = MERGE_ADAPTERS[run.module as MergeModule];
    const guarded = <T>(fn: (tx: TransactionClient, fresh: RecordMergeRow) => Promise<{ tally?: Tally; value: T; data?: Record<string, unknown>; counts?: UndoState['counts'] }>) =>
        runTx(async (tx) => {
            await lockRecords(tx, adapter.entity, [run.survivorId, run.loserId]);
            const fresh = await mergeStore.get(run.id, tx);
            if (!fresh || fresh.status !== 'undoing' || fresh.claimToken !== token) throw new Error('The undo run was taken over by another runner.');
            const result = await fn(tx, fresh);
            const state = undoStateOf(fresh);
            const progress = state.progress ?? { back: 0, recreated: 0 };
            const next = result.tally ? { back: progress.back + result.tally.back, recreated: progress.recreated + result.tally.recreated } : progress;
            await saveUndoState(tx, fresh, { ...state, progress: next, ...(result.counts ? { counts: result.counts } : {}) }, { heartbeatAt: new Date(), ...result.data });
            return result.value;
        });

    const total = await runTx((tx) => tx.recordMergeMove.count({ where: { mergeId: run.id } }));
    // A statement can't need more chunks than the manifest has rows; more means it stopped making progress.
    const maxChunks = Math.ceil(total / MOVE_CHUNK) + 2;
    const now = new Date();
    for (const { stmt, counts } of moveBackStatements(run, now, MOVE_CHUNK)) {
        for (let i = 0; ; i++) {
            if (i > maxChunks) throw new Error('The undo stopped making progress moving rows back.');
            const n = await guarded(async (tx) => {
                const moved = await tx.$executeRawUnsafe(stmt.sql, ...stmt.params);
                return { value: moved, tally: { back: counts ? moved : 0, recreated: 0 } };
            });
            if (n < MOVE_CHUNK) break;
        }
    }
    for (const step of Object.keys(ROW_STEPS) as RowStep[]) {
        let cursor: bigint | null = null;
        for (;;) {
            const page: RecordMergeMoveRow[] = await guarded(async (tx, fresh) => {
                const rows = await readRowStep(tx, fresh, step, cursor, UNDO_ROW_PAGE);
                const tally = (await ROW_STEP_FN[step](tx, fresh, rows)) ?? undefined;
                return { value: rows, tally };
            });
            if (page.length < UNDO_ROW_PAGE) break;
            cursor = page[page.length - 1].id;
        }
    }
    return guarded(async (tx, fresh) => {
        await fixPrimaryEmails(tx, fresh);
        const repoints = await tx.recordMergeMove.count({ where: { mergeId: run.id, kind: 'repoint' } });
        const progress = undoStateOf(fresh).progress ?? { back: 0, recreated: 0 };
        const counts = { back: progress.back, drifted: Math.max(0, repoints - progress.back), recreated: progress.recreated };
        return { value: counts, counts, data: { phase: 'undo_finish' } };
    });
}

/** Steps 7 to 9: follow-ups, labels, the REVERT and RESTORE entries, status `undone`. */
async function undoFinish(tx: TransactionClient, run: RecordMergeRow, user: AuthUser, context: FollowUpContext, counts: { back: number; drifted: number; recreated: number }): Promise<{ rows: ActivityCommitRow[]; synced: NameSyncCounts }> {
    const module = run.module as MergeModule;
    const adapter = MERGE_ADAPTERS[module];
    const plan = planOf(run);
    const state = undoStateOf(run);
    const now = new Date();
    const rows: ActivityCommitRow[] = [];
    const opts = { context, notify: false };

    // 7. Lead follow-ups: a relinked one goes back when the survivor's follow-up block went back; then both reconcile.
    if (module === 'leads') {
        const { closingStatuses } = await loadRatingConfig(tx);
        const read = (id: string) => tx.lead.findUniqueOrThrow({ where: { id }, select: LEAD_FOLLOW_UP_SELECT });
        const blockBack = state.revert.some((c) => c === 'followupType' || c === 'nextFollowupDate' || c === 'nextFollowupTime');
        if (plan.followUp.action === 'relink' && plan.followUp.activityId && blockBack) {
            const still = await tx.activity.findFirst({ where: { ...openFollowUpWhere('leads', run.survivorId), id: plan.followUp.activityId }, select: { id: true } });
            if (still) rows.push(...(await relinkFollowUpActivity(tx, { module: 'leads', id: run.survivorId }, leadFollowUpTarget(await read(run.loserId), closingStatuses), user.username, now, opts)).rows);
        }
        rows.push(...(await reconcileRecordFollowUp(tx, leadFollowUpTarget(await read(run.loserId), closingStatuses), NO_OUTCOME, user.username, now, opts)).rows);
        rows.push(...(await reconcileRecordFollowUp(tx, leadFollowUpTarget(await read(run.survivorId), closingStatuses), NO_OUTCOME, user.username, now, opts)).rows);
    }

    // 8. Labels: the loser's live rows, and the survivor's when its name went back.
    const loser = (await adapter.load(tx, run.loserId))!;
    const survivor = (await adapter.load(tx, run.survivorId))!;
    const synced: NameSyncCounts = {};
    const add = (c: NameSyncCounts) => {
        for (const [k, n] of Object.entries(c)) synced[k as keyof NameSyncCounts] = (synced[k as keyof NameSyncCounts] ?? 0) + (n ?? 0);
    };
    if (module === 'organizations') add(await propagateOrganizationName(tx, run.loserId, adapter.label(loser), user));
    if (module === 'contacts') add(await propagateContactName(tx, run.loserId, adapter.label(loser), user));
    await syncRelatedLabel(tx, module, run.loserId, adapter.label(loser), adapter.code(loser));
    if (adapter.label(survivor) !== plan.survivorLabel) {
        if (module === 'organizations') {
            add(await propagateOrganizationName(tx, run.survivorId, adapter.label(survivor), user));
            // Follow-up subjects of the survivor's unnamed opportunities, built from the merged name (as the merge's
            // phase C renamed them the other way). Subjects re-derived since no longer match and are left alone.
            rows.push(...(await renameOrganizationFollowUps(tx, run.survivorId, plan.survivorLabel, user.username, now, opts)).rows);
        }
        if (module === 'contacts') add(await propagateContactName(tx, run.survivorId, adapter.label(survivor), user));
        await syncRelatedLabel(tx, module, run.survivorId, adapter.label(survivor), adapter.code(survivor));
    }
    if (module === 'organizations') rows.push(...(await renameOrganizationFollowUps(tx, run.loserId, plan.survivorLabel, user.username, now, opts)).rows);

    // 9. REVERT on the survivor (always, so a second undo is refused) and RESTORE on the loser.
    const after = adapter.toDto(survivor);
    await auditService.record(tx, {
        entityType: adapter.auditEntity,
        entityId: run.survivorId,
        action: 'REVERT',
        changedBy: user.username,
        ...(run.mergeAuditId !== null ? { revertsId: String(run.mergeAuditId) } : {}),
        changes: { ...diffRecords(state.before, after), _merge: { mergeId: run.id, role: 'survivor', undo: true, label: adapter.label(survivor), code: adapter.code(survivor), counts } },
    });
    const revert = await tx.auditLog.findFirst({ where: { entityType: adapter.auditEntity, entityId: run.survivorId, action: 'REVERT' }, orderBy: { id: 'desc' }, select: { id: true } });
    await auditService.record(tx, {
        entityType: adapter.auditEntity,
        entityId: run.loserId,
        action: 'RESTORE',
        changedBy: user.username,
        ...(run.loserAuditId !== null ? { revertsId: String(run.loserAuditId) } : {}),
        changes: restoreAckChanges(state.acknowledged),
    });
    await mergeStore.update(tx, run.id, { status: 'undone', phase: null, undoAuditId: revert?.id ?? null, undoneBy: user.username, undoneAt: new Date(), claimToken: null, heartbeatAt: null });
    return { rows, synced };
}

async function afterUndo(run: RecordMergeRow, result: { rows: ActivityCommitRow[]; synced: NameSyncCounts }, user: AuthUser): Promise<void> {
    const counts = JSON.parse(run.countsJson ?? '{}') as Record<string, number>;
    await Promise.allSettled([...cachesFor(run.module as MergeModule, counts).map((entity) => cacheService.invalidateEntityCaches(entity)), invalidateSyncedCaches(result.synced)]);
    await afterFollowUpCommit(result.rows, user);
}

const wrap = <T>(fn: () => Promise<T>): Promise<T> => runWithQuietNotifications(() => retryOnceOnUniqueViolation(fn));

/** POST /record-merge/:id/undo: inline up to the merge limit, otherwise phases `undo_move` / `undo_finish` in the job. */
export async function undoMerge(mergeId: string, body: { fields: string[]; acceptConflicts?: boolean }, user: AuthUser): Promise<{ status: 'undone' | 'undoing' }> {
    const head = await mergeStore.get(mergeId);
    if (!head) throw HttpError.notFound('Merge not found');
    const context = await loadFollowUpContext();
    const origin = currentAuditOrigin();
    const mode = head.movedRows > MERGE_INLINE_LIMIT ? 'job' : 'inline';
    if (mode === 'inline') {
        const { run, result } = await wrap(() =>
            runInTransaction(async (tx) => {
                const started = await undoStart(tx, mergeId, body, user, mode, origin);
                const counts = await undoMoves(tx, started.run);
                const result = await undoFinish(tx, started.run, user, context, counts);
                return { run: started.run, result };
            }),
        );
        await afterUndo(run, result, user);
        return { status: 'undone' };
    }
    await wrap(() => runInTransaction((tx) => undoStart(tx, mergeId, body, user, mode, origin)));
    await cacheService.invalidateEntityCaches(head.module as MergeModule).catch(() => undefined);
    await dispatchRecordMerge(mergeId);
    return { status: 'undoing' };
}

/** The job phases of an undo, run by `runRecordMergeJob` for a claimed `undoing` run. */
async function runUndoJob(run: RecordMergeRow, token: string): Promise<void> {
    const undoUser = actorOf(run, undoStateOf(run).by, run.undoOriginJson ?? run.originJson);
    const origin = (run.undoOriginJson ? JSON.parse(run.undoOriginJson) : {}) as Partial<AuditOrigin>;
    try {
        await runWithAuditOrigin({ ...origin, source: 'JOB', route: 'job:record-merge-undo', requestId: run.undoRequestId ?? randomUUID() }, async () => {
            const context = await loadFollowUpContext();
            let state = undoStateOf(run);
            if (run.phase === 'undo_move' || !state.counts) state = { ...state, counts: await undoMovesInChunks(run, token) };
            const result = await wrap(() =>
                runInTransaction(async (tx) => {
                    const fresh = (await mergeStore.get(run.id, tx))!;
                    if (fresh.claimToken !== token) throw new Error('The undo run was taken over by another runner.');
                    return undoFinish(tx, fresh, undoUser, context, state.counts!);
                }),
            );
            await afterUndo(run, result, undoUser);
        });
    } catch (err) {
        logger.error({ err: (err as Error).message, mergeId: run.id }, 'Record merge undo job failed');
        await prisma.recordMerge.updateMany({ where: { id: run.id, claimToken: token }, data: { status: 'undo_failed', error: String((err as Error).message).slice(0, 1000), claimToken: null } });
    }
}

registerUndoJob(runUndoJob);

