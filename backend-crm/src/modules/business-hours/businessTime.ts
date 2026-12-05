import { addDays, instantToZonedWallClock, zonedDayOf, zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { minutesOf, type BusinessHoursSettings, type Weekday } from './businessHours.setting.js';

/**
 * Business time (admin plan ORG-02): open now, next opening, N business hours or days later, and business time between
 * two instants, on the company's business hours, business time zone and holidays. Pure: the caller hands over the
 * holiday days it loaded (`businessHours.service.ts` `businessCalendar`). Used by assignment ("someone at work"), SLA
 * timers and "N business days" conditions as they arrive.
 */

export interface BusinessCalendar {
    hours: BusinessHoursSettings;
    /** IANA zone of the wall clocks (`ENV.BUSINESS_TIMEZONE`). */
    timeZone: string;
    /** Active company holidays (`YYYY-MM-DD`) in the range the caller loaded. */
    holidays: ReadonlySet<string>;
}

export interface OpenInterval {
    start: Date;
    end: Date;
}

/** How far ahead a search looks before it gives up (a week with no open hour at all ends it far sooner). */
export const SEARCH_DAYS = 400;

const MINUTE_MS = 60_000;

/** ISO weekday (`'1'` = Monday … `'7'` = Sunday) of a `YYYY-MM-DD` day. */
export function weekdayOf(day: string): Weekday {
    const n = new Date(`${day}T00:00:00Z`).getUTCDay();
    return String(n === 0 ? 7 : n) as Weekday;
}

const hasOpenDay = (calendar: BusinessCalendar) => Object.values(calendar.hours.week).some((windows) => windows.length > 0);

/** Whether `day` is closed as a company holiday. */
export const isHoliday = (calendar: BusinessCalendar, day: string): boolean => calendar.hours.holidaysClosed && calendar.holidays.has(day);

/** Whether the business is open at some time on `day` (`YYYY-MM-DD`). */
export const isBusinessDay = (calendar: BusinessCalendar, day: string): boolean => !isHoliday(calendar, day) && calendar.hours.week[weekdayOf(day)].length > 0;

const wallAt = (day: string, minutes: number) =>
    minutes >= 24 * 60 ? `${addDays(day, 1)}T00:00` : `${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The open intervals of `day`, as instants, in order. Empty on a closed day. */
export function openIntervalsOn(calendar: BusinessCalendar, day: string): OpenInterval[] {
    if (isHoliday(calendar, day)) return [];
    return calendar.hours.week[weekdayOf(day)]
        .map((w) => ({
            start: zonedWallClockToInstant(wallAt(day, minutesOf(w.start)), calendar.timeZone),
            end: zonedWallClockToInstant(wallAt(day, minutesOf(w.end)), calendar.timeZone),
        }))
        .filter((i) => i.end > i.start);
}

/** The open intervals from `from`'s business day on, clipped to start at `from`, up to SEARCH_DAYS days. */
function* intervalsFrom(calendar: BusinessCalendar, from: Date, days = SEARCH_DAYS): Generator<OpenInterval> {
    if (!hasOpenDay(calendar)) return;
    // The day before too: a window of yesterday may run past midnight in a zone with a DST shift.
    let day = addDays(zonedDayOf(from, calendar.timeZone), -1);
    for (let n = 0; n <= days; n += 1, day = addDays(day, 1)) {
        for (const interval of openIntervalsOn(calendar, day)) {
            if (interval.end <= from) continue;
            yield { start: interval.start < from ? from : interval.start, end: interval.end };
        }
    }
}

/** Whether the business is open at `at`. */
export function isOpenAt(calendar: BusinessCalendar, at: Date): boolean {
    return openIntervalsOn(calendar, zonedDayOf(at, calendar.timeZone)).some((i) => i.start <= at && at < i.end);
}

/** `at` when open, else the next opening; null when nothing opens within SEARCH_DAYS days. */
export function nextOpening(calendar: BusinessCalendar, at: Date): Date | null {
    const first = intervalsFrom(calendar, at).next();
    return first.done ? null : first.value.start;
}

/** When the open interval holding `at` closes; null when closed at `at`. Back-to-back windows count as one. */
export function closesAt(calendar: BusinessCalendar, at: Date): Date | null {
    if (!isOpenAt(calendar, at)) return null;
    let end: Date | null = null;
    for (const interval of intervalsFrom(calendar, at, 2)) {
        if (end && interval.start > end) break;
        end = interval.end;
    }
    return end;
}

/**
 * The instant `minutes` business minutes after `from` (time only runs while open: 2 business hours from 18:00 with
 * 09:00–19:00 hours is 10:00 the next open day). Zero minutes = the next opening. Null when it lies beyond SEARCH_DAYS.
 */
export function addBusinessMinutes(calendar: BusinessCalendar, from: Date, minutes: number): Date | null {
    let left = Math.max(0, Math.round(minutes)) * MINUTE_MS;
    for (const interval of intervalsFrom(calendar, from)) {
        const length = interval.end.getTime() - interval.start.getTime();
        if (left === 0 || left < length) return new Date(interval.start.getTime() + left);
        left -= length;
        if (left === 0) return interval.end;
    }
    return null;
}

/** Business minutes from `from` to `to` (0 when `to` is not later). Counted up to SEARCH_DAYS days. */
export function businessMinutesBetween(calendar: BusinessCalendar, from: Date, to: Date): number {
    if (to <= from) return 0;
    let total = 0;
    for (const interval of intervalsFrom(calendar, from)) {
        if (interval.start >= to) break;
        const end = interval.end < to ? interval.end : to;
        total += end.getTime() - interval.start.getTime();
    }
    return Math.round(total / MINUTE_MS);
}

/**
 * The `n`th business day after `day` (`YYYY-MM-DD`): 1 = the next business day. 0 = `day` itself when it is a business
 * day, else the next one. Null when none within SEARCH_DAYS days.
 */
export function addBusinessDays(calendar: BusinessCalendar, day: string, n: number): string | null {
    let left = Math.max(0, Math.round(n));
    let current = day;
    if (left === 0) {
        for (let i = 0; i <= SEARCH_DAYS; i += 1, current = addDays(current, 1)) if (isBusinessDay(calendar, current)) return current;
        return null;
    }
    for (let i = 0; i < SEARCH_DAYS * 2 && left > 0; i += 1) {
        current = addDays(current, 1);
        if (isBusinessDay(calendar, current)) left -= 1;
    }
    return left === 0 ? current : null;
}

/** Business days after `from` up to and including `to` (0 when `to` is not later). */
export function businessDaysBetween(calendar: BusinessCalendar, from: string, to: string): number {
    let count = 0;
    for (let day = addDays(from, 1); day <= to; day = addDays(day, 1)) if (isBusinessDay(calendar, day)) count += 1;
    return count;
}

/** `instant` as a `YYYY-MM-DDTHH:mm` wall clock of the calendar's zone (for messages and the admin preview). */
export const wallClockOf = (calendar: BusinessCalendar, instant: Date): string => instantToZonedWallClock(instant, calendar.timeZone);
