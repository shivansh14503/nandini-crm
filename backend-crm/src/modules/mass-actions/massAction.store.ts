import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { runSerializable } from '../shared/transactions.js';
import { ACTIVE_STATUSES, LIST_SOURCE, type MassActionStore } from './massAction.runner.js';

const active = { status: { in: [...ACTIVE_STATUSES] } };

/**
 * The active runs a new run waits for: admin runs (Mass Update, leaver transfers) one at a time across the app; a
 * list's Bulk update (CRM-467) one at a time per user, beside them.
 */
const activeOfKind = (listUserId?: number) =>
    listUserId === undefined ? { ...active, source: { not: LIST_SOURCE } } : { ...active, source: LIST_SOURCE, requestedById: listUserId };

/** One active run at a time, across the app (queued or running). */
export const runningConflict = () =>
    new HttpError('Another mass update is still running. Wait for it to finish or cancel it.', 409, { code: 'MASS_ACTION_RUNNING' });

/** One bulk update of the user's own at a time. */
export const listRunningConflict = () =>
    new HttpError('Your previous bulk update is still running. Wait for it to finish or cancel it.', 409, { code: 'MASS_ACTION_RUNNING' });

/** The MassAction table. */
export const prismaMassActionStore: MassActionStore = {
    get: (id) => prisma.massAction.findUnique({ where: { id } }),

    list: (limit) => prisma.massAction.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit }),

    countActive: (scope) => prisma.massAction.count({ where: activeOfKind(scope?.listUserId) }),

    // Serializable: two admins (or one user's two tabs) starting at the same moment can't both pass the "nothing running" check.
    createExclusive: (data) =>
        runSerializable(async (tx) => {
            const list = data.source === LIST_SOURCE;
            if ((await tx.massAction.count({ where: activeOfKind(list ? data.requestedById : undefined) })) > 0) throw list ? listRunningConflict() : runningConflict();
            return tx.massAction.create({ data: { ...data, status: 'queued' } });
        }),

    async claim(id, now, staleBefore, token) {
        const claimed = await prisma.massAction.updateMany({
            where: {
                id,
                OR: [{ status: 'queued' }, { status: 'running', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }] }],
            },
            data: { status: 'running', heartbeatAt: now, claimToken: token },
        });
        if (claimed.count !== 1) return false;
        await prisma.massAction.updateMany({ where: { id, startedAt: null }, data: { startedAt: now } });
        return true;
    },

    // Only the runner holding the run (the token it claimed it with) writes to it.
    async progress(id, data, token) {
        const result = await prisma.massAction.updateMany({ where: { id, status: 'running', claimToken: token }, data });
        return result.count === 1;
    },

    async finish(id, data, token) {
        const result = await prisma.massAction.updateMany({ where: { id, status: 'running', claimToken: token }, data });
        return result.count === 1;
    },

    async cancelQueued(id, message, now) {
        const result = await prisma.massAction.updateMany({ where: { id, status: 'queued' }, data: { status: 'cancelled', message, finishedAt: now } });
        return result.count === 1;
    },

    async cancelStale(id, message, now, staleBefore) {
        const result = await prisma.massAction.updateMany({
            where: { id, status: 'running', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }] },
            data: { status: 'cancelled', cancelRequested: true, message, finishedAt: now },
        });
        return result.count === 1;
    },

    async requestCancel(id, message) {
        const result = await prisma.massAction.updateMany({ where: { id, status: 'running' }, data: { cancelRequested: true, message } });
        return result.count === 1;
    },

    undoRunsOf: (runIds) => (runIds.length ? prisma.massAction.findMany({ where: { undoOfId: { in: runIds } }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([])),

    latestForSubject: (userId) => prisma.massAction.findFirst({ where: { subjectUserId: userId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),

    async findStale(staleBefore) {
        const rows = await prisma.massAction.findMany({
            where: {
                OR: [
                    { status: 'queued', createdAt: { lt: staleBefore } },
                    { status: 'running', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }] },
                ],
            },
            select: { id: true },
            orderBy: { createdAt: 'asc' },
        });
        return rows.map((row) => row.id);
    },
};
