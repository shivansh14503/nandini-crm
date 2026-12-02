import { Worker } from 'bullmq';
import { logger } from '../../config/logger.js';
import { runMassAction } from '../../modules/mass-actions/massAction.service.js';
import { createQueueConnection, QUEUE_NAMES } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

export interface MassActionJobData {
    runId: string;
}

/**
 * Mass updates (Admin › Data › Mass Update, DAT-03), one at a time. The job only names the run: the MassAction row
 * holds the frozen ids, the progress and the outcome, and `runMassAction` claims it (a second job for the same run
 * does nothing while the first is alive).
 */
export function startMassActionWorker(): Worker<MassActionJobData> {
    const worker = new Worker<MassActionJobData>(QUEUE_NAMES.massAction, (job) => runMassAction(job.data.runId), {
        connection: createQueueConnection(),
        concurrency: 1,
    });
    const warn = throttledLogger();
    worker.on('failed', (job, err) => logger.error({ runId: job?.data.runId, err: err.message }, 'Mass update job failed'));
    worker.on('error', (err) => warn(err.message, 'Mass update worker error'));
    return worker;
}
