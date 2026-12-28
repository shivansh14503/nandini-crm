import { Worker, type Job } from 'bullmq';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { redis } from '../../config/redis.js';
import { armPendingReminders, deliverActivityReminder, runNightlyMaintenance, runReminderSweep } from '../../modules/notifications/notification.reminders.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { activitySeriesService } from '../../modules/activities/activity.series.js';
import { insideWindow, jobSchedules } from '../../modules/jobs/jobSchedules.setting.js';
import { scheduleQueue } from '../../modules/jobs/jobSchedules.apply.js';
import { rememberHealth } from '../../modules/customer-360/customer360.history.js';
import { runPulseNightly } from '../../modules/pulse/pulse.history.js';
import { deleteOldOpens } from '../../modules/security-alerts/recordOpens.js';
import { forgetOldDevices } from '../../modules/security-alerts/signInDevice.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { createQueueConnection, isQueueAvailable, QUEUE_NAMES } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

/**
 * Reminders and notifications (docs/system-design.md §5.1): the `crm-reminders` queue.
 *   remind   delayed job per activity reminder, fires at `remindAt` (added after every committed activity save)
 *   sweep    scheduler 'reminder-sweep', every 15 minutes 07:00–22:00 by default (Admin › Jobs Monitor › Schedules,
 *            SYS-01): missed reminders + contract renewals
 *   nightly  scheduler 'reminder-nightly', night start + 15 minutes (default 00:20): notification / email log retention + re-arm pending reminders (the
 *            calendar steps and the follow-up activity backfill it ran until P2-3b moved to the calendar sync worker's
 *            'calendar-nightly' at 00:25, calendarSync.worker.ts); then recurring activities (Calendar Phase 4,
 *            activity.series.ts `runNightly`): extend the series horizons and mark occurrences entering the calendar
 *            sync window; then Pulse's daily totals and retention (pulse.history.ts `runPulseNightly`), and the retention of
 *            opened records and devices (security-alerts/recordOpens.ts, signInDevice.ts); then every customer's health of
 *            the month (customer-360/customer360.history.ts `rememberHealth`). Rides the same 00:20 database wake
 * All in the business timezone. Every Redis `ready` (start-up and each reconnect) upserts the schedulers, re-arms
 * pending reminders and runs one sweep. While Redis is down a one-minute in-process tick does the sweep instead; it
 * does nothing while Redis is up, so the database is only queried when something is due. The morning summary email
 * has its own queue and worker (mail.worker.ts), so SMTP trouble never delays a reminder.
 */

/** The no-Redis fallback checks this often. */
const FALLBACK_TICK_MS = 60_000;

const ORIGIN = { source: 'JOB', route: 'job:reminders' } as const;

/** Inside the reminder check hours at `now` (business timezone). */
function insideReminderHours(now: Date): boolean {
    const [hh, mm] = instantToZonedWallClock(now, ENV.BUSINESS_TIMEZONE).slice(11, 16).split(':').map(Number);
    const { start, end } = jobSchedules().reminderSweep;
    return insideWindow(hh * 60 + mm, start, end);
}

/** A nightly step that fails never undoes the ones before it or stops the ones after it. */
const failed = (step: string) => (err: Error) => {
    logger.warn({ err: err.message }, `${step} failed; the next night tries again`);
    return null;
};

async function processJob(job: Job): Promise<unknown> {
    return runWithAuditOrigin(ORIGIN, async () => {
        switch (job.name) {
            case 'remind': {
                const activityId = typeof job.data?.activityId === 'string' ? job.data.activityId : '';
                return activityId ? deliverActivityReminder(activityId) : null;
            }
            case 'sweep':
                // The scheduler ticks over whole hours; a tick before the start or after the end minute does nothing.
                return insideReminderHours(new Date()) ? runReminderSweep() : null;
            case 'nightly': {
                const maintenance = await runNightlyMaintenance();
                // Recurring activities ride the same wake; a failure here never undoes the maintenance above.
                const series = await activitySeriesService.runNightly().catch(failed('Recurring activities nightly step'));
                // So do Pulse's daily totals and retention (CRM-686): a missed night is made up by the next one.
                const pulse = await runPulseNightly().catch(failed('Pulse nightly step'));
                // And what the unusual use alerts compare with (CRM-712).
                const recordOpens = await deleteOldOpens().catch(failed('Deleting old opened records'));
                const devices = await forgetOldDevices().catch(failed('Forgetting unused devices'));
                // And how every customer stands this month (Customer 360, CRM-718).
                const customerHealth = await rememberHealth().catch(failed('Customer health nightly step'));
                return { ...maintenance, series, pulse, recordOpens, devices, customerHealth };
            }
            default:
                logger.warn({ job: job.name }, 'Unknown reminders job');
                return null;
        }
    });
}

const step = async (label: string, fn: () => Promise<unknown>) => {
    try {
        await fn();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, label);
    }
};

let recovering = false;

/** On every Redis `ready`: schedulers, re-arm, one catch-up sweep. */
async function recover(): Promise<void> {
    if (recovering) return;
    recovering = true;
    try {
        await runWithAuditOrigin(ORIGIN, async () => {
            await step('Could not schedule the reminder jobs', () => scheduleQueue('reminders'));
            await step('Could not re-arm pending reminders', () => armPendingReminders());
            await step('Catch-up reminder sweep failed', () => runReminderSweep());
        });
    } finally {
        recovering = false;
    }
}

let ticking = false;

/** Without Redis: sweep every minute; with Redis: nothing. */
async function fallbackTick(): Promise<void> {
    if (ticking || isQueueAvailable()) return;
    ticking = true;
    try {
        await runWithAuditOrigin(ORIGIN, async () => {
            await step('Reminder sweep (Redis unavailable) failed', () => runReminderSweep());
        });
    } finally {
        ticking = false;
    }
}

export function startRemindersWorker(): Worker {
    const worker = new Worker(QUEUE_NAMES.reminders, processJob, { connection: createQueueConnection(), concurrency: 1 });
    const warn = throttledLogger();
    worker.on('failed', (job, err) =>
        logger.error({ job: job?.name, jobId: job?.id, attempts: job?.attemptsMade, err: err.message }, 'Reminders job failed'),
    );
    worker.on('error', (err) => warn(err.message, 'Reminders worker error'));

    // The shared client emits `ready` on start-up and after every reconnect; the worker may start before it is ready.
    const onReady = () => void recover();
    redis.on('ready', onReady);
    if (isQueueAvailable()) onReady();
    else logger.warn('Redis is unavailable: reminders fall back to a once-a-minute database check until it is back');

    const timer = setInterval(() => void fallbackTick(), FALLBACK_TICK_MS);
    timer.unref();
    worker.once('closing', () => {
        clearInterval(timer);
        redis.off('ready', onReady);
    });
    return worker;
}
