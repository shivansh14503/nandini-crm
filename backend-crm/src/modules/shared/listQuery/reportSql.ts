import { Prisma } from '../../../generated/prisma/client.js';
import { instantToZonedWallClock } from '../../../utils/zonedTime.js';

/**
 * SQL pieces of the report builder's summary reports (RPT-02, Jira CRM-314): a date field as a period key (day, week,
 * month, quarter, year) and the totals a summary can show. Pure; unit tested in reportSql.test.ts.
 */

/** `due` sorts a date against today: overdue, today, the next 7 days, later (follow-ups, renewals). */
export const DATE_BUCKETS = ['day', 'week', 'month', 'quarter', 'year', 'due'] as const;
export type DateBucket = (typeof DATE_BUCKETS)[number];

export const MEASURE_FNS = ['sum', 'avg', 'min', 'max'] as const;
export type MeasureFn = (typeof MEASURE_FNS)[number];

/** How a date value is stored: a UTC instant, a calendar DATE column, or `YYYY-MM-DD…` text (custom fields). */
export type DateStorage = 'timestamp' | 'day' | 'text';

/** Minutes `timeZone` is ahead of UTC at `instant` (330 for Asia/Kolkata). */
export function utcOffsetMinutes(timeZone: string, instant: Date = new Date()): number {
    // The wall clock has no seconds, so it is read at the whole minute: held against the seconds of `instant`, it came out
    // a minute short in the second half of every minute, and what happened at midnight fell on the day before.
    const minute = Math.floor(instant.getTime() / 60_000) * 60_000;
    return Math.round((Date.parse(`${instantToZonedWallClock(new Date(minute), timeZone)}Z`) - minute) / 60_000);
}

/**
 * The calendar day (`YYYY-MM-DD`, NVARCHAR(10)) of a date value, or NULL. An instant is moved to the business clock by
 * `offsetMinutes` (one offset for the whole report: exact for zones without daylight saving, such as India).
 */
export function dayTextSql(expr: Prisma.Sql, storage: DateStorage, offsetMinutes: number): Prisma.Sql {
    switch (storage) {
        case 'timestamp': {
            const offset = Number.isInteger(offsetMinutes) ? offsetMinutes : 0;
            return Prisma.sql`CONVERT(NVARCHAR(10), DATEADD(MINUTE, ${Prisma.raw(String(offset))}, ${expr}), 23)`;
        }
        case 'day':
            return Prisma.sql`CONVERT(NVARCHAR(10), ${expr}, 23)`;
        case 'text':
            return Prisma.sql`(CASE WHEN LEFT(${expr}, 10) LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN LEFT(${expr}, 10) END)`;
    }
}

/**
 * The period key of a day (`dayTextSql`), or NULL: `2026-12-08` (day), the Monday of its week `2026-12-07` (week),
 * `2026-12` (month), `2026-Q4` (quarter), `2026` (year), or against `today` (`YYYY-MM-DD`, business clock):
 * `1-overdue`, `2-today`, `3-next7`, `4-later` (due). Keys sort in time order as text.
 */
export function periodSql(day: Prisma.Sql, bucket: DateBucket, today: string): Prisma.Sql {
    switch (bucket) {
        case 'due': {
            const week = addDays(today, 7);
            // YYYY-MM-DD text compares in date order.
            return Prisma.sql`(CASE WHEN ${day} IS NULL THEN NULL WHEN ${day} < ${today} THEN '1-overdue' WHEN ${day} = ${today} THEN '2-today' WHEN ${day} <= ${week} THEN '3-next7' ELSE '4-later' END)`;
        }
        case 'day':
            return day;
        case 'month':
            return Prisma.sql`LEFT(${day}, 7)`;
        case 'year':
            return Prisma.sql`LEFT(${day}, 4)`;
        case 'quarter':
            return Prisma.sql`(LEFT(${day}, 4) + '-Q' + CAST((TRY_CAST(SUBSTRING(${day}, 6, 2) AS INT) + 2) / 3 AS NVARCHAR(1)))`;
        case 'week': {
            // 1 Jan 1900 was a Monday: whole days since then, mod 7, is the weekday whatever DATEFIRST says.
            const date = Prisma.sql`TRY_CAST(${day} AS DATE)`;
            return Prisma.sql`CONVERT(NVARCHAR(10), DATEADD(DAY, -(DATEDIFF(DAY, '19000101', ${date}) % 7), ${date}), 23)`;
        }
    }
}

/** A total of a numeric expression (`MEASURE_FNS`). */
export function measureSql(fn: MeasureFn, expr: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`${Prisma.raw(fn.toUpperCase())}(${expr})`;
}

/** `YYYY-MM-DD` plus `days` calendar days. */
export function addDays(day: string, days: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

/** How a `due` key reads. */
export const DUE_LABELS: Readonly<Record<string, string>> = { '1-overdue': 'Overdue', '2-today': 'Today', '3-next7': 'Next 7 days', '4-later': 'Later' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-08` → `08-Dec-2026`. */
const dayLabel = (day: string) => {
    const [y, m, d] = day.split('-');
    return `${d}-${MONTHS[Number(m) - 1] ?? m}-${y}`;
};

/** How a period key reads: `08-Dec-2026`, `Week of 07-Dec-2026`, `Dec 2026`, `Q4 2026`, `2026`, `Overdue`. */
export function periodLabel(key: string, bucket: DateBucket): string {
    if (!key) return '';
    switch (bucket) {
        case 'day':
            return /^\d{4}-\d{2}-\d{2}$/.test(key) ? dayLabel(key) : key;
        case 'week':
            return /^\d{4}-\d{2}-\d{2}$/.test(key) ? `Week of ${dayLabel(key)}` : key;
        case 'month': {
            const m = /^(\d{4})-(\d{2})$/.exec(key);
            return m ? `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : key;
        }
        case 'quarter': {
            const m = /^(\d{4})-Q([1-4])$/.exec(key);
            return m ? `Q${m[2]} ${m[1]}` : key;
        }
        case 'year':
            return key;
        case 'due':
            return DUE_LABELS[key] ?? key;
    }
}
