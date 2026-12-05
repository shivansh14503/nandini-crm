import { Worker } from 'bullmq';
import { logger } from '../../config/logger.js';
import { redis } from '../../config/redis.js';
import { importCancelKey, processImport, type ImportJobData, type ImportResult } from '../../modules/imports/import.processor.js';
import { importRunStore, runFromJob, type ImportRunStore } from '../../modules/imports/importRun.store.js';
import { createQueueConnection, QUEUE_NAMES } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

/** An ImportRun write that must not stop the import (DAT-04: the history is best effort). */
async function quietRun(importId: string, step: string, write: () => Promise<unknown>): Promise<void> {
    try {
        await write();
    } catch (err) {
        logger.warn({ importId, err: (err as Error).message }, `Import run ${step} could not be saved`);
    }
}

/**
 * Runs one import job. Its ImportRun (DAT-04) is made from the job data when the job was queued before the table
 * existed (`ensureRun`); `processImport` marks it running, writes its progress and outcome; an error marks it failed.
 */
export async function runImportJob(
    data: ImportJobData,
    hooks: Parameters<typeof processImport>[1],
    deps: { store: Pick<ImportRunStore, 'ensureRun' | 'fail'>; process: typeof processImport } = { store: importRunStore, process: processImport },
): Promise<ImportResult> {
    await quietRun(data.importId, 'ensure', () => deps.store.ensureRun(runFromJob(data)));
    try {
        return await deps.process(data, hooks);
    } catch (err) {
        await quietRun(data.importId, 'fail', () => deps.store.fail(data.importId, (err as Error).message || 'The import stopped with an error.'));
        throw err;
    }
}

/** One import at a time: rows run in serializable transactions, so parallel imports would only contend. */
export function startImportWorker(): Worker<ImportJobData, ImportResult> {
    const worker = new Worker<ImportJobData, ImportResult>(
        QUEUE_NAMES.import,
        (job) =>
            runImportJob(job.data, {
                // Live counts (processed / created / failed) for the wizard's progress screen.
                onProgress: (progress) => job.updateProgress({ ...progress }),
                // The owner's Cancel (POST /api/import/jobs/:importId/cancel) sets this key; a Redis hiccup never stops an import.
                shouldCancel: async () => (await redis.exists(importCancelKey(job.data.importId)).catch(() => 0)) === 1,
            }),
        { connection: createQueueConnection(), concurrency: 1 },
    );
    const warn = throttledLogger();
    worker.on('failed', (job, err) => logger.error({ importId: job?.id, err: err.message }, 'Import job failed'));
    worker.on('error', (err) => warn(err.message, 'Import worker error'));
    return worker;
}
