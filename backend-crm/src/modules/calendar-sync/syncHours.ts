import { ENV } from '../../config/env.js';
import { clockMinutes, jobSchedules, type JobSchedules } from '../jobs/jobSchedules.setting.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';

/**
 * Office hours of calendar sync (Calendar Phase 2 spec D24, §10.1, §10.4; P2-5). Pure apart from reading the job
 * schedules snapshot.
 *
 * Admin › Jobs Monitor › Schedules (SYS-01, setting `system.jobSchedules` › `calendarSync`; default
 * CALENDAR_SYNC_HOURS / CALENDAR_POLL_MINUTES, 07:00-22:00 every 5 minutes, business timezone) bounds every background
 * pull, the outbox sweep, due connection checks and the Redis-down fallback tick, so SQL Server stays quiet overnight.
 * The poll interval divides 60, so ticks are evenly spaced. The cron pattern covers whole hours (`*\/5 7-21 * * *`); a
 * tick that falls before a start minute or after an end minute (e.g. 07:30-21:45) does nothing (`runCalendarPoll` /
 * `runFallbackTick` check `isInsideSyncHours` first).
 */

export interface SyncHours {
    /** Minutes after midnight, inclusive. */
    startMinute: number;
    /** Minutes after midnight, exclusive (≤ 1440). */
    endMinute: number;
}

/** The hours in force (or of a schedules value). */
export function syncHours(value: JobSchedules = jobSchedules()): SyncHours {
    return { startMinute: clockMinutes(value.calendarSync.start) ?? 7 * 60, endMinute: clockMinutes(value.calendarSync.end) ?? 22 * 60 };
}

export function pollMinutes(value: JobSchedules = jobSchedules()): number {
    return value.calendarSync.pollMinutes;
}

/** Inside the hours at `now` (business timezone). */
export function isInsideSyncHours(now: Date, hours: SyncHours = syncHours(), timeZone: string = ENV.BUSINESS_TIMEZONE): boolean {
    const [hh, mm] = instantToZonedWallClock(now, timeZone).slice(11, 16).split(':').map(Number);
    const minute = hh * 60 + mm;
    return minute >= hours.startMinute && minute < hours.endMinute;
}

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (minute: number) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;

/** `{ start: '07:00', end: '22:00', everyMinutes: 5 }` for screens ("changes come back within 5 minutes, 07:00–22:00"). */
export function syncHoursLabel(hours: SyncHours = syncHours(), minutes: number = pollMinutes()): { start: string; end: string; everyMinutes: number } {
    return { start: clock(hours.startMinute), end: clock(hours.endMinute), everyMinutes: minutes };
}
