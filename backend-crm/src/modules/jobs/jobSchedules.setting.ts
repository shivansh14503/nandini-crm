import { z } from 'zod';
import { ENV, POLL_MINUTE_STEPS } from '../../config/env.js';
import { parseCron } from '../notifications/morningSummary.schedule.js';
import { defineSetting } from '../settings/settings.registry.js';

/**
 * Job schedules (admin plan SYS-01, Jira CRM-334; Admin › Jobs Monitor › Schedules): when the scheduled background jobs
 * run, in the business timezone. A company setting of the settings registry (Monitoring area; versioned saves, audited
 * as Configuration). The env vars that used to fix these times (MORNING_SUMMARY_ENABLED / _CRON, CALENDAR_SYNC_HOURS,
 * CALENDAR_POLL_MINUTES) are now only the defaults until an admin saves.
 *
 * Every process keeps the value in force in a snapshot (`jobSchedules()`, refreshed every minute by
 * jobSchedules.apply.ts), so code that only asks "is it inside the hours?" reads it without a database call. A save
 * re-schedules the BullMQ job schedulers at once (`afterChange`); other processes' snapshots follow within a minute.
 * Pure apart from reading ENV for the defaults. Frontend `types/jobSchedules.types.ts` mirrors the shape.
 */

/** `HH:MM`, 24-hour clock. */
export type Clock = string;

export interface JobSchedules {
    /** The morning summary email. */
    morningSummary: { enabled: boolean; time: Clock; /** 0 = Sunday … 6 = Saturday, sorted, at least one. */ days: number[] };
    /** Reminder sweep: missed activity reminders, contract renewals, development project reminders… */
    reminderSweep: { start: Clock; end: Clock; everyMinutes: number };
    /** Night jobs: Lead Rating ageing, then the audit ledger digest, reminder maintenance and calendar nightly run. */
    nightly: { time: Clock };
    /** Calendar and email sync: background pulls run every `pollMinutes` inside the hours. */
    calendarSync: { start: Clock; end: Clock; pollMinutes: number };
}

/** Minutes between two reminder sweeps an admin may pick (each divides 60, so ticks are evenly spaced). */
export const SWEEP_MINUTE_STEPS = [5, 10, 15, 20, 30, 60] as const;
/** The night jobs start between these times, so they finish well before the working day. */
export const NIGHTLY_EARLIEST = '00:00';
export const NIGHTLY_LATEST = '05:00';
/**
 * Minutes after the night start each night job runs: one short database wake, in this order (the digest proves the
 * day's audit entries once the ageing wrote its own; reminder maintenance and the calendar nightly run come last).
 */
export const NIGHTLY_OFFSETS = { leadRating: 0, auditDigest: 10, reminders: 15, calendar: 20 } as const;
export type NightlyJob = keyof typeof NIGHTLY_OFFSETS;

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** An end may be 24:00 (midnight at the end of the day). */
const END_CLOCK = /^(([01]\d|2[0-3]):([0-5]\d)|24:00)$/;

