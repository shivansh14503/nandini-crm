import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { runSerializable } from '../shared/transactions.js';
import { ACTIVE_STATUSES, type MassActionStore } from './massAction.runner.js';

const active = { status: { in: [...ACTIVE_STATUSES] } };

/** One active run at a time, across the app (queued or running). */
export const runningConflict = () =>
    new HttpError('Another mass update is still running. Wait for it to finish or cancel it.', 409, { code: 'MASS_ACTION_RUNNING' });

/** The MassAction table. */
export const prismaMassActionStore: MassActionStore = {
    get: (id) => prisma.massAction.findUnique({ where: { id } }),

    list: (limit) => prisma.massAction.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit }),

    countActive: () => prisma.massAction.count({ where: active }),

    // Serializable: two admins starting at the same moment can't both pass the "nothing running" check.
    createExclusive: (data) =>
        runSerializable(async (tx) => {
            if ((await tx.massAction.count({ where: active })) > 0) throw runningConflict();
            return tx.massAction.create({ data: { ...data, status: 'queued' } });
        }),

    async claim(id, now, staleBefore) {
        const claimed = await prisma.massAction.updateMany({
            where: {
                id,
                OR: [{ status: 'queued' }, { status: 'running', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }] }],
            },
            data: { status: 'running', heartbeatAt: now },
        });
        if (claimed.count !== 1) return false;
        await prisma.massAction.updateMany({ where: { id, startedAt: null }, data: { startedAt: now } });
        return true;
    },

    async progress(id, data) {
        await prisma.massAction.updateMany({ where: { id, status: 'running' }, data });
    },

    async finish(id, data) {
        await prisma.massAction.updateMany({ where: { id, status: 'running' }, data });
    },

    async cancelQueued(id, message, now) {
        const result = await prisma.massAction.updateMany({ where: { id, status: 'queued' }, data: { status: 'cancelled', message, finishedAt: now } });
        return result.count === 1;
    },

    async requestCancel(id, message) {
        const result = await prisma.massAction.updateMany({ where: { id, status: 'running' }, data: { cancelRequested: true, message } });
        return result.count === 1;
    },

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
