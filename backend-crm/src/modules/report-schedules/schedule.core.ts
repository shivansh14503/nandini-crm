import { addDays, zonedDayOf, zonedWallClockToInstant } from '../../utils/zonedTime.js';

/**
 * Scheduled reports (admin plan RPT-04, Jira CRM-343): the pure parts. A schedule emails a report (PDF, Excel or CSV)
 * or a dashboard (PDF) every day, every working day, on a weekday or on a day of the month, at an hour of the business
 * time zone, to people and the members of roles. The report or dashboard is the schedule owner's; each recipient's
 * file is run as that recipient (their records only, their export limit).
 */

export const SCHEDULE_TARGETS = ['report', 'dashboard'] as const;
export type ScheduleTarget = (typeof SCHEDULE_TARGETS)[number];
export const REPORT_SOURCES = ['saved', 'standard'] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];
export const SCHEDULE_FORMATS = ['pdf', 'xlsx', 'csv'] as const;
export type ScheduleFormat = (typeof SCHEDULE_FORMATS)[number];
export const SCHEDULE_FREQUENCIES = ['daily', 'workdays', 'weekly', 'monthly'] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/** `dayOfPeriod` of a monthly schedule that runs on the month's last day. */
export const LAST_DAY_OF_MONTH = 31;
/** Monthly days besides the last day: 1–28 (every month has them). */
export const MAX_MONTH_DAY = 28;
export const MAX_SCHEDULES_PER_USER = 50;
export const MAX_RECIPIENT_USERS = 50;
export const MAX_RECIPIENT_ROLES = 20;
/** Most people one run emails (role members included); the rest are left out and logged. */
export const MAX_RECIPIENTS_PER_RUN = 200;
/** Rows of a dashboard list widget in the PDF (the widget on screen shows 10). */
export const DASHBOARD_LIST_ROWS = 25;
/** Due schedules one sweep runs; the next sweep takes the rest. */
export const SWEEP_BATCH = 20;
export const SCHEDULE_ENGINE = 'schedule';
export const SCHEDULE_EMAIL_KIND = 'scheduled_report';
export const RUN_OUTCOMES = ['done', 'partial', 'failed', 'skipped'] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export interface ScheduleTiming {
    frequency: ScheduleFrequency;
    /** weekly: 1 (Monday) … 7 (Sunday); monthly: 1–28 or LAST_DAY_OF_MONTH; null otherwise. */
    dayOfPeriod: number | null;
    /** 0–23, business time zone. */
    hour: number;
}

export interface ScheduleRecipients {
    users: string[];
    roleIds: number[];
}

/** ISO weekday of a `YYYY-MM-DD`: 1 Monday … 7 Sunday. */
export function isoWeekday(day: string): number {
    const d = new Date(`${day}T00:00:00Z`).getUTCDay();
    return d === 0 ? 7 : d;
}

/** The last day of `day`'s month (28–31). */
export function lastDayOfMonth(day: string): number {
    const [y, m] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Whether the schedule sends on `day`. `isWorkday` answers for `workdays` (Admin › Business Hours and holidays). */
export function sendsOn(timing: ScheduleTiming, day: string, isWorkday: (day: string) => boolean): boolean {
    switch (timing.frequency) {
        case 'daily':
            return true;
        case 'workdays':
            return isWorkday(day);
        case 'weekly':
            return isoWeekday(day) === timing.dayOfPeriod;
        case 'monthly': {
            const dom = Number(day.slice(8, 10));
            const wanted = timing.dayOfPeriod === LAST_DAY_OF_MONTH ? lastDayOfMonth(day) : timing.dayOfPeriod;
            return dom === wanted;
        }
    }
}

/** The first send time strictly after `after` (null when none within ~13 months: no working day at all). Pure. */
export function nextRunAfter(timing: ScheduleTiming, after: Date, timeZone: string, isWorkday: (day: string) => boolean): Date | null {
    let day = zonedDayOf(after, timeZone);
    for (let i = 0; i < 400; i += 1, day = addDays(day, 1)) {
        if (!sendsOn(timing, day, isWorkday)) continue;
        const at = zonedWallClockToInstant(`${day}T${String(timing.hour).padStart(2, '0')}:00`, timeZone);
        if (at.getTime() > after.getTime()) return at;
    }
    return null;
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** "Every Monday at 09:00", "On the last day of every month at 18:00". */
export function describeTiming(timing: ScheduleTiming): string {
    const at = `at ${String(timing.hour).padStart(2, '0')}:00`;
    switch (timing.frequency) {
        case 'daily':
            return `Every day ${at}`;
        case 'workdays':
            return `Every working day ${at}`;
        case 'weekly':
            return `Every ${WEEKDAY_NAMES[(timing.dayOfPeriod ?? 1) - 1] ?? 'week'} ${at}`;
        case 'monthly':
            return timing.dayOfPeriod === LAST_DAY_OF_MONTH ? `On the last day of every month ${at}` : `On the ${ordinal(timing.dayOfPeriod ?? 1)} of every month ${at}`;
    }
}

export type RecipientStatus = 'sent' | 'skipped' | 'failed';

export interface RecipientResult {
    username: string;
    status: RecipientStatus;
    /** What happened ("Emailed asha@…", "No records", "No Export right on Leads", the error). */
    message: string;
}

/** done: every recipient got it or had nothing to get; skipped: nobody was emailed and nothing failed. Pure. */
export function runOutcome(results: readonly RecipientResult[]): RunOutcome {
    const sent = results.filter((r) => r.status === 'sent').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    if (failed === 0) return sent > 0 ? 'done' : 'skipped';
    return sent > 0 ? 'partial' : 'failed';
}

/** "3 of 4 people emailed, 1 failed". */
export function runSummary(results: readonly RecipientResult[]): string {
    if (results.length === 0) return 'Nobody to email';
    const sent = results.filter((r) => r.status === 'sent').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const base = `${sent} of ${results.length} ${results.length === 1 ? 'person' : 'people'} emailed`;
    return failed ? `${base}, ${failed} failed` : base;
}
