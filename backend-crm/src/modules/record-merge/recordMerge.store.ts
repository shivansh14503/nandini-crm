import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { RecordMerge, RecordMergeMove } from '../../generated/prisma/client.js';
import { HttpError } from '../../utils/httpError.js';
import type { Db } from './adapters/types.js';

/**
 * The RecordMerge and RecordMergeMove tables (admin plan DAT-02, database-design §4.39). A merge row is the merge's
 * record (status, request, snapshots, counts); its moves are the manifest every undo reads.
 */

export type RecordMergeRow = RecordMerge;
export type RecordMergeMoveRow = RecordMergeMove;
export type MergeStatus = 'running' | 'done' | 'failed' | 'undoing' | 'undone' | 'undo_failed';

/** Merges in progress (a merge or an undo): the resume ticker and the filtered unique loser index. */
export const ACTIVE_MERGE_STATUSES = ['running', 'undoing'] as const;

/**
 * Runs that stop another merge or undo of the same records: in progress, or left half done (`failed`: the loser hidden
 * and part of its rows moved; `undo_failed`: the loser back and part of its rows still on the survivor) until they are
 * retried or undone.
 */
export const BLOCKING_MERGE_STATUSES = ['running', 'undoing', 'failed', 'undo_failed'] as const;

/** 409: a merge or undo touching one of the records is still running. */
export const mergeRunningError = () =>
    new HttpError('A merge involving one of these records is still running. Wait for it to finish.', 409, { code: 'RECORD_MERGE_RUNNING' });

/** 409: a merge or undo touching one of the records failed half way and must be retried or undone first. */
export const mergeUnfinishedError = () =>
    new HttpError('A merge involving one of these records failed. Retry or undo it in Merge history first.', 409, { code: 'RECORD_MERGE_UNFINISHED' });

/** One manifest row as the runner writes it from code (the SQL moves write theirs with `OUTPUT … INTO`). */
export interface MoveRow {
    kind: 'repoint' | 'deleted' | 'field' | 'json' | 'text';
    tableName: string;
    rowId: string;
    columnName: string;
    oldValue?: string | null;
    newValue?: string | null;
    oldName?: string | null;
    oldCode?: string | null;
    rowJson?: string | null;
}

