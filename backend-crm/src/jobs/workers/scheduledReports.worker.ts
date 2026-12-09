import { Worker } from 'bullmq';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { sweepDueSchedules } from '../../modules/report-schedules/schedule.runner.js';
import { createQueueConnection, isQueueAvailable, QUEUE_NAMES, scheduledReportsQueue } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

const SWEEP_SCHEDULER = 'scheduled-reports-sweep';
/** Every 15 minutes in the business time zone: a schedule's hour is sent in the sweep at or after it. */
const SWEEP_PATTERN = '*/15 * * * *';

/**
 * `crm-scheduled-reports` worker (RPT-04): the sweep emails the schedules that are due (schedule.runner.ts). Concurrency
 * 1 per process; several processes are safe (each schedule is claimed by a conditional update of its next send time).
 * Without Redis nothing is sent until it is back; then each missed schedule is sent once.
 */
export function startScheduledReportsWorker(): Worker {
    const worker = new Worker(QUEUE_NAMES.scheduledReports, () => sweepDueSchedules(), { connection: createQueueConnection(), concurrency: 1 });
    const warn = throttledLogger();
    worker.on('failed', (job, err) => warn(err.message, `Scheduled reports ${job?.name ?? ''} job failed`));
    worker.on('error', (err) => warn(err.message, 'Scheduled reports worker error'));
    void schedule();
    return worker;
}

async function schedule(): Promise<void> {
    if (!isQueueAvailable()) {
        logger.warn('Redis is unavailable: scheduled reports are not sent until it is back');
        return;
    }
    try {
        await scheduledReportsQueue().upsertJobScheduler(SWEEP_SCHEDULER, { pattern: SWEEP_PATTERN, tz: ENV.BUSINESS_TIMEZONE }, { name: 'sweep' });
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Could not schedule the scheduled reports sweep');
    }
}
