import { prisma, type TransactionClient } from '../config/prisma.js';
import { logger } from '../config/logger.js';
import type { Prisma } from '../generated/prisma/client.js';
import { auditQueue, tryEnqueue } from '../jobs/queues.js';
import {
    categoryFor,
    changedFieldsOf,
    moduleFor,
    redact,
    severityFor,
    type AuditAction,
    type AuditEntityType,
    type AuditSeverity,
} from './auditCatalog.js';
import { currentAuditOrigin, currentRevertTarget, type AuditOrigin } from './auditContext.js';
import { labelKey, resolveLabels } from './auditLabels.js';
import { bufferAuditEntries, type BufferedAuditEntry } from './importScope.js';
import { recordEventsFromAuditRows } from '../modules/record-events/recordEvents.map.js';

export type { AuditAction, AuditCategory, AuditEntityType, AuditSeverity } from './auditCatalog.js';

export interface AuditEntry {
    entityType: AuditEntityType;
    entityId: string;
    action: AuditAction;
    changedBy: string;
    /** A `{ field: { from, to } }` diff for updates, or a snapshot / summary for other actions. */
    changes?: unknown;
    /**
     * What the request context can't know yet, e.g. at sign-in the user isn't on the request. `impersonator: null`
     * says the entry is the admin's own even inside a "Sign in as" request (Return to your account, SEC-11c).
     */
    actor?: { id?: number; role?: string; sessionId?: string; impersonator?: { id: number; username: string } | null };
    /** Overrides the action's default severity (auditCatalog.severityFor). */
    severity?: AuditSeverity;
    /** The entry this one undoes / restores (`AuditLog.id`). */
    revertsId?: string;
}

/**
 * A queued entry carries the origin captured when it was queued (the worker runs outside the request) and the time it
 * was queued (ISO), written as its `createdAt`: a backlog flushed after an audit worker outage keeps the real times
 * instead of all landing at the flush (which the security alert sweep would count as one burst). Jobs queued before
 * `at` existed have none and keep the insert time.
 */
export interface QueuedAuditEntry extends AuditEntry {
    origin?: AuditOrigin;
    at?: string;
}

/** The queued time as a valid Date, or undefined (missing or unparseable: the insert time applies). */
function queuedAt(at: string | undefined): Date | undefined {
    if (!at) return undefined;
    const date = new Date(at);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Actions an undo (`runAsRevertOf`) writes through a module's normal update path. */
const UNDO_WRITES: ReadonlySet<AuditAction> = new Set(['UPDATE', 'STATUS_CHANGE', 'FOLLOW_UP']);

/** Inside an undo, the update entry of the record being put back becomes a REVERT of the entry being undone. */
function asRevert(entry: AuditEntry): AuditEntry {
    const target = currentRevertTarget();
    if (!target || entry.revertsId || !UNDO_WRITES.has(entry.action)) return entry;
    if (entry.entityType !== target.entityType || entry.entityId !== target.entityId) return entry;
    return { ...entry, action: 'REVERT', revertsId: target.id };
}

/** Fields that change on every write and would only add noise to a diff. */
const IGNORED_FIELDS = new Set(['updatedAt', 'updatedBy', 'isRecentlyViewed', 'isMyAccount']);

/** Shallow field-level diff of two DTOs (nested values such as email lists compare by JSON). */
export function diffRecords(before: object, after: object): Record<string, { from: unknown; to: unknown }> {
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const a = before as Record<string, unknown>;
    const b = after as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (IGNORED_FIELDS.has(key)) continue;
        if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) changes[key] = { from: a[key], to: b[key] };
    }
    return changes;
}

const clip = (value: string | undefined, max: number) => (value ? value.slice(0, max) : null);

/** Rows per INSERT: 24 columns each (1,920 parameters) stays under SQL Server's 2,100 parameters per statement. */
const INSERT_BATCH = 80;

/** Rows per record events INSERT (15 columns each, under the 2,100 parameters per statement). */
const EVENT_INSERT_BATCH = 120;

/**
 * Inserts audit rows and, for the ones that change a CRM record, their record events (admin plan F-03), through the
 * same client: inside a transaction the change, its audit entry and its event commit or roll back together.
 */
async function insertRows(client: TransactionClient, rows: Prisma.AuditLogCreateManyInput[]): Promise<void> {
    // createMany: a plain INSERT, no OUTPUT clause or read-back of the new rows.
    for (let i = 0; i < rows.length; i += INSERT_BATCH) await client.auditLog.createMany({ data: rows.slice(i, i + INSERT_BATCH) });
    const now = new Date();
    const events = recordEventsFromAuditRows(rows).map((e) => ({ ...e, createdAt: now, availableAt: now }));
    for (let i = 0; i < events.length; i += EVENT_INSERT_BATCH) await client.recordEvent.createMany({ data: events.slice(i, i + EVENT_INSERT_BATCH) });
}

