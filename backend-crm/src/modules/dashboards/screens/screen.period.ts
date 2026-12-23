import { addDays, daysBetween } from '../../../utils/zonedTime.js';
import { resolvePeriod, type Period } from '../dashboard.filters.js';
import type { BucketDto, BucketUnit, DaysDto, FigureDto, PeriodDto, SeriesDto } from './screen.types.js';

/**
 * The period of a dashboard screen as its figures and charts use it: the days it covers, the days a figure is compared
 * with, and the bars a chart is cut into. Pure; every screen counts per day and adds the days up here, so a tile, its
 * chart and its sparkline can't disagree.
 */
export interface ScreenPeriod {
    /** What the screen answers about its period. */
    dto: PeriodDto;
    /** The whole period before: the pale bars of the charts. A figure is compared with `dto.previous`, only as far into it as today is. */
    before: DaysDto | null;
    /** Every day the figures and the charts need. */
    reach: DaysDto;
}

/** Every date. The last day isn't today: a deal can be won, and an activity done, on a day still ahead. */
export const EVER: DaysDto = { from: '2000-01-01', to: '2999-12-31' };
/** "All time" for what draws no chart of it: nothing to compare with, and no bars. */
export const ALL_TIME: ScreenPeriod = { dto: { ...EVER, previous: null, unit: 'year', buckets: [] }, before: null, reach: EVER };

const earlier = (a: string, b: string) => (a < b ? a : b);
const later = (a: string, b: string) => (a > b ? a : b);

const isMonthStart = (day: string) => day.endsWith('-01');
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
/** The first day of the month `months` after the month of `day`. */
const monthStart = (day: string, months = 0) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + months, 1)).toISOString().slice(0, 10);
const monthEnd = (day: string) => addDays(monthStart(day, 1), -1);

/** Bars a chart can show and still be read: days for a month, weeks for a quarter, months for up to three years. */
export function bucketUnit(range: DaysDto): BucketUnit {
    const days = daysBetween(range.from, range.to) + 1;
    return days <= 31 ? 'day' : days <= 120 ? 'week' : days <= 3 * 366 ? 'month' : 'year';
}

/** The last day of the bucket that starts on `day`; weeks end on Sunday. */
function bucketEnd(day: string, unit: BucketUnit): string {
    switch (unit) {
        case 'day':
            return day;
        case 'week':
            return addDays(day, (7 - new Date(`${day}T00:00:00Z`).getUTCDay()) % 7);
        case 'month':
            return monthEnd(day);
        case 'year':
            return `${day.slice(0, 4)}-12-31`;
    }
}

/** `range` cut into days, weeks (Monday to Sunday), months or years; the first and the last may be shorter. */
export function cutDays(range: DaysDto, unit: BucketUnit): DaysDto[] {
    const cut: DaysDto[] = [];
    for (let from = range.from; from <= range.to; ) {
        const to = earlier(bucketEnd(from, unit), range.to);
        cut.push({ from, to });
        from = addDays(to, 1);
    }
    return cut;
}

/**
 * The stretch of the period before that each bucket is held against: the same months when both start on the first of
 * one, else the same days in. The last bucket takes what is left of a longer period; a shorter one leaves nulls.
 */
function twins(buckets: readonly DaysDto[], unit: BucketUnit, range: DaysDto, before: DaysDto): (DaysDto | null)[] {
    const byMonth = (unit === 'month' || unit === 'year') && isMonthStart(range.from) && isMonthStart(before.from);
    const months = monthIndex(range.from) - monthIndex(before.from);
    const days = daysBetween(before.from, range.from);
    return buckets.map((bucket, i) => {
        const from = byMonth ? monthStart(bucket.from, -months) : addDays(bucket.from, -days);
        const to = byMonth ? monthEnd(monthStart(bucket.to, -months)) : addDays(bucket.to, -days);
        if (from > before.to) return null;
        return { from, to: i === buckets.length - 1 ? before.to : earlier(to, before.to) };
    });
}

/**
 * A picked period on `today`. "All time" covers the days there are records on (`span`), today included, and is compared
 * with nothing; so is a period that hasn't begun.
 */
export function screenPeriod(period: Period, today: string, fyStartMonth: number, span: DaysDto | null = null): ScreenPeriod {
    const resolved = resolvePeriod(period, today, fyStartMonth);
    const range = resolved?.range ?? { from: earlier(span?.from ?? today, today), to: later(span?.to ?? today, today) };
    const running = today >= range.from && today < range.to;
    // Asked on its last day, a running period is compared with the whole one before.
    const before = !resolved || today < range.from ? null : running ? resolvePeriod(period, range.to, fyStartMonth)!.previous : resolved.previous;
    const previous = before && running ? { from: before.from, to: earlier(addDays(before.from, daysBetween(range.from, today)), before.to) } : before;

    const unit = bucketUnit(range);
    const cut = cutDays(range, unit);
    const held = before ? twins(cut, unit, range, before) : cut.map(() => null);
    const buckets = cut.map((days, i): BucketDto => ({ ...days, state: days.to < today ? 'done' : days.from > today ? 'ahead' : 'running', before: held[i] }));
    return {
        dto: { ...range, previous, unit, buckets },
        before,
        reach: { from: before ? earlier(before.from, range.from) : range.from, to: later(range.to, before?.to ?? range.to) },
    };
}

/** The months (`YYYY-MM`) a range is made of; null when it starts or ends inside one. */
export function wholeMonths(range: DaysDto): string[] | null {
    if (!isMonthStart(range.from) || monthEnd(range.to) !== range.to) return null;
    return Array.from({ length: monthIndex(range.to) - monthIndex(range.from) + 1 }, (_, i) => monthStart(range.from, i).slice(0, 7));
}

// ── Adding days up ───────────────────────────────────────────────────────────

/** Amounts are added as paise, so a long sum doesn't drift. */
export const addMoney = (a: number, b: number) => (Math.round(a * 100) + Math.round(b * 100)) / 100;

/** What `daily` (a figure per day) comes to over `days`. */
export function sumDays(daily: ReadonlyMap<string, number>, days: DaysDto): number {
    let sum = 0;
    for (const [day, value] of daily) if (day >= days.from && day <= days.to) sum = addMoney(sum, value);
    return sum;
}

/** The period's figure, and the one it is compared with. */
export const figureOf = (period: ScreenPeriod, daily: ReadonlyMap<string, number>): FigureDto => ({
    value: sumDays(daily, period.dto),
    previous: period.dto.previous ? sumDays(daily, period.dto.previous) : null,
});

/** The figure bar by bar; the bars add up to `figureOf(…).value`. */
export function seriesOf(period: ScreenPeriod, daily: ReadonlyMap<string, number>): SeriesDto {
    return {
        values: period.dto.buckets.map((bucket) => {
            const sum = sumDays(daily, bucket);
            return bucket.state === 'ahead' && sum === 0 ? null : sum;
        }),
        previous: period.before ? period.dto.buckets.map((bucket) => (bucket.before ? sumDays(daily, bucket.before) : null)) : null,
    };
}
