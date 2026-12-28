import { businessWallClock, fmtCount, fmtShortDay, fmtTime, getDisplayFormats } from '@/utils/formats';
import { minutesText, shiftDay } from '@/components/dashboards/kit/numbers';

/** How the Pulse screens write moments and lengths of time, all on the business clock. */

const wallOf = (iso: string) => businessWallClock(iso) ?? '';

/** The business day a moment falls on. */
export const dayOf = (iso: string): string => wallOf(iso).slice(0, 10);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** `Mon`. */
export const weekdayOf = (day: string): string => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];

/** `3:24 PM`. */
export const clockOf = (iso: string): string => {
    const wall = wallOf(iso);
    return wall ? fmtTime(wall.slice(11, 16)) : '';
};

/** `10:05 AM to 10:22 AM`. */
export const spanText = (from: string, to: string): string => `${clockOf(from)} to ${clockOf(to)}`;

/** From this many hours on, the minutes say nothing. */
const HOURS_ALONE = 100;

/** `4h 18m`; less than a minute is `0m`; everybody's month is `22,320h`. */
export function lengthText(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    return hours >= HOURS_ALONE ? `${fmtCount(hours)}h` : minutesText(Math.floor(seconds / 60), Number.POSITIVE_INFINITY);
}

/** Seconds from one moment to a later one. */
export const secondsBetween = (from: string, to: string): number => Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000);

/** `34 min`, `1h 5m`; null within the first minute. */
export function agoText(since: string, now: string): string | null {
    const seconds = secondsBetween(since, now);
    return seconds < 60 ? null : seconds < 3600 ? `${Math.floor(seconds / 60)} min` : lengthText(seconds);
}

/** `3:24 PM`, `yesterday, 6:42 PM`, `Fri 19 Dec, 6:42 PM`: a moment as said on `today`. */
export function momentText(iso: string, today: string): string {
    const day = dayOf(iso);
    if (day === today) return clockOf(iso);
    return `${day === shiftDay(today, -1) ? 'yesterday' : fmtShortDay(day, { weekday: true })}, ${clockOf(iso)}`;
}

/** The hours along a day: `9 AM`, `11`, `1 PM`, `3`; `09`, `11`, `13` on a 24-hour clock. */
export function hourLabels(hours: readonly string[]): string[] {
    const twelve = getDisplayFormats().timeFormat === '12h';
    let half = '';
    return hours.map((iso) => {
        const hour = Number(wallOf(iso).slice(11, 13));
        if (!twelve) return String(hour).padStart(2, '0');
        const now = hour < 12 ? 'AM' : 'PM';
        const label = `${hour % 12 || 12}${now === half ? '' : ` ${now}`}`;
        half = now;
        return label;
    });
}