export const mergeStore = {
    get: (id: string, db: Db = prisma) => db.recordMerge.findUnique({ where: { id } }),

    /** A running or half-done merge or undo (other than `exceptId`) that touches any of `ids` (as survivor or loser), if any. */
    activeFor: (db: Db, ids: string[], exceptId?: string) =>
        db.recordMerge.findFirst({
            where: {
                status: { in: [...BLOCKING_MERGE_STATUSES] },
                OR: [{ survivorId: { in: ids } }, { loserId: { in: ids } }],
                ...(exceptId ? { NOT: { id: exceptId } } : {}),
            },
            orderBy: { createdAt: 'asc' },
            select: { id: true, status: true },
        }),

    /** 409 `RECORD_MERGE_RUNNING` (in progress) or `RECORD_MERGE_UNFINISHED` (failed half way) when another run touches `ids`. */
    async assertNoneActive(db: Db, ids: string[], exceptId?: string): Promise<void> {
        const active = await mergeStore.activeFor(db, ids, exceptId);
        if (!active) return;
        throw active.status === 'failed' || active.status === 'undo_failed' ? mergeUnfinishedError() : mergeRunningError();
    },

    create: (tx: TransactionClient, data: Parameters<typeof prisma.recordMerge.create>[0]['data']) => tx.recordMerge.create({ data }),

    update: (db: Db, id: string, data: Parameters<typeof prisma.recordMerge.update>[0]['data']) => db.recordMerge.update({ where: { id }, data }),

    /** Writes the code-made manifest rows. */
    async addMoves(tx: Db, mergeId: string, rows: readonly MoveRow[]): Promise<void> {
        if (rows.length === 0) return;
        for (let i = 0; i < rows.length; i += 500) {
            await tx.recordMergeMove.createMany({ data: rows.slice(i, i + 500).map((row) => ({ mergeId, ...row })) });
        }
    },

    /** Manifest rows per `Table.column` (kinds that move or rename a row), and the total of every kind. */
    async counts(db: Db, mergeId: string): Promise<{ counts: Record<string, number>; total: number }> {
        const groups = await db.recordMergeMove.groupBy({ by: ['kind', 'tableName', 'columnName'], where: { mergeId }, _count: { _all: true } });
        const counts: Record<string, number> = {};
        let total = 0;
        for (const g of groups) {
            total += g._count._all;
            if (g.kind === 'deleted' || g.kind === 'field') continue;
            const key = `${g.tableName}.${g.columnName}`;
            counts[key] = (counts[key] ?? 0) + g._count._all;
        }
        return { counts, total };
    },

    /** Claims a merge for a runner: a `running` / `undoing` (or `failed`, on retry) run whose heartbeat is stale or unset. */
    async claim(id: string, statuses: readonly MergeStatus[], now: Date, staleBefore: Date, token: string, set: Partial<{ status: MergeStatus; error: null }> = {}): Promise<boolean> {
        const claimed = await prisma.recordMerge.updateMany({
            where: { id, status: { in: [...statuses] }, OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }, { claimToken: token }] },
            data: { heartbeatAt: now, claimToken: token, ...set },
        });
        return claimed.count === 1;
    },

    /** Heartbeat and progress, only by the runner holding the run. */
    async beat(id: string, token: string, data: Partial<{ phase: string; movedRows: number; countsJson: string }> = {}): Promise<boolean> {
        const result = await prisma.recordMerge.updateMany({ where: { id, claimToken: token }, data: { ...data, heartbeatAt: new Date() } });
        return result.count === 1;
    },

    /**
     * Runs nobody processes any more (heartbeat older than `staleBefore`). Only job runs are ever seen as running or
     * undoing: an inline merge or undo sets and ends that status in one transaction.
     */
    async findStale(staleBefore: Date): Promise<{ id: string; status: string }[]> {
        return prisma.recordMerge.findMany({
            where: { status: { in: [...ACTIVE_MERGE_STATUSES] }, OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }] },
            select: { id: true, status: true },
            orderBy: { createdAt: 'asc' },
            take: 20,
        });
    },

    /** Finished merges whose second straggler sweep is due. */
    async findUnswept(finishedBefore: Date): Promise<{ id: string }[]> {
        return prisma.recordMerge.findMany({
            where: { status: 'done', sweptAt: null, finishedAt: { lt: finishedBefore } },
            select: { id: true },
            orderBy: { finishedAt: 'asc' },
            take: 20,
        });
    },

    /** The second sweep is over (also when it failed: it is best effort, and a run that always fails must not come first on every tick). */
    markSwept: (id: string) => prisma.recordMerge.updateMany({ where: { id, sweptAt: null }, data: { sweptAt: new Date() } }),

    /** Merge history, newest first: of a module, or of one record (as survivor or loser). */
    history: (where: { module?: string; recordId?: string }, cursor: { createdAt: Date; id: string } | null, take: number) =>
        prisma.recordMerge.findMany({
            where: {
                ...(where.module ? { module: where.module } : {}),
                AND: [
                    ...(where.recordId ? [{ OR: [{ survivorId: where.recordId }, { loserId: where.recordId }] }] : []),
                    ...(cursor ? [{ OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { gt: cursor.id } }] }] : []),
                ],
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            take,
        }),

    /** The manifest of a merge, in write order. */
    moves: (mergeId: string, afterId: bigint | null, take: number) =>
        prisma.recordMergeMove.findMany({
            where: { mergeId, ...(afterId !== null ? { id: { gt: afterId } } : {}) },
            orderBy: { id: 'asc' },
            take,
        }),
};
