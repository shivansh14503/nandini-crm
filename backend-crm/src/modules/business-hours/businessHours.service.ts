import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { addDays, zonedDayOf } from '../../utils/zonedTime.js';
import { holidayService } from '../holidays/holiday.service.js';
import { businessHoursSettingsSchema, loadBusinessHours, type BusinessHoursSettings } from './businessHours.setting.js';
import {
    addBusinessDays,
    addBusinessMinutes,
    closesAt,
    isHoliday,
    isOpenAt,
    nextOpening,
    openIntervalsOn,
    SEARCH_DAYS,
    wallClockOf,
    weekdayOf,
    type BusinessCalendar,
} from './businessTime.js';

/**
 * Loads the business calendar (ORG-02): the saved hours, the business time zone and the active holidays of a range of
 * days. Engines load one per run and use the pure functions of `businessTime.ts` on it.
 */

/** Active holiday days from `from` to `to` (inclusive) with their occasions. */
async function holidayDays(from: string, to: string): Promise<Map<string, string>> {
    const days = new Map<string, string>();
    for (const h of await holidayService.calendar(from, to)) if (!days.has(h.holidayDate)) days.set(h.holidayDate, h.occasion);
    return days;
}

/**
 * The calendar for instants from `from` up to SEARCH_DAYS days later (the range the search functions look at).
 * `hours`: hours to use instead of the saved ones (the admin preview of unsaved changes).
 */
export async function businessCalendar(from = new Date(), hours?: BusinessHoursSettings): Promise<BusinessCalendar> {
    const timeZone = ENV.BUSINESS_TIMEZONE;
    const first = addDays(zonedDayOf(from, timeZone), -1);
    const [settings, holidays] = await Promise.all([hours ? Promise.resolve(hours) : loadBusinessHours(), holidayDays(first, addDays(first, SEARCH_DAYS + 2))]);
    return { hours: settings, timeZone, holidays: new Set(holidays.keys()) };
}

export const previewBodySchema = z.object({ hours: businessHoursSettingsSchema.optional() });

export interface BusinessHoursPreviewDay {
    day: string;
    weekday: string;
    /** `HH:mm` windows the business is open; empty when closed. */
    open: { start: string; end: string }[];
    /** The holiday that closes the day (only when holidays close the business). */
    holiday: string | null;
}

export interface BusinessHoursPreview {
    timeZone: string;
    /** Wall clocks (`YYYY-MM-DDTHH:mm`) in the business time zone. */
    now: string;
    openNow: boolean;
    /** When the current opening ends (open now only). */
    closesAt: string | null;
    /** The next opening (closed now only); null when nothing opens within a year. */
    nextOpening: string | null;
    /** 4 business hours from now; 2 business days after today. Null when out of reach. */
    in4BusinessHours: string | null;
    in2BusinessDays: string | null;
    /** The next 14 days. */
    days: BusinessHoursPreviewDay[];
}

const hhmm = (wall: string) => wall.slice(11, 16);

/** The admin page's "How it works out" panel, for the saved hours or `body.hours`. */
export async function previewBusinessHours(body: unknown, now = new Date()): Promise<BusinessHoursPreview> {
    const { hours } = previewBodySchema.parse(body ?? {});
    const calendar = await businessCalendar(now, hours);
    const today = zonedDayOf(now, calendar.timeZone);
    const occasions = await holidayDays(today, addDays(today, 13));
    const open = isOpenAt(calendar, now);
    const at = (d: Date | null) => (d ? wallClockOf(calendar, d) : null);
    const days: BusinessHoursPreviewDay[] = [];
    for (let n = 0; n < 14; n += 1) {
        const day = addDays(today, n);
        days.push({
            day,
            weekday: weekdayOf(day),
            open: openIntervalsOn(calendar, day).map((i) => ({ start: hhmm(wallClockOf(calendar, i.start)), end: endLabel(calendar, day, i.end) })),
            holiday: isHoliday(calendar, day) ? (occasions.get(day) ?? 'Holiday') : null,
        });
    }
    return {
        timeZone: calendar.timeZone,
        now: wallClockOf(calendar, now),
        openNow: open,
        closesAt: open ? at(closesAt(calendar, now)) : null,
        nextOpening: open ? null : at(nextOpening(calendar, now)),
        in4BusinessHours: at(addBusinessMinutes(calendar, now, 240)),
        in2BusinessDays: addBusinessDays(calendar, today, 2),
        days,
    };
}

/** `HH:mm` of a window's end; midnight of the next day reads `24:00`. */
function endLabel(calendar: BusinessCalendar, day: string, end: Date): string {
    const wall = wallClockOf(calendar, end);
    return wall.slice(0, 10) === day ? hhmm(wall) : '24:00';
}
