import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { noteRecordOpened } from '../modules/security-alerts/recordOpens.js';

/** Modules whose record views are kept: those a form's record pickers offer (CRM-496). */
export const RECENT_VIEW_MODULES = ['organizations', 'contacts', 'opportunities', 'products', 'referrals'] as const;
export type RecentViewModule = (typeof RECENT_VIEW_MODULES)[number];

export const isRecentViewModule = (value: string): value is RecentViewModule => (RECENT_VIEW_MODULES as readonly string[]).includes(value);

/**
 * Every module whose opened records are kept: the pickers' modules, and those only the Dashboard page's "Recently
 * opened" widget reads (CRM-598; no picker opens on them).
 */
export const OPENED_RECORD_MODULES = [...RECENT_VIEW_MODULES, 'leads', 'quotations', 'tickets', 'contracts'] as const;
export type OpenedRecordModule = (typeof OPENED_RECORD_MODULES)[number];

export const isOpenedRecordModule = (value: string): value is OpenedRecordModule => (OPENED_RECORD_MODULES as readonly string[]).includes(value);

/** Views kept per user per module (the newest). */
export const MAX_RECENT_VIEWS = 50;

/** Prisma's unique-constraint error: two views of the same new record at once (the other one wrote the row). */
const isUniqueClash = (err: unknown) => (err as { code?: string } | null)?.code === 'P2002';

/**
 * Per-user "recently viewed" records (table RecentView, CRM-496): a form's record picker opens on them, the
 * Organizations list's Recently Viewed pill and `isRecentlyViewed` flag read them, and so does the dashboard's
 * "Recently opened" widget (`latest`, CRM-598). Recorded when a record is opened (`GET /<module>/:id`) or picked in a
 * picker. Readers keep only live records the user may still open (list engine
 * `lookupRecent`), so a deleted or no longer visible record never shows. Never throws: a view that can't be written is
 * logged and the request goes on. A record opened also counts for the security alert "Many records opened"
 * (security-alerts/recordOpens.ts).
 */
export const recentViewsService = {
    async record(userId: number, module: OpenedRecordModule, recordId: string, how: 'opened' | 'picked' = 'opened'): Promise<void> {
        // A record picked in a form was only named, not opened.
        if (how === 'opened') void noteRecordOpened(userId, module, recordId);
        const key = { userId_module_recordId: { userId, module, recordId } };
        try {
            const updated = await prisma.recentView.updateMany({ where: { userId, module, recordId }, data: { viewedAt: new Date() } });
            if (updated.count > 0) return;
            await prisma.recentView.upsert({ where: key, create: { userId, module, recordId }, update: { viewedAt: new Date() } });
            // A new row: drop the ones past the newest MAX_RECENT_VIEWS.
            const stale = await prisma.recentView.findMany({
                where: { userId, module },
                orderBy: [{ viewedAt: 'desc' }, { id: 'desc' }],
                skip: MAX_RECENT_VIEWS,
                select: { id: true },
            });
            if (stale.length) await prisma.recentView.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
        } catch (err) {
            if (isUniqueClash(err)) return;
            logger.warn({ err: (err as Error).message, module }, 'Could not record recent view');
        }
    },

    /** Record ids, most recent first (at most `limit`, default every kept one). */
    async list(userId: number, module: OpenedRecordModule, limit = MAX_RECENT_VIEWS): Promise<string[]> {
        try {
            const rows = await prisma.recentView.findMany({
                where: { userId, module },
                orderBy: [{ viewedAt: 'desc' }, { id: 'desc' }],
                take: Math.min(Math.max(limit, 0), MAX_RECENT_VIEWS),
                select: { recordId: true },
            });
            return rows.map((r) => r.recordId);
        } catch (err) {
            logger.warn({ err: (err as Error).message, module }, 'Could not read recent views');
            return [];
        }
    },

    /** The user's last opened records of `modules` together, most recent first (at most `limit`). */
    async latest(userId: number, modules: readonly OpenedRecordModule[], limit: number): Promise<{ module: string; recordId: string; viewedAt: Date }[]> {
        try {
            return await prisma.recentView.findMany({
                where: { userId, module: { in: [...modules] } },
                orderBy: [{ viewedAt: 'desc' }, { id: 'desc' }],
                take: limit,
                select: { module: true, recordId: true, viewedAt: true },
            });
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Could not read recent views');
            return [];
        }
    },

    /** Forgets records for every user (deleted, merged away or purged). */
    async forget(module: OpenedRecordModule, recordIds: string[]): Promise<void> {
        if (recordIds.length === 0) return;
        try {
            // In chunks: SQL Server takes at most 2,100 parameters a statement.
            for (let i = 0; i < recordIds.length; i += 1000) {
                await prisma.recentView.deleteMany({ where: { module, recordId: { in: recordIds.slice(i, i + 1000) } } });
            }
        } catch (err) {
            logger.warn({ err: (err as Error).message, module }, 'Could not forget recent views');
        }
    },
};
