import type { PeriodRange } from '@/types/dashboard.types';
import type { DaysDto } from '@/types/dashboardScreens.types';
import type { DateBucket } from '@/types/report.types';
import { fmtShortDay } from '@/utils/formats';
import { daysText, monthName, shiftDay } from '../../kit/numbers';

/** The time axis of a report grouped by a date: the report names only the days it has records for, the chart needs all of them. */

export type TimeBucket = Exclude<DateBucket, 'due'>;

/** One bar of the chart. Its key is the one the report's rows go by. */
export interface TimeSlot extends DaysDto {
    key: string;
}

/** Bars a chart holds; of a longer time the latest are drawn. */
const MOST_SLOTS = 60;

const KEYS: Readonly<Record<TimeBucket, RegExp>> = { day: /^\d{4}-\d{2}-\d{2}$/, week: /^\d{4}-\d{2}-\d{2}$/, month: /^\d{4}-\d{2}$/, quarter: /^\d{4}-Q[1-4]$/, year: /^\d{4}$/ };

/** The first day of the month `months` after the month of `day`. */
function monthOn(day: string, months: number): string {
    const at = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + months;
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-01`;
}

/** The days a row of the report stands for; null for one without a date. */
export function slotOf(key: string, bucket: TimeBucket): TimeSlot | null {
    if (!KEYS[bucket].test(key)) return null;
    const months = (from: string, count: number) => ({ key, from, to: shiftDay(monthOn(from, count), -1) });
    switch (bucket) {
        case 'day':
            return { key, from: key, to: key };
        case 'week':
            return { key, from: key, to: shiftDay(key, 6) };
        case 'month':
            return months(`${key}-01`, 1);
        case 'quarter':
            return months(monthOn(`${key.slice(0, 4)}-01-01`, 3 * (Number(key.slice(6)) - 1)), 3);
        case 'year':
            return months(`${key}-01-01`, 12);
    }
}

/** The bar that holds a day. Weeks begin on Monday, quarters and years with the calendar's: as the report groups them. */
export function slotAt(day: string, bucket: TimeBucket): TimeSlot {
    const key = {
        day: () => day,
        week: () => shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7)),
        month: () => day.slice(0, 7),
        quarter: () => `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`,
        year: () => day.slice(0, 4),
    }[bucket]();
    return slotOf(key, bucket)!;
}

export interface Timeline {
    /** One after the other, without a hole, the newest last. */
    slots: TimeSlot[];
    /** Older ones were left out. */
    cut: boolean;
    /** Some of it lies ahead of today: a date that is planned, so today's bar isn't one that is still filling up. */
    planned: boolean;
}

/**
 * Every bar between the first and the last record, up to today. `period`: the picked days, when the report goes by them, so
 * that an empty start of the month shows as one.
 */
export function timelineOf(keys: readonly string[], bucket: TimeBucket, period: PeriodRange | null, today: string): Timeline {
    const dated = keys.flatMap((key) => slotOf(key, bucket) ?? []).sort((a, b) => a.from.localeCompare(b.from));
    const last = dated[dated.length - 1];
    if (!last) return { slots: [], cut: false, planned: false };
    const now = slotAt(today, bucket);
    const planned = last.from > now.from;
    const from = period ? slotAt(period.from, bucket).from : dated[0].from;
    const until = period ? slotAt(period.to, bucket) : null;
    const upTo = (end: TimeSlot): Timeline => {
        const slots = [end];
        while (slots.length < MOST_SLOTS && slots[0].from > from) slots.unshift(slotAt(shiftDay(slots[0].from, -1), bucket));
        return { slots, cut: slots[0].from > from, planned };
    };
    const end = planned ? last : until && until.from < now.from ? until : now;
    const line = upTo(end);
    // A report whose records all lie further back than the chart reaches ends with the last of them.
    return line.slots[0].from > last.from ? upTo(last) : line;
}

/** What a bar covers, for its tooltip and the headline: `Tue 22 Dec`, `15–21 Dec`, `Dec`, `Oct–Dec`, `2026`. */
export function slotName(slot: TimeSlot, bucket: TimeBucket, today: string): string {
    if (bucket === 'day') return `${fmtShortDay(slot.from, { weekday: true })}${slot.from.slice(0, 4) === today.slice(0, 4) ? '' : ` ${slot.from.slice(0, 4)}`}`;
    if (bucket === 'week') return daysText(slot, today);
    return slotAxis(slot, bucket, today);
}

/** The label under a bar: as short as it can be and still be told apart. */
export function slotAxis(slot: TimeSlot, bucket: TimeBucket, today: string): string {
    if (bucket === 'year') return slot.key;
    if (bucket === 'month') return monthName(slot.from, today);
    if (bucket === 'quarter') return `${monthName(slot.from)}–${monthName(slot.to, today)}`;
    return fmtShortDay(slot.from);
}

const MANY: Readonly<Record<TimeBucket, string>> = { day: 'days', week: 'weeks', month: 'months', quarter: 'quarters', year: 'years' };
/** `Latest 60 days`: said when older bars were left out. */
export const cutText = (slots: number, bucket: TimeBucket) => `Latest ${slots} ${MANY[bucket]}`;
