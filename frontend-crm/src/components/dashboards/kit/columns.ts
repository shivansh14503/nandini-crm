import type { BucketDto, DaysDto, PeriodDto, SeriesDto } from '@/types/dashboardScreens.types';
import { fmtShortDay } from '@/utils/formats';
import type { BarColumn } from './BarChart';
import { axisText, bucketText, daysApart, daysText, exactFigure } from './numbers';
import type { TotalColumn } from './TotalChart';

/** A period's series as the columns of a chart, worded once for the tooltip and for screen readers. */

interface Worded {
    period: Pick<PeriodDto, 'unit' | 'buckets'>;
    /** The business day, for years that needn't be said. */
    today: string;
    series: SeriesDto;
    money: boolean;
}

const yearOf = (day: string, today: string) => (day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`);
/** `Tue 22 Dec`, `15–21 Dec`, `Dec`; the year only when it isn't `today`'s. */
export const columnName = (days: DaysDto, unit: PeriodDto['unit'], today: string) => (unit === 'day' ? `${fmtShortDay(days.from, { weekday: true })}${yearOf(days.from, today)}` : bucketText(days, unit, today));

function worded(value: number | null, before: number | null, bucket: BucketDto, { period, today, money }: Worded, by = '') {
    const name = `${by}${columnName(bucket, period.unit, today)}`;
    const so = value !== null && bucket.state === 'running' && !by ? ' so far' : '';
    const was = before === null || !bucket.before ? '' : `${by ? `${by}${fmtShortDay(bucket.before.to)}${yearOf(bucket.before.to, today)}` : daysText(bucket.before, today)}: ${exactFigure(before, money)}`;
    const head = value === null ? '—' : exactFigure(value, money);
    return { tip: [head, `${name}${so}`, was].join('\n'), say: `${name}${so}: ${value === null ? 'not begun' : head}${was ? `. ${was}` : ''}` };
}

/** Bar by bar, each in front of the same stretch of the period before. */
export const barColumns = (of: Worded): BarColumn[] =>
    of.period.buckets.map((bucket, i) => {
        const value = of.series.values[i];
        const behind = of.series.previous?.[i] ?? null;
        return {
            key: bucket.from,
            axis: axisText(bucket, of.period.unit, of.today),
            now: bucket.state === 'running',
            running: bucket.state === 'running',
            blank: !value,
            value,
            behind,
            ...worded(value, behind, bucket, of),
        };
    });

/** Rupees are added as paise, so a long sum doesn't drift. */
const add = (a: number, b: number) => (Math.round(a * 100) + Math.round(b * 100)) / 100;

/** The same bars added up as the period goes on. */
export function totalColumns(of: Worded): TotalColumn[] {
    let sum = 0;
    let before = 0;
    return of.period.buckets.map((bucket, i) => {
        const value = of.series.values[i];
        const was = of.series.previous?.[i] ?? null;
        sum = add(sum, value ?? 0);
        before = add(before, was ?? 0);
        const total = value === null ? null : sum;
        const behind = was === null ? null : before;
        return {
            key: bucket.from,
            axis: axisText(bucket, of.period.unit, of.today),
            now: bucket.state === 'running',
            blank: !total,
            value: total,
            behind,
            until: bucket.state === 'running' ? (daysApart(bucket.from, of.today) + 1) / (daysApart(bucket.from, bucket.to) + 1) : 1,
            ...worded(total, behind, { ...bucket, from: bucket.state === 'running' ? of.today : bucket.to, to: bucket.state === 'running' ? of.today : bucket.to }, { ...of, period: { ...of.period, unit: 'day' } }, 'By '),
        };
    });
}
