/**
 * Job schedules (admin plan SYS-01, Jira CRM-334): when the scheduled background jobs run, in the business time zone.
 * Mirrors backend `modules/jobs/jobSchedules.setting.ts` (setting `system.jobSchedules`, Monitoring area).
 */

export const JOB_SCHEDULES_SETTING_KEY = 'system.jobSchedules';

export interface JobSchedules {
    morningSummary: { enabled: boolean; time: string; /** 0 = Sunday … 6 = Saturday */ days: number[] };
    reminderSweep: { start: string; end: string; everyMinutes: number };
    nightly: { time: string };
    calendarSync: { start: string; end: string; pollMinutes: number };
}

/** Minutes between reminder checks an admin may pick. */
export const SWEEP_MINUTE_STEPS = [5, 10, 15, 20, 30, 60] as const;
/** Minutes between calendar pulls (values that divide 60, backend POLL_MINUTE_STEPS). */
export const POLL_MINUTE_STEPS = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60] as const;
/** The latest time the night jobs may start. */
export const NIGHTLY_LATEST = '05:00';

/** The night jobs in the order they run, with their minutes after the night start (backend NIGHTLY_OFFSETS). */
export const NIGHTLY_JOBS = [
    { offset: 0, label: 'Lead Rating ageing', text: 'Hot and Warm leads cool down after their days without activity.' },
    { offset: 10, label: 'Audit log fingerprint', text: 'Saves the day’s audit ledger digest for Verify integrity.' },
    { offset: 15, label: 'Reminder maintenance', text: 'Clears old notifications and email log rows, re-arms reminders and extends recurring activities.' },
    { offset: 20, label: 'Calendar nightly run', text: 'Reconciles calendars, retries failed links and checks connections.' },
] as const;

/** Monday first, as the week is shown in the CRM. */
export const SCHEDULE_DAYS: { day: number; short: string; name: string }[] = [
    { day: 1, short: 'Mon', name: 'Monday' },
    { day: 2, short: 'Tue', name: 'Tuesday' },
    { day: 3, short: 'Wed', name: 'Wednesday' },
    { day: 4, short: 'Thu', name: 'Thursday' },
    { day: 5, short: 'Fri', name: 'Friday' },
    { day: 6, short: 'Sat', name: 'Saturday' },
    { day: 0, short: 'Sun', name: 'Sunday' },
];

/** `07:30` → 450 (`24:00` → 1440). */
export const clockMinutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** 450 → `07:30`, wrapping past midnight. */
export const minutesClock = (minutes: number): string => {
    const m = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
