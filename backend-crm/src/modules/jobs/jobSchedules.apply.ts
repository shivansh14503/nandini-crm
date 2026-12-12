import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { auditLedgerQueue, calendarSyncQueue, isQueueAvailable, leadRatingQueue, mailQueue, remindersQueue } from '../../jobs/queues.js';
import { CALENDAR_SYNC_JOBS, NIGHTLY_SCHEDULER as CALENDAR_NIGHTLY_SCHEDULER, POLL_SCHEDULER as CALENDAR_POLL_SCHEDULER } from '../calendar-sync/sync.constants.js';
import { HELPDESK_MAIL_JOB, HELPDESK_MAIL_PATTERN } from '../email-to-ticket/emailToTicket.constants.js';
import { settingsService } from '../settings/settings.service.js';
import { JOB_SCHEDULES_SETTING, jobSchedules, morningCron, nightlyCron, setJobSchedulesSnapshot, windowCron, type JobSchedules } from './jobSchedules.setting.js';

/**
 * Applies the job schedules (SYS-01, jobSchedules.setting.ts) to the BullMQ job schedulers. One scheduler per job for
 * every process (BullMQ runs each occurrence once), stored in Redis, so upserting them from any process moves them
 * for all: an admin's save does it at once in the API; each worker does it again on every Redis `ready` after reading
 * the setting, so a restart never brings back an old time.
 */

export const REMINDER_SWEEP_SCHEDULER = 'reminder-sweep';
export const REMINDER_NIGHTLY_SCHEDULER = 'reminder-nightly';
export const MORNING_SUMMARY_SCHEDULER = 'morning-summary';
export const LEAD_RATING_SCHEDULER = 'lead-rating-ageing';
export const AUDIT_DIGEST_SCHEDULER = 'audit-ledger-digest';

/** How often every process re-reads the setting (another process's save reaches this one's snapshot within this). */
const REFRESH_MS = 60_000;

/** Reads the setting into this process's snapshot and returns it. Never throws: an unreadable setting keeps the snapshot. */
export async function refreshJobSchedules(): Promise<JobSchedules> {
    try {
        setJobSchedulesSnapshot(await settingsService.read(JOB_SCHEDULES_SETTING));
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Job schedules could not be read; keeping the ones in force');
    }
    return jobSchedules();
}

let timer: NodeJS.Timeout | undefined;

export function startJobSchedulesRefresh(): void {
    void refreshJobSchedules();
    timer ??= setInterval(() => void refreshJobSchedules(), REFRESH_MS);
    timer.unref();
}

export function stopJobSchedulesRefresh(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
}

const tz = () => ENV.BUSINESS_TIMEZONE;

/** The schedulers of each queue, from a schedules value. Each throws when Redis refuses (the caller logs). */
export const SCHEDULE_QUEUES = {
    async reminders(value: JobSchedules) {
        const { start, end, everyMinutes } = value.reminderSweep;
        await remindersQueue().upsertJobScheduler(REMINDER_SWEEP_SCHEDULER, { pattern: windowCron(start, end, everyMinutes), tz: tz() }, { name: 'sweep' });
        await remindersQueue().upsertJobScheduler(REMINDER_NIGHTLY_SCHEDULER, { pattern: nightlyCron(value.nightly, 'reminders'), tz: tz() }, { name: 'nightly' });
    },
    async morningSummary(value: JobSchedules) {
        if (value.morningSummary.enabled) {
            await mailQueue().upsertJobScheduler(MORNING_SUMMARY_SCHEDULER, { pattern: morningCron(value.morningSummary), tz: tz() }, { name: 'morning' });
        } else {
            await mailQueue().removeJobScheduler(MORNING_SUMMARY_SCHEDULER);
        }
    },
    async leadRating(value: JobSchedules) {
        await leadRatingQueue().upsertJobScheduler(LEAD_RATING_SCHEDULER, { pattern: nightlyCron(value.nightly, 'leadRating'), tz: tz() }, { name: 'age-ratings' });
    },
    async auditDigest(value: JobSchedules) {
        await auditLedgerQueue().upsertJobScheduler(AUDIT_DIGEST_SCHEDULER, { pattern: nightlyCron(value.nightly, 'auditDigest'), tz: tz() }, { name: 'digest' });
    },
    async calendar(value: JobSchedules) {
        const queue = calendarSyncQueue();
        await queue.upsertJobScheduler(CALENDAR_POLL_SCHEDULER, { pattern: windowCron(value.calendarSync.start, value.calendarSync.end, value.calendarSync.pollMinutes), tz: tz() }, { name: CALENDAR_SYNC_JOBS.poll });
        await queue.upsertJobScheduler(CALENDAR_NIGHTLY_SCHEDULER, { pattern: nightlyCron(value.nightly, 'calendar'), tz: tz() }, { name: CALENDAR_SYNC_JOBS.nightly });
        // Support mailboxes (SVC-02 email to ticket): ticks every 2 minutes day and night; outside the calendar sync hours
        // only the half-hour ticks read anything (runHelpdeskMailTick).
        await queue.upsertJobScheduler(HELPDESK_MAIL_JOB, { pattern: HELPDESK_MAIL_PATTERN, tz: tz() }, { name: HELPDESK_MAIL_JOB });
    },
} satisfies Record<string, (value: JobSchedules) => Promise<void>>;

export type ScheduledQueue = keyof typeof SCHEDULE_QUEUES;

/**
 * A worker's schedulers from the saved setting (read first, so a restart uses the latest save). Throws when Redis
 * refuses; workers call it from their Redis `ready` step, which logs.
 */
export async function scheduleQueue(queue: ScheduledQueue): Promise<void> {
    await SCHEDULE_QUEUES[queue](await refreshJobSchedules());
}

/** After a save or reset (`afterChange`): this process's snapshot, then every scheduler. Never throws. */
export async function applyJobSchedules(value: JobSchedules): Promise<void> {
    setJobSchedulesSnapshot(value);
    if (!isQueueAvailable()) {
        logger.warn('Redis is unavailable: the new job schedules apply when the workers reconnect');
        return;
    }
    for (const [queue, apply] of Object.entries(SCHEDULE_QUEUES)) {
        try {
            await apply(value);
        } catch (err) {
            logger.warn({ queue, err: (err as Error).message }, 'Could not re-schedule a job; it moves when its worker reconnects');
        }
    }
}
