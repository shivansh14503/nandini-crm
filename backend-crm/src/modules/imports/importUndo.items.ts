import type { ImportRun } from '../../generated/prisma/client.js';
import type { AuditOrigin } from '../../services/auditContext.js';
import { RECORD_ENTITY_TYPES } from '../audit/auditUndo.js';

/**
 * "Undo this import" (DAT-04 PR D, Jira CRM-261; system-design §5.11): the pure parts. What an import touched is read
 * back from the audit log (`requestId` = the import id, kept forever); this file turns those entries into the frozen
 * item list the runner works through, and holds the refusal rules, counts and details shared by the plan, the runner
 * and the audit log's "Undo import" button. Unit tested in importUndo.plan.test.ts / importUndo.runner.test.ts.
 */

/** An import can be undone for this many days after it finished (owner decision D12). */
export const IMPORT_UNDO_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
/** Items the runner does between progress writes / cancel checks. */
export const IMPORT_UNDO_CHUNK = 25;
/** At most this many items are listed in `undoDetailsJson`; the counts cover all of them. */
export const IMPORT_UNDO_DETAILS_MAX = 500;
/** A queued / running undo silent this long is taken over (resume sweep, a new POST). */
export const IMPORT_UNDO_STALE_MS = 2 * 60_000;
/** Heartbeat of a running undo. */
export const IMPORT_UNDO_HEARTBEAT_MS = 15_000;

export const IMPORT_UNDO_STATUSES = ['queued', 'running', 'undone', 'partly_undone', 'undo_failed'] as const;
export type ImportUndoStatus = (typeof IMPORT_UNDO_STATUSES)[number];
export const ACTIVE_UNDO_STATUSES = ['queued', 'running'] as const;
/** Undo states a new POST starts again from a fresh plan (items re-frozen; already-done items come back `already`). */
export const RESTARTABLE_UNDO_STATUSES = ['partly_undone', 'undo_failed'] as const;

/** Audit actions whose entries an undo puts back (field changes of a record the import didn't create). */
export const REVERT_ACTIONS: ReadonlySet<string> = new Set(['UPDATE', 'STATUS_CHANGE', 'FOLLOW_UP']);

/** An audit entry of the import, as the item builder reads it. */
export interface UndoAuditEntry {
    id: bigint;
    action: string;
    entityType: string;
    entityId: string;
    entityCode: string | null;
    entityLabel: string | null;
}

/** A frozen item: `u:<auditId>` (put back an update) or `c:<recordId>:<createAuditId>` (delete a created record). */
export type UndoItem = { kind: 'u'; auditId: string } | { kind: 'c'; recordId: string; auditId: string };

export const revertItem = (auditId: bigint | string): string => `u:${String(auditId)}`;
export const deleteItem = (recordId: string, createAuditId: bigint | string): string => `c:${recordId}:${String(createAuditId)}`;

export function parseUndoItem(item: string): UndoItem | null {
    const [kind, a, b] = item.split(':');
    if (kind === 'u' && a && /^\d+$/.test(a)) return { kind: 'u', auditId: a };
    if (kind === 'c' && a && b && /^\d+$/.test(b)) return { kind: 'c', recordId: a, auditId: b };
    return null;
}

/** The item as named in `undoDetailsJson` (and docs/api-plan.md): `u:<auditId>` or `c:<recordId>`. */
export function detailKey(item: string): string {
    const parsed = parseUndoItem(item);
    if (!parsed) return item;
    return parsed.kind === 'u' ? `u:${parsed.auditId}` : `c:${parsed.recordId}`;
}

export interface UndoItems {
    /** Updates of records the import didn't create, newest first (audit id descending). */
    reverts: UndoAuditEntry[];
    /** The CREATE entries of the import's own module (one per created record). */
    deletes: UndoAuditEntry[];
    /** Other records the import created (follow-up activities of created leads / opportunities): not items. */
    sideCreates: UndoAuditEntry[];
    /** The frozen list: every revert, then every delete. */
    items: string[];
}

/**
 * Splits an import's audit entries (§5.1) into the undo's items. `mainEntityType`: the audit entity type of the
 * import's module (`Lead` for a leads import). Entries other than CRM record changes are ignored (the `Import` summary,
 * DELETE / REVERT entries of an earlier undo run under another request id never come here).
 */
