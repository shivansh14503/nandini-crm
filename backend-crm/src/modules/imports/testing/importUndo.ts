import { currentAuditOrigin } from '../../../services/auditContext.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import type { RevertResult } from '../../audit/auditActions.service.js';
import type { UndoFieldPlan } from '../../audit/auditUndo.js';
import type { BulkDeleteResult } from '../../shared/transactions.js';
import type { ImportRunRow } from '../importRun.store.js';
import type { UndoAuditEntry } from '../importUndo.items.js';
import type { RecordState, UndoReader } from '../importUndo.plan.js';
import type { UndoRunnerDeps } from '../importUndo.runner.js';
import { setup } from './importRuns.js';

/**
 * DAT-04 PR D test fixtures: roles for the undo's permission checks, an in-memory audit log / record table behind the
 * `UndoReader`, and runner deps whose writes (reverts, deletes) change that table, so a test can move things between
 * the plan and the run.
 */

/** Data area with every Leads / Opportunities right. */
export const UNDO_ADMIN = { id: 20, username: 'meera', role: 'Undo Admin' } as AuthUser;
/** Data area, Leads view / edit only (no Delete). */
export const NO_DELETE_ADMIN = { id: 21, username: 'kiran', role: 'No Delete' } as AuthUser;
/** Data area; Leads Delete only on their own records. */
export const OWN_DELETE_ADMIN = { id: 22, username: 'sam', role: 'Own Delete' } as AuthUser;
/** No Data area any more. */
export const EX_ADMIN = { id: 23, username: 'old', role: 'Sales Only' } as AuthUser;
/** The importer of `finishedRun` (id 7): no admin panel, Leads full rights (CRM-475: undoes their own import). */
export const IMPORTER = { id: 7, username: 'asha', role: 'Sales Only' } as AuthUser;
/** Data area; Leads view / delete but no Edit. */
export const NO_EDIT_ADMIN = { id: 24, username: 'nina', role: 'No Edit' } as AuthUser;

const ALL = { view: 'all', create: 'all', edit: 'all', delete: 'all', import: 'all' };
export const UNDO_ROLES = [
    { name: 'Undo Admin', adminPanel: true, adminAreas: ['data'], permissions: { leads: ALL, opportunities: ALL, contacts: ALL, activities: ALL } },
    { name: 'No Delete', adminPanel: true, adminAreas: ['data'], permissions: { leads: { view: 'all', edit: 'all', delete: 'none' } } },
    { name: 'Own Delete', adminPanel: true, adminAreas: ['data'], permissions: { leads: { view: 'all', edit: 'all', delete: 'own' } } },
    { name: 'Sales Only', adminPanel: false, permissions: { leads: ALL } },
    { name: 'No Edit', adminPanel: true, adminAreas: ['data'], permissions: { leads: { view: 'all', edit: 'none', delete: 'all' } } },
];

export const T0 = new Date('2026-12-01T09:00:00.000Z');
export const NOW = new Date('2026-12-05T10:00:00.000Z');

/** One audit entry of the import (or of a later request). */
export interface FakeEntry extends UndoAuditEntry {
    requestId: string;
    module: string;
    route: string | null;
    changesJson: string | null;
}

export const entry = (id: number, action: string, entityType: string, entityId: string, over: Partial<FakeEntry> = {}): FakeEntry => ({
    id: BigInt(id),
    action,
    entityType,
    entityId,
    entityCode: null,
    entityLabel: entityId.toUpperCase(),
    requestId: 'imp-1',
    module: entityType === 'Lead' ? 'leads' : entityType === 'Opportunity' ? 'opportunities' : entityType === 'Contact' ? 'contacts' : 'activities',
    route: null,
    changesJson: null,
    ...over,
});

const live = (id: string, over: Partial<RecordState> = {}): RecordState => ({ id, isDeleted: false, mergedIntoId: null, converted: false, assignedTo: 'asha', createdBy: 'asha', ...over });

