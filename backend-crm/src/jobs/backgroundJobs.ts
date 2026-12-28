/**
 * The background side of the backend (code review P4): the BullMQ workers and the recurring sweeps that answer no
 * request. Started by the standalone worker process (`npm run worker` / `worker:prod`, src/jobs/worker.ts) and by the
 * API only while RUN_WORKERS=true (the default, one process for everything). With RUN_WORKERS=false the API only
 * answers requests; run the worker process beside it.
 *
 * Every sweep is safe in several processes at once (atomic claims, conditional writes or a Redis `SET NX` per run),
 * so an API with RUN_WORKERS=true next to a worker process does no harm.
 */
import { startHandOverSweep, stopHandOverSweep } from '../modules/employee-360/employee360.giveBack.js';
import { startImportRunSweep, stopImportRunSweep } from '../modules/imports/importRun.sweep.js';
import { startIndiamartPulls, stopIndiamartPulls } from '../modules/integrations/indiamart.pull.js';
import { startMassActionResume, stopMassActionResume } from '../modules/mass-actions/massAction.service.js';
import { startRecordMergeResume, stopRecordMergeResume } from '../modules/record-merge/recordMerge.runner.js';
import '../modules/record-merge/recordMerge.undo.js';
import { startRecycleBinPurge, stopRecycleBinPurge } from '../modules/recycle-bin/recycleBin.purge.js';
import { startSecurityAlertSweep, stopSecurityAlertSweep } from '../modules/security-alerts/securityAlert.sweep.js';
import { startSystemHealthCheck, stopSystemHealthCheck } from '../modules/system-health/systemHealth.check.js';
import { startWorkers, stopWorkers } from './workers/index.js';

/** Starts the workers and the sweeps. Call once the database is connected (Redis may still be connecting). */
export function startBackgroundJobs(): void {
    startWorkers();
    // Mass updates a restart or a crash interrupted (Admin › Data › Mass Update) carry on from their last chunk
    // (checked now and every 30 s).
    startMassActionResume();
    // Record merges (DAT-02): stalled background merges / undos carry on, and finished merges get their second
    // straggler sweep 20 s after they finished (checked now and every 30 s, with or without Redis).
    startRecordMergeResume();
    // Import history (DAT-04): queued / running imports silent for 5 minutes with no live job become `interrupted`
    // (checked now and every minute, with or without Redis; imports are never resumed).
    startImportRunSweep();
    // Security alerts (SEC-12): failed sign-ins and deletes recounted every minute (one process at a time with Redis).
    startSecurityAlertSweep();
    // Storage and backup warnings (DAT-07 / DAT-08): checked every hour from 2 minutes after start-up (one process at
    // a time with Redis).
    startSystemHealthCheck();
    // Recycle bin (DAT-06): records deleted longer ago than the setting's days are deleted for good, every 6 hours
    // (one process at a time with Redis; nothing when the setting is Never).
    startRecycleBinPurge();
    // Work handed over while somebody is away (CRM-747): goes back on their first working day, checked every 10 minutes
    // (one process at a time with Redis).
    startHandOverSweep();
    // IndiaMART (INT-01): checks every minute whether a pull is due (one pull at a time across processes).
    startIndiamartPulls();
}

/** At shutdown: the sweeps first, then the workers finish their current jobs. */
export async function stopBackgroundJobs(): Promise<void> {
    stopMassActionResume();
    stopRecordMergeResume();
    stopImportRunSweep();
    stopSecurityAlertSweep();
    stopSystemHealthCheck();
    stopRecycleBinPurge();
    stopHandOverSweep();
    stopIndiamartPulls();
    await stopWorkers();
}