/** An import chunk's buffered entries, each stamped with the time its change was made (one label lookup, one insert). */
async function insertBuffered(client: TransactionClient, buffered: BufferedAuditEntry<AuditEntry>[]): Promise<void> {
    const rows = await toRows(client, buffered.map((b) => b.entry), currentAuditOrigin());
    await insertRows(client, rows.map((row, i) => ({ ...row, createdAt: buffered[i].at })));
}

/** Full rows: catalog columns, record labels (one lookup per entity type), and the request / job origin. */
async function toRows(client: TransactionClient, entries: AuditEntry[], origin: AuditOrigin | undefined): Promise<Prisma.AuditLogCreateManyInput[]> {
    const labels = await resolveLabels(client, entries);
    return entries.map((entry) => {
        const changes = entry.changes === undefined ? undefined : redact(entry.changes);
        const category = categoryFor(entry.entityType, entry.action);
        const label = labels.get(labelKey(entry.entityType, entry.entityId));
        const impersonator =
            entry.actor?.impersonator !== undefined
                ? entry.actor.impersonator
                : origin?.impersonatorId !== undefined && origin.impersonatedBy
                  ? { id: origin.impersonatorId, username: origin.impersonatedBy }
                  : null;
        return {
            category,
            action: entry.action,
            severity: entry.severity ?? severityFor(entry.action, category),
            module: moduleFor(entry.entityType, changes),
            entityType: entry.entityType,
            entityId: entry.entityId,
            entityCode: label?.code ?? null,
            entityLabel: label?.label ?? null,
            changedFields: changedFieldsOf(entry.action, changes),
            changesJson: changes === undefined ? null : JSON.stringify(changes),
            changedBy: entry.changedBy.slice(0, 50),
            actorId: entry.actor?.id ?? origin?.actorId ?? null,
            actorRole: clip(entry.actor?.role ?? origin?.actorRole, 50),
            source: origin?.source ?? null,
            requestId: clip(origin?.requestId, 50),
            sessionId: clip(entry.actor?.sessionId ?? origin?.sessionId, 50),
            impersonatorId: impersonator?.id ?? null,
            impersonatedBy: clip(impersonator?.username, 50),
            httpMethod: clip(origin?.httpMethod, 10),
            route: clip(origin?.route, 200),
            page: clip(origin?.page, 300),
            ipAddress: clip(origin?.ipAddress, 45),
            userAgent: clip(origin?.userAgent, 400),
            revertsId: entry.revertsId ? BigInt(entry.revertsId) : null,
        };
    });
}

/**
 * Two write paths:
 *  • `record` / `recordMany` write inside the caller's transaction. Used for every data change, so a change
 *    and its audit entry commit (or roll back) together; an audit trail that can lose entries isn't one.
 *  • `enqueue` hands events that have no transaction of their own (logins, import summaries, refused access) to the
 *    BullMQ audit queue with the current origin, falling back to a direct write when Redis is unavailable.
 * Who / where / how (actor, role, source, request id, session, route, screen, IP, browser) comes from the request
 * context (auditContext.ts); the table is append-only (AuditLog in schema.prisma).
 */
export const auditService = {
    async record(tx: TransactionClient, entry: AuditEntry): Promise<void> {
        // An import chunk keeps the entry and inserts all of its rows' entries at once before it commits (CRM-170).
        if (bufferAuditEntries(tx, [asRevert(entry)], insertBuffered)) return;
        await insertRows(tx, await toRows(tx, [asRevert(entry)], currentAuditOrigin()));
    },

    /** Any number of entries (inserted in batches), e.g. bulk deletes and bulk email checks. */
    async recordMany(tx: TransactionClient, entries: AuditEntry[]): Promise<void> {
        if (entries.length === 0) return;
        if (bufferAuditEntries(tx, entries.map(asRevert), insertBuffered)) return;
        await insertRows(tx, await toRows(tx, entries.map(asRevert), currentAuditOrigin()));
    },

    /**
     * Direct write outside a transaction (the audit worker and the no-Redis fallback), at the entry's queued time when
     * it has one. `client`: tests only.
     */
    async write(entry: QueuedAuditEntry, client: TransactionClient = prisma as unknown as TransactionClient): Promise<void> {
        const { origin, at, ...rest } = entry;
        const rows = await toRows(client, [rest], origin ?? currentAuditOrigin());
        const createdAt = queuedAt(at);
        await insertRows(client, createdAt ? rows.map((row) => ({ ...row, createdAt })) : rows);
    },

    /** Fire-and-forget: never throws, so auditing can't break the action being audited. */
    async enqueue(entry: AuditEntry): Promise<void> {
        const queued: QueuedAuditEntry = { ...entry, origin: currentAuditOrigin(), at: new Date().toISOString() };
        try {
            const jobId = await tryEnqueue(auditQueue, entry.action, queued);
            if (!jobId) await auditService.write(queued);
        } catch (err) {
            logger.error({ err: (err as Error).message, entry: { ...entry, changes: undefined } }, 'Failed to record audit event');
        }
    },
};