/** A world the reader reads and the runner's writes change. */
export function world() {
    const audit: FakeEntry[] = [];
    const reversals = new Set<string>();
    const states = new Map<string, RecordState>();
    /** DTOs of records updated by the import (for the reverts). */
    const records = new Map<string, Record<string, unknown>>();
    const survivors = new Set<string>();
    const links = new Map<string, string>();
    const followUps: { id: string; relatedId: string | null; open: boolean }[] = [];
    /** Record ids another request changed after the import. */
    const changed = new Set<string>();
    const calls: string[] = [];
    /** When the fake writes happen (REVERT / DELETE entries' `createdAt`). */
    const clock = { now: NOW };
    /** The request id and time of each REVERT / DELETE the fake writes (audit id / record id →). */
    const reversalInfo = new Map<string, { requestId: string | null; createdAt: Date }>();
    const deleteInfo = new Map<string, { requestId: string | null; createdAt: Date }>();
    /** Contacts: organization of each, and the primary ones (a revert making one primary demotes the rest, like contact.service). */
    const contactOrg = new Map<string, string>();
    const primary = new Set<string>();
    const written = () => ({ requestId: currentAuditOrigin()?.requestId ?? null, createdAt: clock.now });

    const reader: UndoReader = {
        async entries(importId) {
            return audit.filter((e) => e.requestId === importId && ['CREATE', 'UPDATE', 'STATUS_CHANGE', 'FOLLOW_UP'].includes(e.action));
        },
        async entry(auditId) {
            return audit.find((e) => String(e.id) === auditId) ?? null;
        },
        async reversed(ids) {
            return new Set(ids.map(String).filter((id) => reversals.has(id)));
        },
        async states(_module, ids) {
            return new Map(ids.filter((id) => states.has(id)).map((id) => [id, states.get(id)!]));
        },
        async mergeSurvivors(_module, ids) {
            return new Set(ids.filter((id) => survivors.has(id)));
        },
        async changedSince(_entityType, creates) {
            return new Set(creates.map((c) => c.id).filter((id) => changed.has(id)));
        },
        async linkedSince(_module, ids) {
            return new Map(ids.filter((id) => links.has(id)).map((id) => [id, links.get(id)!]));
        },
        async followUps(ids) {
            return followUps.filter((f) => ids.includes(f.id));
        },
        async record(entityType, id, user) {
            if (user.role === 'Sales Only') throw HttpError.forbidden('no');
            const dto = records.get(`${entityType}:${id}`);
            return dto ? { ...dto } : null;
        },
        async reversal(auditId) {
            return reversalInfo.get(auditId) ?? (reversals.has(auditId) ? { requestId: 'earlier', createdAt: new Date(0) } : null);
        },
        async lastDelete(_entityType, id) {
            return deleteInfo.get(id) ?? null;
        },
        async otherPrimaries(contactId) {
            const org = contactOrg.get(contactId);
            if (!org) return [];
            return [...contactOrg].filter(([id, o]) => o === org && id !== contactId && primary.has(id) && !states.get(id)?.isDeleted).map(([id]) => id);
        },
    };

    /** A revert that reads the entry's diff and the record now, like `revertEntry` (ready = still holds `to`). */
    const revert = async (row: { id: bigint; entityType: string; entityId: string; changesJson: string | null }): Promise<RevertResult> => {
        calls.push(`revert:${row.id}`);
        if (reversals.has(String(row.id))) throw new HttpError('This change was already undone', 409, { code: 'ALREADY_REVERSED' });
        const record = records.get(`${row.entityType}:${row.entityId}`);
        if (!record) throw HttpError.notFound('Record not found');
        const diff = JSON.parse(row.changesJson ?? '{}') as Record<string, { from: unknown; to: unknown }>;
        const plans: UndoFieldPlan[] = Object.entries(diff).map(([key, { from, to }]) => ({
            key,
            from,
            to,
            current: record[key],
            status: record[key] === to ? 'ready' : record[key] === from ? 'already' : 'conflict',
        }));
        const ready = plans.filter((p) => p.status === 'ready');
        for (const p of ready) record[p.key] = p.from;
        if (ready.length) {
            reversals.add(String(row.id));
            reversalInfo.set(String(row.id), written());
        }
        if (ready.some((p) => p.key === 'isPrimaryContact' && p.from === true)) {
            const org = contactOrg.get(row.entityId);
            for (const [id, o] of contactOrg) if (o === org && id !== row.entityId) primary.delete(id);
            primary.add(row.entityId);
        }
        return { chosen: plans, ready, conflicts: plans.filter((p) => p.status === 'conflict'), blocked: [], undone: ready, notReverted: [] };
    };

    const remove = async (_module: string, id: string): Promise<BulkDeleteResult> => {
        calls.push(`delete:${id}`);
        const state = states.get(id);
        if (!state || state.isDeleted) return { deleted: 0, ids: [], notFound: [id] } as BulkDeleteResult;
        state.isDeleted = true;
        deleteInfo.set(id, written());
        return { deleted: 1, ids: [id], notFound: [] } as BulkDeleteResult;
    };

    return { audit, reversals, states, records, survivors, links, followUps, changed, calls, clock, contactOrg, primary, reader, revert, remove, live };
}

/** A finished leads import `imp-1` on an in-memory ImportRun table. */
export async function finishedRun(over: Partial<ImportRunRow> = {}) {
    const env = setup();
    env.clock.now = T0;
    await env.store.create({ id: 'imp-1', entity: 'leads', fileName: 'leads.xlsx', total: 3, user: { id: 7, username: 'asha' } }, 'completed', {
        finishedAt: T0,
        startedAt: T0,
        ...over,
    });
    env.clock.now = NOW;
    return env;
}

/** Runner deps over a world and a store. */
export function runnerDeps(w: ReturnType<typeof world>, store: UndoRunnerDeps['store'], admin: AuthUser = UNDO_ADMIN, over: Partial<UndoRunnerDeps> = {}) {
    const audits: { action: string; changes: unknown; changedBy: string }[] = [];
    const invalidated: string[] = [];
    const deps: UndoRunnerDeps = {
        store,
        reader: w.reader,
        loadActor: async () => ({ id: admin.id, username: admin.username, role: admin.role, isActive: true }),
        loadRoles: async () => true,
        revert: (row) => w.revert(row),
        remove: (module, id) => w.remove(module, id),
        labels: async () => (_module, key) => key.charAt(0).toUpperCase() + key.slice(1),
        audit: async (e) => {
            audits.push({ action: e.action, changes: e.changes, changedBy: e.changedBy });
        },
        invalidate: async (module) => {
            invalidated.push(module);
        },
        now: () => NOW,
        ...over,
    };
    return { deps, audits, invalidated };
}

export { live };
