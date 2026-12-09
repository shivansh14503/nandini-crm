import type { Worker } from 'bullmq';
import { logger } from '../../config/logger.js';
import { startWorkerHeartbeat, stopWorkerHeartbeat } from '../../modules/jobs/jobs.heartbeat.js';
import { startAuditWorker } from './audit.worker.js';
import { startAuditExportWorker } from './auditExport.worker.js';
import { startAuditLedgerWorker } from './auditLedger.worker.js';
import { startCalendarSyncWorker } from './calendarSync.worker.js';
import { startImportWorker } from './import.worker.js';
import { startImportUndoWorker } from './importUndo.worker.js';
import { startLeadRatingWorker } from './leadRating.worker.js';
import { startMailWorker } from './mail.worker.js';
import { startMassActionWorker } from './massAction.worker.js';
import { startRecordEventsWorker } from './recordEvents.worker.js';
import { startRecordMergeWorker } from './recordMerge.worker.js';
import { startRemindersWorker } from './reminders.worker.js';
import { startScheduledReportsWorker } from './scheduledReports.worker.js';

let running: Worker[] = [];

/**
 * Starts the import, audit, audit export / ledger, Lead Rating, reminders (notifications), mail (morning summary
 * email), calendar sync, record events, mass update, record merge, import undo and scheduled reports workers, in the API process (RUN_WORKERS=true) or standalone via src/jobs/worker.ts,
 * and the heartbeat that tells Admin › Jobs Monitor this process works them (modules/jobs/jobs.heartbeat.ts).
 */
export function startWorkers(): void {
    if (running.length > 0) return;
    running = [
        startImportWorker(),
        startAuditWorker(),
        startAuditExportWorker(),
        startAuditLedgerWorker(),
        startLeadRatingWorker(),
        startRemindersWorker(),
        startMailWorker(),
        startCalendarSyncWorker(),
        startRecordEventsWorker(),
        startMassActionWorker(),
        startRecordMergeWorker(),
        startImportUndoWorker(),
        startScheduledReportsWorker(),
    ];
    startWorkerHeartbeat(running.map((worker) => worker.name));
    logger.info('Background workers started (import, audit, audit export, audit ledger, lead rating, reminders, mail, calendar sync, record events, mass update, record merge, import undo, scheduled reports)');
}

/** Lets in-flight jobs finish, then disconnects. */
export async function stopWorkers(): Promise<void> {
    await stopWorkerHeartbeat();
    await Promise.allSettled(running.map((worker) => worker.close()));
    running = [];
}