export function buildUndoItems(entries: readonly UndoAuditEntry[], mainEntityType: string): UndoItems {
    const created = new Set<string>();
    for (const e of entries) if (e.action === 'CREATE') created.add(`${e.entityType}:${e.entityId}`);
    const reverts: UndoAuditEntry[] = [];
    const deletes: UndoAuditEntry[] = [];
    const sideCreates: UndoAuditEntry[] = [];
    const seenDeletes = new Set<string>();
    for (const e of entries) {
        if (!RECORD_ENTITY_TYPES.has(e.entityType)) continue;
        if (e.action === 'CREATE') {
            if (e.entityType !== mainEntityType) sideCreates.push(e);
            else if (!seenDeletes.has(e.entityId)) {
                seenDeletes.add(e.entityId);
                deletes.push(e);
            }
            continue;
        }
        if (REVERT_ACTIONS.has(e.action) && !created.has(`${e.entityType}:${e.entityId}`)) reverts.push(e);
    }
    reverts.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    deletes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return {
        reverts,
        deletes,
        sideCreates,
        items: [...reverts.map((e) => revertItem(e.id)), ...deletes.map((e) => deleteItem(e.entityId, e.id))],
    };
}

/** "LD-0012 · Asha Rao", from the audit entry's code and name at the time. */
export function entryLabel(entry: Pick<UndoAuditEntry, 'entityCode' | 'entityLabel' | 'entityId'>): string {
    const parts = [entry.entityCode, entry.entityLabel].filter((p): p is string => Boolean(p && p.trim()));
    return parts.length ? parts.join(' · ') : entry.entityId;
}

// ── Refusals ────────────────────────────────────────────────────────────────

type UndoRun = Pick<ImportRun, 'entity' | 'status' | 'createdAt' | 'finishedAt' | 'undoStatus' | 'undoHeartbeatAt' | 'undoRequestedAt'>;

export interface UndoRefusal {
    code: string;
    message: string;
}

/** The day an import stops being undoable: `finishedAt` (or, for a run that never finished, `createdAt`) + 30 days. */
export function undoExpiresAt(run: Pick<ImportRun, 'createdAt' | 'finishedAt'>): Date {
    return new Date((run.finishedAt ?? run.createdAt).getTime() + IMPORT_UNDO_DAYS * DAY_MS);
}

/**
 * A queued / running undo nobody works on any more: a claimed one whose heartbeat is old, or one never claimed whose
 * request is old while no other undo is running (`queueBusy`: another undo has a fresh heartbeat, so this one may just
 * be waiting its turn in the concurrency-1 queue).
 */
export function undoIsStale(run: Pick<ImportRun, 'undoHeartbeatAt' | 'undoRequestedAt'>, now: Date, queueBusy = false): boolean {
    if (run.undoHeartbeatAt) return now.getTime() - run.undoHeartbeatAt.getTime() > IMPORT_UNDO_STALE_MS;
    if (queueBusy) return false;
    return !run.undoRequestedAt || now.getTime() - run.undoRequestedAt.getTime() > IMPORT_UNDO_STALE_MS;
}

const isActiveUndo = (status: string | null) => status === 'queued' || status === 'running';

/**
 * Why the run can't be undone now, from its state alone (the plan adds "nothing to undo" and the permission checks):
 * user imports, an import still running, an undo in progress (unless stale: then it is resumed), already undone,
 * older than 30 days. A stale queued / running undo is not refused (it is resumed, whatever its age).
 */
export function undoRefusal(run: UndoRun, now: Date, queueBusy = false): UndoRefusal | null {
    if (run.entity === 'users') {
        return { code: 'IMPORT_UNDO_NOT_SUPPORTED', message: 'A user import can’t be undone: deactivate the users in Admin › Users instead.' };
    }
    if (run.status === 'queued' || run.status === 'running') {
        return { code: 'IMPORT_STILL_RUNNING', message: 'This import is still running. Wait for it to finish (or cancel it) before undoing it.' };
    }
    if (isActiveUndo(run.undoStatus)) {
        if (!undoIsStale(run, now, queueBusy)) return { code: 'IMPORT_UNDO_RUNNING', message: 'This import is already being undone.' };
        return null;
    }
    if (run.undoStatus === 'undone') return { code: 'IMPORT_ALREADY_UNDONE', message: 'This import was already undone.' };
    const expires = undoExpiresAt(run);
    if (now.getTime() > expires.getTime()) {
        return { code: 'IMPORT_UNDO_EXPIRED', message: `Imports can be undone for ${IMPORT_UNDO_DAYS} days after they finish. This one could be undone until ${expires.toISOString().slice(0, 10)}.` };
    }
    return null;
}

/**
 * What Admin › Audit Log offers on an `IMPORT` entry (the "Undo import" button): the state checks only; the plan
 * (GET /api/admin/imports/:id/undo) does the rest. `run` null: no ImportRun (an import from before Import history).
 */
