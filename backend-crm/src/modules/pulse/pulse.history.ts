import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { deletePlacesBefore } from './location/location.record.js';
import { loadPulse, TOTALS_KEPT_DAYS } from './pulse.setting.js';
import { spansOf } from './pulse.record.js';
import { totalsOf, type DayTotals } from './pulse.spans.js';

/**
 * Daily totals and how long things are kept (Pulse, CRM-686). A finished day's totals are worked out from its stretches
 * once: by the nightly job, or by the first screen that asks for a day the job missed (it needs Redis). The same job
 * deletes the stretches and the totals that are past their time, whether Pulse is on or not.
 */

/** SQL Server takes at most 2,100 parameters in a query, and a long delete locks the table. */
const PURGE_BATCH = 2_000;

/** Days (`YYYY-MM-DD`) from `from` up to yesterday that have stretches and no totals yet. */
async function daysWithoutTotals(from: string, today: string): Promise<{ userId: number; day: string }[]> {
    const rows = await prisma.$queryRaw<{ userId: number; day: Date }[]>`
        SELECT s.[userId], s.[day]
        FROM [dbo].[PulseSpan] s
        WHERE s.[day] >= ${from} AND s.[day] < ${today}
          AND NOT EXISTS (SELECT 1 FROM [dbo].[PulseDay] d WHERE d.[userId] = s.[userId] AND d.[day] = s.[day])
        GROUP BY s.[userId], s.[day]`;
    return rows.map((row) => ({ userId: row.userId, day: toDateOnly(row.day) }));
}

const toRow = (userId: number, day: string, { hours, modules, ...totals }: DayTotals): Prisma.PulseDayUncheckedCreateInput => ({
    userId,
    day: fromDateOnly(day),
    ...totals,
    hoursJson: JSON.stringify(hours),
    modulesJson: JSON.stringify(modules),
});

/** Writes the totals of every finished day from `from` on that has none yet. */
export async function writeTotals(from: string, today: string): Promise<number> {
    const missing = await daysWithoutTotals(from, today);
    const byDay = new Map<string, number[]>();
    for (const { userId, day } of missing) byDay.set(day, [...(byDay.get(day) ?? []), userId]);
    let count = 0;
    for (const [day, userIds] of byDay) {
        const spans = Map.groupBy(await spansOf(userIds, day), (span) => span.userId);
        for (const [userId, theirs] of spans) {
            const totals = totalsOf(theirs, ENV.BUSINESS_TIMEZONE);
            if (!totals) continue;
            try {
                await prisma.pulseDay.create({ data: toRow(userId, day, totals) });
                count += 1;
            } catch (err) {
                // Another process wrote the same day first.
                if (!isUniqueViolation(err)) throw err;
            }
        }
    }
    return count;
}

/** The oldest day whose totals are known to be written, and the day that was found out on: nothing is recorded for a day that is over. */
let written = { from: '', today: '' };

/** `writeTotals`, once a day in this process for the same days: looking for days without totals reads every stretch. */
async function ensureTotals(from: string, today: string): Promise<void> {
    if (written.today === today && written.from <= from) return;
    await writeTotals(from, today);
    written = { from, today };
}

const recordOf = (json: string): Record<string, number> => {
    try {
        return JSON.parse(json) as Record<string, number>;
    } catch {
        return {};
    }
};

/** The totals of `userIds` on each day from `from` to `to`, today's included as they stand now. Days with nothing recorded are left out. */
export async function totalsBetween(userIds: readonly number[], from: string, to: string, now = new Date()): Promise<(DayTotals & { userId: number; day: string })[]> {
    if (userIds.length === 0) return [];
    const today = zonedDayOf(now, ENV.BUSINESS_TIMEZONE);
    if (from < today) await ensureTotals(from, today);
    const [rows, spans] = await Promise.all([
        prisma.pulseDay.findMany({ where: { userId: { in: [...userIds] }, day: { gte: fromDateOnly(from), lte: fromDateOnly(to) } } }),
        from <= today && today <= to ? spansOf(userIds, today) : [],
    ]);
    const finished = rows.map(({ hoursJson, modulesJson, day, ...row }) => ({ ...row, day: toDateOnly(day), hours: recordOf(hoursJson), modules: recordOf(modulesJson) }));
    const current = [...Map.groupBy(spans, (span) => span.userId)].flatMap(([userId, theirs]) => {
        const totals = totalsOf(theirs, ENV.BUSINESS_TIMEZONE);
        return totals ? [{ ...totals, userId, day: today }] : [];
    });
    return [...finished.filter((row) => row.day !== today), ...current];
}

async function deleteSpansBefore(day: string): Promise<number> {
    let deleted = 0;
    for (;;) {
        const count = await prisma.$executeRaw`DELETE TOP (${PURGE_BATCH}) FROM [dbo].[PulseSpan] WHERE [day] < ${day}`;
        deleted += count;
        if (count < PURGE_BATCH) return deleted;
    }
}

/** The nightly step: yesterday's totals, then what is past its time. */
export async function runPulseNightly(now = new Date()): Promise<{ totals: number; spans: number; days: number; places: number }> {
    const { keep, location } = await loadPulse();
    const today = zonedDayOf(now, ENV.BUSINESS_TIMEZONE);
    const detailsFrom = addDays(today, -keep.detailDays);
    const totals = await writeTotals(detailsFrom, today);
    const spans = await deleteSpansBefore(detailsFrom);
    const { count: days } = await prisma.pulseDay.deleteMany({ where: { day: { lt: fromDateOnly(addDays(today, -Math.max(TOTALS_KEPT_DAYS, keep.detailDays))) } } });
    const places = await deletePlacesBefore(zonedStartOfDay(addDays(today, -location.keepDays), ENV.BUSINESS_TIMEZONE));
    if (totals || spans || days || places) logger.info({ totals, spans, days, places }, 'Pulse: daily totals written, old activity deleted');
    return { totals, spans, days, places };
}
