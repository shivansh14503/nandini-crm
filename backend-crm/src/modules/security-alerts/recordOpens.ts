import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import { fromDateOnly } from '../../utils/mappers.js';
import { addDays, zonedDayOf } from '../../utils/zonedTime.js';
import type { AlertRules } from './alertRules.setting.js';

/**
 * Which records a user opens in a day (CRM-712, table `RecordOpen`), so the security alert "Many records opened" can tell a
 * day that is far more than the person's usual one: somebody copying out customers one by one never exports or deletes
 * anything. Noted where a record is opened (`recentViews.service.ts`), each record once a day; the sweep
 * (securityAlert.sweep.ts) counts it. Nothing else reads it.
 */

/** The days before today that say what is usual. */
export const USUAL_DAYS = 14;
/** Known days needed to say it. */
export const USUAL_MIN_DAYS = 3;
export const OPENS_KEPT_DAYS = 30;
const PURGE_BATCH = 5_000;

/** Another request noted the same record at the same moment. */
const isDuplicate = (err: unknown) => /duplicate key|\b26(27|01)\b/i.test((err as Error)?.message ?? '');

/** Never throws. While an admin is signed in as somebody else, the admin opened it. */
export async function noteRecordOpened(userId: number, module: string, recordId: string, now = new Date()): Promise<void> {
    const day = fromDateOnly(zonedDayOf(now, ENV.BUSINESS_TIMEZONE));
    const who = currentAuditOrigin()?.impersonatorId ?? userId;
    try {
        await prisma.$executeRaw`
            INSERT INTO [dbo].[RecordOpen] ([day], [userId], [module], [recordId], [openedAt])
            SELECT ${day}, ${who}, ${module}, ${recordId}, ${now}
            WHERE NOT EXISTS (SELECT 1 FROM [dbo].[RecordOpen] WHERE [day] = ${day} AND [userId] = ${who} AND [module] = ${module} AND [recordId] = ${recordId})`;
    } catch (err) {
        if (!isDuplicate(err)) logger.warn({ err: (err as Error).message, module }, 'Could not note an opened record');
    }
}

/** Somebody who opened at least so many records today, with the days before. */
export interface OpensRow {
    userId: number;
    username: string;
    count: number | bigint;
    first: Date;
    last: Date;
    /** Records opened over the days before, and on how many of them any. */
    pastCount: number | bigint;
    pastDays: number | bigint;
}

export function recordOpensSql(day: string, atLeast: number): Prisma.Sql {
    const today = fromDateOnly(day);
    return Prisma.sql`
        SELECT t.[userId], u.[Username] AS [username], t.[count], t.[first], t.[last], p.[pastCount], p.[pastDays]
        FROM (
            SELECT o.[userId], COUNT(*) AS [count], MIN(o.[openedAt]) AS [first], MAX(o.[openedAt]) AS [last]
            FROM [dbo].[RecordOpen] o WHERE o.[day] = ${today}
            GROUP BY o.[userId] HAVING COUNT(*) >= ${atLeast}
        ) t
        JOIN [dbo].[Users] u ON u.[Id] = t.[userId]
        CROSS APPLY (
            SELECT COUNT(*) AS [pastCount], COUNT(DISTINCT o.[day]) AS [pastDays]
            FROM [dbo].[RecordOpen] o WHERE o.[userId] = t.[userId] AND o.[day] >= ${fromDateOnly(addDays(day, -USUAL_DAYS))} AND o.[day] < ${today}
        ) p`;
}

export const opensByModuleSql = (day: string, userId: number): Prisma.Sql =>
    Prisma.sql`SELECT o.[module], COUNT(*) AS [count] FROM [dbo].[RecordOpen] o WHERE o.[day] = ${fromDateOnly(day)} AND o.[userId] = ${userId} GROUP BY o.[module] ORDER BY COUNT(*) DESC`;

/** Records on a day they opened any; null with too few days known. */
export const usualOpens = (pastCount: number, pastDays: number): number | null => (pastDays >= USUAL_MIN_DAYS ? pastCount / pastDays : null);

/**
 * Whether `count` records in a day are far more than usual: at least the rule's number, and so many times the person's usual
 * day. Of somebody new nothing is usual yet, so the rule's number itself is taken for it.
 */
export function farMoreThanUsual(count: number, usual: number | null, rule: AlertRules['recordsOpened']): boolean {
    return count >= rule.records && count >= (usual ?? rule.records) * rule.timesUsual;
}

/** The nightly step (reminders.worker.ts). */
export async function deleteOldOpens(now = new Date()): Promise<number> {
    const before = fromDateOnly(addDays(zonedDayOf(now, ENV.BUSINESS_TIMEZONE), -OPENS_KEPT_DAYS));
    let deleted = 0;
    for (;;) {
        const count = await prisma.$executeRaw`DELETE TOP (${PURGE_BATCH}) FROM [dbo].[RecordOpen] WHERE [day] < ${before}`;
        deleted += count;
        if (count < PURGE_BATCH) return deleted;
    }
}