/** `07:30` → 450; null when not a clock. Pure. */
export function clockMinutes(text: string): number | null {
    const match = END_CLOCK.exec(text);
    if (!match) return null;
    const [hh, mm] = text.split(':').map(Number);
    return hh * 60 + mm;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 450 → `07:30` (wraps past midnight). Pure. */
export const minutesClock = (minutes: number): Clock => {
    const m = ((minutes % 1440) + 1440) % 1440;
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

const clock = (label: string) => z.string({ error: `${label} must be a time such as 09:00.` }).regex(CLOCK, `${label} must be a time such as 09:00.`);
const endClock = (label: string) => z.string({ error: `${label} must be a time such as 22:00.` }).regex(END_CLOCK, `${label} must be a time such as 22:00.`);

/** A window of hours: start before end, same day. */
function window<T extends { start: string; end: string }>(shape: z.ZodType<T>, what: string) {
    return shape.refine((v) => (clockMinutes(v.start) ?? 0) < (clockMinutes(v.end) ?? 0), { message: `${what} must end after they start.`, path: ['end'] });
}

export const jobSchedulesSchema = z.object({
    morningSummary: z.object({
        enabled: z.boolean({ error: 'Morning summary must be on or off.' }),
        time: clock('Morning summary time'),
        days: z
            .array(z.number().int().min(0).max(6), { error: 'Pick the days the morning summary goes out.' })
            .min(1, 'Pick at least one day for the morning summary.')
            .max(7)
            .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    }),
    reminderSweep: window(
        z.object({
            start: clock('Reminder checks start'),
            end: endClock('Reminder checks end'),
            everyMinutes: z
                .number({ error: 'Pick how often reminders are checked.' })
                .int()
                .refine((v) => (SWEEP_MINUTE_STEPS as readonly number[]).includes(v), `Reminders are checked every ${SWEEP_MINUTE_STEPS.join(', ')} minutes.`),
        }),
        'Reminder check hours',
    ),
    nightly: z.object({
        time: clock('Night jobs time').refine(
            (v) => (clockMinutes(v) ?? 0) <= (clockMinutes(NIGHTLY_LATEST) ?? 0),
            `Night jobs must start between ${NIGHTLY_EARLIEST} and ${NIGHTLY_LATEST}.`,
        ),
    }),
    calendarSync: window(
        z.object({
            start: clock('Calendar sync start'),
            end: endClock('Calendar sync end'),
            pollMinutes: z
                .number({ error: 'Pick how often calendars are pulled.' })
                .int()
                .refine((v) => POLL_MINUTE_STEPS.includes(v), `Calendars are pulled every ${POLL_MINUTE_STEPS.join(', ')} minutes.`),
        }),
        'Calendar sync hours',
    ),
}) satisfies z.ZodType<JobSchedules, unknown>;

/** Mon–Sat at 09:00: the morning summary when MORNING_SUMMARY_CRON can't be read as a time and days. */
const MORNING_FALLBACK = { time: '09:00', days: [1, 2, 3, 4, 5, 6] };

/**
 * The morning summary's time and days from a cron pattern (`0 9 * * 1-6` → 09:00, Mon–Sat), or null when it isn't a
 * single daily time on some weekdays (every day of the month and year). Pure.
 */
export function morningFromCron(pattern: string): { time: Clock; days: number[] } | null {
    const parts = parseCron(pattern);
    if (!parts || parts.minute === '*' || parts.hour === '*' || parts.minute.size !== 1 || parts.hour.size !== 1) return null;
    if (parts.dayOfMonth !== '*' || parts.month !== '*') return null;
    const days = parts.dayOfWeek === '*' ? [0, 1, 2, 3, 4, 5, 6] : [...new Set([...parts.dayOfWeek].map((d) => d % 7))].sort((a, b) => a - b);
    const [minute] = parts.minute;
    const [hour] = parts.hour;
    return { time: `${pad(hour)}:${pad(minute)}`, days };
}

/** `07:00-22:00` → start / end, or null when unreadable or not a same-day window. Pure. */
export function parseHours(text: string): { start: Clock; end: Clock } | null {
    const [start, end] = text.trim().split('-');
    const from = clockMinutes(start ?? '');
    const to = clockMinutes(end ?? '');
    return from !== null && to !== null && from < to && CLOCK.test(start) ? { start, end } : null;
}

/** Built-in: the env vars' values (MORNING_SUMMARY_*, CALENDAR_*), reminders 07:00–22:00 every 15 minutes, nights at 00:05. */
export const defaultJobSchedules = (): JobSchedules => {
    const morning = morningFromCron(ENV.NOTIFICATIONS.MORNING_SUMMARY_CRON) ?? MORNING_FALLBACK;
    const calendar = parseHours(ENV.INTEGRATIONS.SYNC_HOURS) ?? { start: '07:00', end: '22:00' };
    return {
        morningSummary: { enabled: ENV.NOTIFICATIONS.MORNING_SUMMARY_ENABLED, time: morning.time, days: [...morning.days] },
        reminderSweep: { start: '07:00', end: '22:00', everyMinutes: 15 },
        nightly: { time: '00:05' },
        calendarSync: { ...calendar, pollMinutes: POLL_MINUTE_STEPS.includes(ENV.INTEGRATIONS.POLL_MINUTES) ? ENV.INTEGRATIONS.POLL_MINUTES : 5 },
    };
};

export const JOB_SCHEDULES_SETTING = defineSetting<JobSchedules>({
    key: 'system.jobSchedules',
    area: 'monitoring',
    label: 'Job schedules',
    schema: jobSchedulesSchema,
    defaultValue: defaultJobSchedules,
    // Lazy: the apply module needs the queues, which must not load with the settings catalog.
    afterChange: async (value) => (await import('./jobSchedules.apply.js')).applyJobSchedules(value),
});

// ---- Snapshot (every process) ----

let current: JobSchedules = defaultJobSchedules();

/** The schedules in force in this process (the default until the first refresh). */
export const jobSchedules = (): JobSchedules => current;

/** Replaces this process's snapshot (jobSchedules.apply.ts after a read; tests). */
export function setJobSchedulesSnapshot(value: JobSchedules): void {
    current = value;
}

// ---- Cron patterns (pure) ----

/** Every `minutes` over the whole hours that hold `start`…`end` (a tick outside the exact minutes is skipped by the job). */
export function windowCron(start: Clock, end: Clock, minutes: number): string {
    const firstHour = Math.floor((clockMinutes(start) ?? 0) / 60);
    const lastHour = Math.floor(((clockMinutes(end) ?? 1440) - 1) / 60);
    const minuteField = minutes >= 60 ? String((clockMinutes(start) ?? 0) % 60) : minutes === 1 ? '*' : `*/${minutes}`;
    const hourField = firstHour === lastHour ? String(firstHour) : `${firstHour}-${lastHour}`;
    return `${minuteField} ${hourField} * * *`;
}

/** Whether `minuteOfDay` falls inside start (inclusive) … end (exclusive). Pure. */
export function insideWindow(minuteOfDay: number, start: Clock, end: Clock): boolean {
    return minuteOfDay >= (clockMinutes(start) ?? 0) && minuteOfDay < (clockMinutes(end) ?? 1440);
}

/** `MM HH * * <days>` of the morning summary. */
export function morningCron(value: JobSchedules['morningSummary']): string {
    const [hh, mm] = value.time.split(':').map(Number);
    const days = value.days.length === 7 ? '*' : value.days.join(',');
    return `${mm} ${hh} * * ${days}`;
}

/** Daily cron of one night job: the night start plus its offset. */
export function nightlyCron(value: JobSchedules['nightly'], job: NightlyJob): string {
    const [hh, mm] = minutesClock((clockMinutes(value.time) ?? 5) + NIGHTLY_OFFSETS[job]).split(':').map(Number);
    return `${mm} ${hh} * * *`;
}

/** `00:15` style time of one night job (screens and the audit ledger page). */
export const nightlyClock = (value: JobSchedules['nightly'], job: NightlyJob): Clock => minutesClock((clockMinutes(value.time) ?? 5) + NIGHTLY_OFFSETS[job]);
