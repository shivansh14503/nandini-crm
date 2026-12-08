import { Prisma } from '../../../generated/prisma/client.js';
import { instantToZonedWallClock } from '../../../utils/zonedTime.js';

/**
 * SQL pieces of the report builder's summary reports (RPT-02, Jira CRM-314): a date field as a period key (day, week,
 * month, quarter, year) and the totals a summary can show. Pure; unit tested in reportSql.test.ts.
 */

export const DATE_BUCKETS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type DateBucket = (typeof DATE_BUCKETS)[number];

export const MEASURE_FNS = ['sum', 'avg', 'min', 'max'] as const;
export type MeasureFn = (typeof MEASURE_FNS)[number];

/** How a date value is stored: a UTC instant, a calendar DATE column, or `YYYY-MM-DD…` text (custom fields). */
export type DateStorage = 'timestamp' | 'day' | 'text';

/** Minutes `timeZone` is ahead of UTC at `instant` (330 for Asia/Kolkata). */
export function utcOffsetMinutes(timeZone: string, instant: Date = new Date()): number {
    const wall = instantToZonedWallClock(instant, timeZone);
    const seconds = Math.floor(instant.getTime() / 1000) * 1000;
    return Math.round((Date.parse(`${wall.slice(0, 19)}Z`) - seconds) / 60_000);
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
 * `2026-12` (month), `2026-Q4` (quarter), `2026` (year). Keys sort in time order as text.
 */
export function periodSql(day: Prisma.Sql, bucket: DateBucket): Prisma.Sql {
    switch (bucket) {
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-08` → `08-Dec-2026`. */
const dayLabel = (day: string) => {
    const [y, m, d] = day.split('-');
    return `${d}-${MONTHS[Number(m) - 1] ?? m}-${y}`;
};

/** How a period key reads: `08-Dec-2026`, `Week of 07-Dec-2026`, `Dec 2026`, `Q4 2026`, `2026`. */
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
    }
}
