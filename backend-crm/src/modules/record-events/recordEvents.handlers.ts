import type { RecordEventType } from './recordEvents.map.js';

/**
 * Consumers of record events (admin plan F-03). Each engine that reacts after a save (workflows, SLA timers,
 * approvals, webhooks, notifications) registers one handler at start-up. A handler must be idempotent: an event is
 * handed out again when a handler throws (with backoff, up to MAX_ATTEMPTS) or when its worker dies mid-batch.
 */

export interface RecordEvent {
    id: string;
    type: RecordEventType;
    module: string;
    entityType: string;
    entityId: string;
    auditAction: string;
    /** Field keys an update changed. */
    changedFields: string[];
    /** `{ field: { from, to } }` of an update (redacted like the audit log), else null. */
    changes: Record<string, { from: unknown; to: unknown }> | null;
    actor: string;
    source: string | null;
    requestId: string | null;
    createdAt: Date;
    attempts: number;
}

export interface RecordEventHandler {
    /** Shown in logs and the event's lastError ("workflows"). */
    name: string;
    /** Which events it wants; others are never passed to it. */
    accepts: (event: RecordEvent) => boolean;
    handle: (event: RecordEvent) => Promise<void>;
}

const handlers: RecordEventHandler[] = [];

export function registerRecordEventHandler(handler: RecordEventHandler): void {
    if (handlers.some((h) => h.name === handler.name)) throw new Error(`Record event handler "${handler.name}" is registered twice.`);
    handlers.push(handler);
}

export const recordEventHandlers = (): readonly RecordEventHandler[] => handlers;

/** Tests only. */
export function clearRecordEventHandlersForTests(): void {
    handlers.length = 0;
}
