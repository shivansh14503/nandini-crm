import { fmtCount, fmtMoney, fmtMoneyCompact, fmtShortDay } from '@/utils/formats';
import type { BucketDto, BucketUnit, DaysDto } from '@/types/dashboardScreens.types';

/** How the dashboards write numbers: tabular, as precise as the decision needs, never more than there is. */

export const exactMoney = (value: number) => fmtMoney(value, { maxDecimals: Number.isInteger(value) ? 0 : 2 });
/** A figure on a tile, an axis or a row; the exact one belongs in the tooltip. */
export const shortFigure = (value: number, money: boolean) => (money ? fmtMoneyCompact(value) : fmtCount(value));
export const exactFigure = (value: number, money: boolean) => (money ? exactMoney(value) : fmtCount(value));

export const plural = (count: number, one: string, many = `${one}s`) => `${fmtCount(count)} ${count === 1 ? one : many}`;

/** A share of a total: `<0.1%` for a real but tiny one, no "0.0%" and no "1.0%", and no 100% before it is all of it. Null = there is no total. */
export function shareText(part: number, total: number): string | null {
    if (!(total > 0)) return null;
    const share = (100 * part) / total;
    return share === 0 ? '0%' : share < 0.1 ? '<0.1%' : share < 0.95 ? `${share.toFixed(1)}%` : `${share < 100 ? Math.min(99, Math.round(share)) : Math.round(share)}%`;
}

/** Zero and evenly spaced round steps that cover `max` (steps of 1, 2, 2.5 or 5 × 10ⁿ; whole steps for counts). */
export function axisTicks(max: number, whole: boolean, count = 4): number[] {
    if (!(max > 0)) return [0, 1];
    const raw = max / count;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw && (!whole || Number.isInteger(s))) ?? Math.max(1, Math.ceil(raw));
    return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Number((i * step).toFixed(10)));
}

/** Business minutes as a length of time: `45m`, `3h 20m`, `2d 4h` (a business day is as long as the SLA calendar's). */
export function minutesText(minutes: number, dayMinutes = 24 * 60): string {
    const total = Math.round(minutes);
    if (total < 60) return `${total}m`;
    if (total < dayMinutes) return total % 60 ? `${Math.floor(total / 60)}h ${total % 60}m` : `${total / 60}h`;
    const hours = Math.floor((total % dayMinutes) / 60);
    return hours ? `${Math.floor(total / dayMinutes)}d ${hours}h` : `${Math.floor(total / dayMinutes)}d`;
}

/** Business hours, to the minute: days would leave open how long a day is. */
export const exactWait = (minutes: number): string => minutesText(minutes, Infinity);
/** The same at a glance: from ten hours up the minutes are left out. */
export const shortWait = (minutes: number): string => exactWait(minutes < 600 ? minutes : Math.floor(minutes / 60) * 60);

// ── Days ─────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
export const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
export const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** The days of a period there can be something to count on: up to today; one that hasn't begun, whole. */
export const untilToday = ({ from, to }: DaysDto, today: string): DaysDto => ({ from, to: from <= today && today < to ? today : to });
/** The month of a day, first to last. */
export const monthOf = (day: string): DaysDto => ({ from: `${day.slice(0, 7)}-01`, to: new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10) });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** `December 2026`. */
export const monthTitle = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** `Dec` (`Dec 2025` when the year isn't `today`'s). */
export const monthName = (day: string, today?: string) => `${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)}${today && today.slice(0, 4) !== day.slice(0, 4) ? ` ${day.slice(0, 4)}` : ''}`;

/** `1–22 Nov`, `28 Nov – 4 Dec`, `22 Dec`; the year only when it isn't `today`'s. */
export function daysText({ from, to }: DaysDto, today?: string): string {
    const year = today && to.slice(0, 4) !== today.slice(0, 4) ? ` ${to.slice(0, 4)}` : '';
    if (from === to) return `${fmtShortDay(to)}${year}`;
    // "1–22 Nov" only where the company writes the day first.
    const sameMonth = from.slice(0, 7) === to.slice(0, 7) && /^\d/.test(fmtShortDay(to));
    const start = sameMonth ? String(Number(from.slice(8))) : `${fmtShortDay(from)}${today && from.slice(0, 4) !== to.slice(0, 4) ? ` ${from.slice(0, 4)}` : ''}`;
    return `${start}${sameMonth ? '–' : ' – '}${fmtShortDay(to)}${year}`;
}

/** What a bar of a chart covers: a day, a week's days, a month or a year. */
export function bucketText(bucket: DaysDto, unit: BucketUnit, today: string): string {
    const month = monthOf(bucket.from);
    if (unit === 'month' && bucket.from === month.from && bucket.to === month.to) return monthName(bucket.from, today);
    if (unit === 'year' && bucket.from.endsWith('-01-01') && bucket.to.endsWith('-12-31')) return bucket.from.slice(0, 4);
    return daysText(bucket, today);
}

/** The label under a bar: as short as it can be and still be told apart. */
export const axisText = (bucket: BucketDto, unit: BucketUnit, today: string): string =>
    unit === 'year' ? bucket.from.slice(0, 4) : unit === 'month' ? monthName(bucket.from, today) : fmtShortDay(bucket.from);