export function importUndoAvailability(importId: string, run: UndoRun | null, now: Date, queueBusy = false): { importId: string; available: boolean; reason?: string } {
    if (!run) return { importId, available: false, reason: 'This import was made before Import history existed, so it can’t be undone.' };
    const refusal = undoRefusal(run, now, queueBusy);
    if (refusal) return { importId, available: false, reason: refusal.message };
    return { importId, available: true };
}

// ── Counts and details ──────────────────────────────────────────────────────

/** What became of each item. `partial`: some fields went back, others changed since were kept. */
export type UndoOutcome = 'deleted' | 'reverted' | 'partial' | 'kept' | 'already' | 'failed';
export type UndoCounts = Record<UndoOutcome, number>;

export const emptyUndoCounts = (): UndoCounts => ({ deleted: 0, reverted: 0, partial: 0, kept: 0, already: 0, failed: 0 });

export function parseUndoCounts(json: string | null): UndoCounts {
    const counts = emptyUndoCounts();
    if (!json) return counts;
    try {
        const parsed = JSON.parse(json) as Partial<UndoCounts>;
        for (const key of Object.keys(counts) as UndoOutcome[]) if (typeof parsed[key] === 'number') counts[key] = parsed[key]!;
    } catch {
        /* unreadable: start from zero */
    }
    return counts;
}

export interface UndoDetail {
    item: string;
    label: string | null;
    outcome: UndoOutcome;
    reason: string | null;
}

/** Outcomes worth keeping when the details are full: what an admin has to look at. */
const NOTABLE: ReadonlySet<UndoOutcome> = new Set(['kept', 'partial', 'failed']);

/**
 * Adds a detail, at most IMPORT_UNDO_DETAILS_MAX: once full, a kept / partial / failed item takes the place of the
 * oldest routine one (deleted, reverted, already), so the list always shows what still needs a look.
 */
export function addUndoDetail(details: UndoDetail[], detail: UndoDetail): void {
    if (details.length < IMPORT_UNDO_DETAILS_MAX) {
        details.push(detail);
        return;
    }
    if (!NOTABLE.has(detail.outcome)) return;
    const routine = details.findIndex((d) => !NOTABLE.has(d.outcome));
    if (routine < 0) return;
    details.splice(routine, 1);
    details.push(detail);
}

export function parseUndoDetails(json: string | null): UndoDetail[] {
    if (!json) return [];
    try {
        const parsed = JSON.parse(json) as unknown;
        return Array.isArray(parsed) ? (parsed as UndoDetail[]) : [];
    } catch {
        return [];
    }
}

/** `undone` when nothing was kept, left partly done or failed; else `partly_undone`. */
export function finalUndoStatus(counts: UndoCounts): 'undone' | 'partly_undone' {
    return counts.kept + counts.partial + counts.failed > 0 ? 'partly_undone' : 'undone';
}

/** The undo's options (`undoOptionsJson`): `deleteChanged`, and `cancel` once Cancel was asked for while it ran. */
export interface UndoOptions {
    deleteChanged?: boolean;
    cancel?: boolean;
    /**
     * Who pressed Cancel on the running undo, and the parts of their request's audit origin the summary entry carries
     * (the column is NVARCHAR(500): no user agent, page or route), so the cancelled summary entry is theirs.
     */
    cancelledBy?: string;
    cancelledById?: number;
    cancelOrigin?: CancelOrigin;
}

/** The canceller's origin kept in the options (`cancelOriginOf`). */
export type CancelOrigin = Pick<AuditOrigin, 'actorId' | 'actorRole' | 'sessionId' | 'ipAddress' | 'impersonatorId' | 'impersonatedBy'>;

/** The canceller's origin, trimmed to what the options column holds: who, the session, the IP and any "Sign in as" admin. */
export function cancelOriginOf(origin: AuditOrigin | undefined, admin: { id: number; role: string }): CancelOrigin {
    return {
        actorId: admin.id,
        actorRole: admin.role,
        ...(origin?.sessionId ? { sessionId: origin.sessionId.slice(0, 64) } : {}),
        ...(origin?.ipAddress ? { ipAddress: origin.ipAddress.slice(0, 45) } : {}),
        ...(origin?.impersonatorId !== undefined ? { impersonatorId: origin.impersonatorId, impersonatedBy: origin.impersonatedBy } : {}),
    };
}

export function parseUndoOptions(json: string | null): UndoOptions {
    if (!json) return {};
    try {
        const parsed = JSON.parse(json) as UndoOptions;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}
