import { hostname } from 'node:os';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { recordEventHandlers, type RecordEvent } from './recordEvents.handlers.js';
import type { RecordEventType } from './recordEvents.map.js';

/**
 * Record events outbox processing (admin plan F-03, system-design §5.x "Record events"). The `crm-events` worker calls
 * `processRecordEvents` every few seconds: it claims pending events in id order (row locks with READPAST, so two
 * workers never take the same event), hands each to the handlers that accept it, and marks it done, or failed after
 * MAX_ATTEMPTS with exponential backoff in between. A claim older than STALE_CLAIM_MINUTES (its worker died) is
 * handed out again. Done events are deleted after RETENTION_DAYS, failed ones after FAILED_RETENTION_DAYS.
 */

export const RECORD_EVENT_BATCH = 100;
export const MAX_ATTEMPTS = 5;
export const STALE_CLAIM_MINUTES = 5;
export const RETENTION_DAYS = 30;
export const FAILED_RETENTION_DAYS = 90;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const workerIdentity = () => `${hostname()}:${process.pid}`.slice(0, 100);

/** Wait before the next try: 30 s, 1 min, 2 min, 4 min … capped at an hour. Pure. */
export function retryDelayMs(attempts: number): number {
    return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 60 * MINUTE);
}

interface RawEvent {
    id: bigint;
    type: string;
    module: string;
    entityType: string;
    entityId: string;
    auditAction: string;
    changedFields: string | null;
    changesJson: string | null;
    actor: string;
    source: string | null;
    requestId: string | null;
    createdAt: Date;
    attempts: number;
}

/** A claimed row as handlers see it. Pure. */
export function toRecordEvent(row: RawEvent): RecordEvent {
    let changes: RecordEvent['changes'] = null;
    if (row.changesJson) {
        try {
            changes = JSON.parse(row.changesJson) as RecordEvent['changes'];
        } catch {
            changes = null;
        }
    }
    return {
        id: String(row.id),
        type: row.type as RecordEventType,
        module: row.module,
        entityType: row.entityType,
        entityId: row.entityId,
        auditAction: row.auditAction,
        changedFields: (row.changedFields ?? '').split('|').filter(Boolean),
        changes,
        actor: row.actor,
        source: row.source,
        requestId: row.requestId,
        createdAt: row.createdAt,
        attempts: row.attempts,
    };
}

/** Claims up to `limit` events that are due (or whose claim went stale), oldest first. */
export async function claimRecordEvents(workerId: string, limit = RECORD_EVENT_BATCH, now = new Date()): Promise<RecordEvent[]> {
    const staleBefore = new Date(now.getTime() - STALE_CLAIM_MINUTES * MINUTE);
    const rows = await prisma.$queryRaw<RawEvent[]>(Prisma.sql`
        WITH next AS (
            SELECT TOP (${limit}) * FROM [dbo].[RecordEvents] WITH (ROWLOCK, READPAST, UPDLOCK)
            WHERE ([status] = 'pending' AND [availableAt] <= ${now})
               OR ([status] = 'processing' AND [claimedAt] < ${staleBefore})
            ORDER BY [id]
        )
        UPDATE next SET [status] = 'processing', [claimedAt] = ${now}, [claimedBy] = ${workerId}, [attempts] = [attempts] + 1
        OUTPUT inserted.[id], inserted.[type], inserted.[module], inserted.[entityType], inserted.[entityId], inserted.[auditAction],
               inserted.[changedFields], inserted.[changesJson], inserted.[actor], inserted.[source], inserted.[requestId],
               inserted.[createdAt], inserted.[attempts];
    `);
    return rows.map(toRecordEvent).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
}

export interface ProcessResult {
    claimed: number;
    done: number;
    retried: number;
    failed: number;
}

/** Runs every accepting handler on the event, in registration order; the first error stops it. */
async function runHandlers(event: RecordEvent): Promise<void> {
    for (const handler of recordEventHandlers()) {
        if (!handler.accepts(event)) continue;
        try {
            await handler.handle(event);
        } catch (err) {
            throw new Error(`${handler.name}: ${(err as Error).message}`);
        }
    }
}

/** Claims one batch and processes it. Never throws for a handler's error (the event records it). */
export async function processRecordEvents(workerId = workerIdentity(), limit = RECORD_EVENT_BATCH, now = () => new Date()): Promise<ProcessResult> {
    const events = await claimRecordEvents(workerId, limit, now());
    const result: ProcessResult = { claimed: events.length, done: 0, retried: 0, failed: 0 };
    const doneIds: bigint[] = [];
    for (const event of events) {
        try {
            await runHandlers(event);
            doneIds.push(BigInt(event.id));
            result.done++;
        } catch (err) {
            const message = (err as Error).message.slice(0, 1000);
            const giveUp = event.attempts >= MAX_ATTEMPTS;
            await prisma.recordEvent.updateMany({
                where: { id: BigInt(event.id), claimedBy: workerId },
                data: giveUp
                    ? { status: 'failed', lastError: message, processedAt: now(), claimedAt: null, claimedBy: null }
                    : { status: 'pending', lastError: message, availableAt: new Date(now().getTime() + retryDelayMs(event.attempts)), claimedAt: null, claimedBy: null },
            });
            if (giveUp) {
                result.failed++;
                logger.error({ eventId: event.id, entityType: event.entityType, entityId: event.entityId, err: message }, 'Record event failed for good');
            } else {
                result.retried++;
            }
        }
    }
    if (doneIds.length > 0) {
        await prisma.recordEvent.updateMany({
            where: { id: { in: doneIds }, claimedBy: workerId },
            data: { status: 'done', processedAt: now(), lastError: null, claimedAt: null, claimedBy: null },
        });
    }
    return result;
}

/** Deletes done events older than RETENTION_DAYS and failed ones older than FAILED_RETENTION_DAYS. */
export async function purgeRecordEvents(now = new Date()): Promise<number> {
    const [done, failed] = await Promise.all([
        prisma.recordEvent.deleteMany({ where: { status: 'done', processedAt: { lt: new Date(now.getTime() - RETENTION_DAYS * DAY) } } }),
        prisma.recordEvent.deleteMany({ where: { status: 'failed', processedAt: { lt: new Date(now.getTime() - FAILED_RETENTION_DAYS * DAY) } } }),
    ]);
    return done.count + failed.count;
}

/**
 * Hands finished events (done or failed) to the handlers again, e.g. after fixing a workflow: every event from `fromId`
 * on, optionally only one record's. Returns how many were queued. Handlers must be idempotent.
 */
export async function replayRecordEvents(filter: { fromId: string; entityType?: string; entityId?: string }): Promise<number> {
    const { count } = await prisma.recordEvent.updateMany({
        where: {
            id: { gte: BigInt(filter.fromId) },
            status: { in: ['done', 'failed'] },
            ...(filter.entityType ? { entityType: filter.entityType } : {}),
            ...(filter.entityId ? { entityId: filter.entityId } : {}),
        },
        data: { status: 'pending', attempts: 0, availableAt: new Date(), processedAt: null, lastError: null, claimedAt: null, claimedBy: null },
    });
    return count;
}
