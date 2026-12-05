import { Worker } from 'bullmq';
import { logger } from '../../config/logger.js';
import { runImportUndo } from '../../modules/imports/importUndo.runner.js';
import { createQueueConnection, QUEUE_NAMES } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

export interface ImportUndoJobData {
    importId: string;
}

/**
 * "Undo this import" (DAT-04 PR D). The job only names the import: its ImportRun holds the frozen items, the cursor
 * and the counts, and `runImportUndo` claims it (a second job for the same undo does nothing while the first is alive).
 * One undo at a time (concurrency 1): undos are rare, and one at a time keeps them off each other's records.
 */
export function startImportUndoWorker(): Worker<ImportUndoJobData> {
    const worker = new Worker<ImportUndoJobData>(QUEUE_NAMES.importUndo, (job) => runImportUndo(job.data.importId), {
        connection: createQueueConnection(),
        concurrency: 1,
    });
    const warn = throttledLogger();
    worker.on('failed', (job, err) => logger.error({ importId: job?.data.importId, err: err.message }, 'Import undo job failed'));
    worker.on('error', (err) => warn(err.message, 'Import undo worker error'));
    return worker;
}
