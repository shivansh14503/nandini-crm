import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Which audit rows are record events (admin plan F-03), and the event row each becomes. Pure: unit tested in
 * recordEvents.map.test.ts. Called from audit.service `insertRows`, so every path that audits a CRM record change
 * (single saves, bulk saves, buffered import chunks, undo) writes its event in the same transaction.
 */

/** `merged`: a lead / contact / organization merged into another of its module (DAT-02; never `deleted`). */
export const RECORD_EVENT_TYPES = ['created', 'updated', 'deleted', 'restored', 'converted', 'merged'] as const;
export type RecordEventType = (typeof RECORD_EVENT_TYPES)[number];

/** CRM records: the entities rule engines act on. Admin settings, users, imports and sign-ins are not record events. */
export const RECORD_EVENT_ENTITIES: ReadonlySet<string> = new Set([
    'Organization',
    'Contact',
    'Lead',
    'Opportunity',
    'SubOpportunity',
    'Quotation',
    'Product',
    'Ticket',
    'Contract',
    'DevelopmentProject',
    'Activity',
    'Referral',
]);

/**
 * The module an event names when it isn't the audit row's: a sub-opportunity's audit rows sit under Opportunities (its
 * trail is read with the deal's), but rules on it are rules on sub-opportunities (CRM-640).
 */
const EVENT_MODULE_BY_ENTITY: Readonly<Record<string, string>> = { SubOpportunity: 'sub-opportunities' };

/**
 * Audit action → event type. Status changes, follow-ups and undo are updates of the record (their changed fields say
 * what moved); email checks, RSVPs and sent invitations are not changes a rule reacts to.
 */
const EVENT_TYPE_BY_ACTION: Readonly<Record<string, RecordEventType>> = {
    CREATE: 'created',
    UPDATE: 'updated',
    STATUS_CHANGE: 'updated',
    FOLLOW_UP: 'updated',
    REVERT: 'updated',
    DELETE: 'deleted',
    RESTORE: 'restored',
    CONVERT: 'converted',
    // Record merge (DAT-02): the survivor's field changes are an update; the loser is merged, not deleted. The undo
    // writes REVERT (updated) and RESTORE (restored).
    MERGE: 'updated',
    MERGED_INTO: 'merged',
};

/** The parts of an audit row the event needs (AuditLogCreateManyInput). */
export type AuditRowLike = Pick<
    Prisma.AuditLogCreateManyInput,
    'category' | 'action' | 'module' | 'entityType' | 'entityId' | 'changedFields' | 'changesJson' | 'changedBy' | 'source' | 'requestId'
>;

export function recordEventTypeOf(row: Pick<AuditRowLike, 'category' | 'action' | 'entityType'>): RecordEventType | undefined {
    if (row.category !== 'DATA' || !RECORD_EVENT_ENTITIES.has(row.entityType)) return undefined;
    return EVENT_TYPE_BY_ACTION[row.action];
}

/** The event rows for a batch of audit rows (in order); rows that aren't record events are skipped. */
export function recordEventsFromAuditRows(rows: readonly AuditRowLike[]): Prisma.RecordEventCreateManyInput[] {
    const events: Prisma.RecordEventCreateManyInput[] = [];
    for (const row of rows) {
        const type = recordEventTypeOf(row);
        if (!type) continue;
        const isUpdate = type === 'updated';
        events.push({
            type,
            module: EVENT_MODULE_BY_ENTITY[row.entityType] ?? row.module,
            entityType: row.entityType,
            entityId: row.entityId,
            auditAction: row.action,
            changedFields: isUpdate ? (row.changedFields ?? null) : null,
            changesJson: isUpdate ? (row.changesJson ?? null) : null,
            actor: row.changedBy,
            source: row.source ?? null,
            requestId: row.requestId ?? null,
        });
    }
    return events;
}
