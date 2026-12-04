import { Worker } from 'bullmq';
import { logger } from '../../config/logger.js';
import { runRecordMergeJob } from '../../modules/record-merge/recordMerge.runner.js';
import '../../modules/record-merge/recordMerge.undo.js';
import { createQueueConnection, QUEUE_NAMES } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

export interface RecordMergeJobData {
    mergeId: string;
}

/**
 * Record merges and undos above the inline limit (DAT-02). The job only names the run: the RecordMerge row holds the
 * phase, the progress and the manifest, and `runRecordMergeJob` claims it (a second job for the same run does nothing
 * while the first is alive). Merges of different records may run side by side.
 */
export function startRecordMergeWorker(): Worker<RecordMergeJobData> {
    const worker = new Worker<RecordMergeJobData>(QUEUE_NAMES.recordMerge, (job) => runRecordMergeJob(job.data.mergeId), {
        connection: createQueueConnection(),
        concurrency: 2,
    });
    const warn = throttledLogger();
    worker.on('failed', (job, err) => logger.error({ mergeId: job?.data.mergeId, err: err.message }, 'Record merge job failed'));
    worker.on('error', (err) => warn(err.message, 'Record merge worker error'));
    return worker;
}
