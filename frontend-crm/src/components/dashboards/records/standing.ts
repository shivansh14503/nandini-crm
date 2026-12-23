import type { RecordRowDto } from '@/types/dashboardScreens.types';
import { businessWallClock, fmtInstant, fmtShortDay, fmtTime } from '@/utils/formats';
import { daysApart } from '../kit/numbers';

/** The words for how a row stands: a few letters on the row, the whole moment in the tooltip. */

const MINUTE = 60_000;

/** `40m`, `5h`, `3d`: how far apart two moments are, cut, never rounded up. */
export function span(ms: number): string {
    const minutes = Math.floor(Math.abs(ms) / MINUTE);
    return minutes < 60 ? `${Math.max(1, minutes)}m` : minutes < 24 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / (24 * 60))}d`;
}

/** `40m`, `1h 24m`, `5h`: the time until something, to the minute; cut, never rounded up. */
export function countdown(ms: number): string {
    const minutes = Math.max(1, Math.floor(ms / MINUTE));
    const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
    return [hours > 0 && `${hours}h`, rest > 0 && `${rest}m`].filter(Boolean).join(' ');
}

export interface Standing {
    text: string;
    tip: string;
}

/** `underDay`: the row stands under the day it is planned for, so that its time is what is left to say. */
export function standingOf(row: Pick<RecordRowDto, 'module' | 'state' | 'at' | 'day'>, now: Date, today: string, underDay = false): Standing | null {
    const wall = row.at ? businessWallClock(row.at) : null;
    const day = wall?.slice(0, 10) ?? row.day;
    const when = row.at ? fmtInstant(row.at, { weekday: true }) : day ? fmtShortDay(day, { weekday: true }) : '';
    const since = row.at ? now.getTime() - Date.parse(row.at) : 0;
    /** Days since the day; negative = still ahead. */
    const days = day ? daysApart(day, today) : 0;
    const left = days === 0 ? 'Today' : `${Math.abs(days)}d left`;
    const ago = days === 0 ? 'Today' : `${Math.abs(days)}d ago`;
    switch (row.state) {
        case 'late':
            return { text: `${row.at ? span(since) : `${Math.max(1, days)}d`} late`, tip: `Was due ${when}` };
        case 'due':
            if (!day) return { text: 'No deadline', tip: 'No Due Date and no SLA' };
            if (underDay) return { text: wall ? fmtTime(wall.slice(11, 16)) : 'All day', tip: when };
            if (row.module === 'tickets' && row.at) return { text: since < 0 ? `${span(since)} left` : 'Now', tip: `Due ${when}` };
            if (days !== 0) return { text: fmtShortDay(day), tip: when };
            return { text: wall ? fmtTime(wall.slice(11, 16)) : 'Today', tip: when };
        case 'paused':
            return { text: 'Paused', tip: 'Its SLA clock is stopped' };
        case 'quiet':
            return { text: `${days}d quiet`, tip: `Last touched ${when}` };
        case 'expires':
            return { text: left, tip: `Valid until ${when}` };
        case 'lapsed':
            return { text: ago, tip: `Was valid until ${when}` };
        case 'ends':
            return { text: left, tip: `Ends ${when}` };
        case 'ended':
            return { text: ago, tip: `Ended ${when}` };
        case 'unbilled':
            return day ? { text: ago, tip: `Won ${when}` } : { text: 'Not closed', tip: 'Can be billed, not Closed Won yet' };
        case 'waits':
            return { text: span(since), tip: `Asked ${when}` };
        case 'done':
            return { text: 'Done', tip: when };
        case null:
            return day ? { text: fmtShortDay(day), tip: when } : null;
    }
}
