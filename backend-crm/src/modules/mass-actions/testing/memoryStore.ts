import { randomUUID } from 'node:crypto';
import type { MassAction } from '../../../generated/prisma/client.js';
import { ACTIVE_STATUSES, LIST_SOURCE, type MassActionStore, type MassRunStatus } from '../massAction.runner.js';
import { listRunningConflict, runningConflict } from '../massAction.store.js';

/** In-memory MassActionStore with the Prisma store's semantics, for the mass update tests. */
export function memoryStore(initial: Partial<MassAction>[] = []) {
    const rows = new Map<string, MassAction>();
    const put = (row: Partial<MassAction>): MassAction => {
        const full: MassAction = {
            id: row.id ?? randomUUID(),
            module: 'leads',
            action: 'transfer',
            criteriaJson: '{"conditions":{}}',
            paramsJson: '{}',
            summary: '',
            idsJson: '[]',
            status: 'queued',
            total: 0,
            processed: 0,
            succeeded: 0,
            skipped: 0,
            failed: 0,
            detailsJson: '[]',
            message: null,
            cancelRequested: false,
            originJson: null,
            requestedById: 1,
            requestedBy: 'admin',
            createdAt: new Date(),
            startedAt: null,
            finishedAt: null,
            heartbeatAt: null,
            claimToken: null,
            subjectUserId: null,
            moduleCountsJson: null,
            source: 'admin',
            undoOfId: null,
            ...row,
        } as MassAction;
        rows.set(full.id, full);
        return full;
    };
    initial.forEach(put);
    const isActive = (row: MassAction) => (ACTIVE_STATUSES as readonly string[]).includes(row.status);
    // Admin runs one at a time across the app; list runs (CRM-467) one at a time per user.
    const activeOfKind = (listUserId?: number) => (row: MassAction) =>
        isActive(row) && (listUserId === undefined ? row.source !== LIST_SOURCE : row.source === LIST_SOURCE && row.requestedById === listUserId);
    const isStale = (row: MassAction, staleBefore: Date) => !row.heartbeatAt || row.heartbeatAt < staleBefore;
    const holds = (row: MassAction, token: string) => row.status === 'running' && row.claimToken === token;
    const patch = (id: string, when: (row: MassAction) => boolean, data: Partial<MassAction>) => {
        const row = rows.get(id);
        if (!row || !when(row)) return false;
        rows.set(id, { ...row, ...data });
        return true;
    };

    const store: MassActionStore & { rows: Map<string, MassAction>; put: typeof put } = {
        rows,
        put,
        get: async (id) => (rows.has(id) ? { ...rows.get(id)! } : null),
        list: async (limit) => [...rows.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit),
        countActive: async (scope) => [...rows.values()].filter(activeOfKind(scope?.listUserId)).length,
        createExclusive: async (data) => {
            const list = data.source === LIST_SOURCE;
            if ([...rows.values()].some(activeOfKind(list ? data.requestedById : undefined))) throw list ? listRunningConflict() : runningConflict();
            return put({ ...data, status: 'queued' });
        },
        claim: async (id, now, staleBefore, token) => {
            const ok = patch(
                id,
                (r) => r.status === 'queued' || (r.status === 'running' && isStale(r, staleBefore)),
                { status: 'running', heartbeatAt: now, claimToken: token },
            );
            if (ok) patch(id, (r) => !r.startedAt, { startedAt: now });
            return ok;
        },
        progress: async (id, data, token) => patch(id, (r) => holds(r, token), data),
        finish: async (id, data, token) => patch(id, (r) => holds(r, token), data),
        cancelQueued: async (id, message, now) => patch(id, (r) => r.status === 'queued', { status: 'cancelled' as MassRunStatus, message, finishedAt: now }),
        cancelStale: async (id, message, now, staleBefore) =>
            patch(id, (r) => r.status === 'running' && isStale(r, staleBefore), { status: 'cancelled' as MassRunStatus, cancelRequested: true, message, finishedAt: now }),
        requestCancel: async (id, message) => patch(id, (r) => r.status === 'running', { cancelRequested: true, message }),
        undoRunsOf: async (runIds) => [...rows.values()].filter((r) => r.undoOfId !== null && runIds.includes(r.undoOfId)),
        latestForSubject: async (userId) =>
            [...rows.values()].filter((r) => r.subjectUserId === userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null,
        findStale: async (staleBefore) =>
            [...rows.values()]
                .filter((r) => (r.status === 'queued' && r.createdAt < staleBefore) || (r.status === 'running' && isStale(r, staleBefore)))
                .map((r) => r.id),
    };
    return store;
}
