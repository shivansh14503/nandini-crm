/**
 * Standalone worker process: `npm run worker`. Run it alongside the API with RUN_WORKERS=false on the API
 * so imports don't compete with request handling for CPU.
 */
import { logger } from '../config/logger.js';
import { connectDatabase, prisma } from '../config/prisma.js';
import { connectRedis, redis } from '../config/redis.js';
import { startMassActionResume, stopMassActionResume } from '../modules/mass-actions/massAction.service.js';
import { startRecordMergeResume, stopRecordMergeResume } from '../modules/record-merge/recordMerge.runner.js';
import '../modules/record-merge/recordMerge.undo.js';
import { startImportRunSweep, stopImportRunSweep } from '../modules/imports/importRun.sweep.js';
import { startSecurityAlertSweep, stopSecurityAlertSweep } from '../modules/security-alerts/securityAlert.sweep.js';
import { startSystemHealthCheck, stopSystemHealthCheck } from '../modules/system-health/systemHealth.check.js';
import { startRecycleBinPurge, stopRecycleBinPurge } from '../modules/recycle-bin/recycleBin.purge.js';
import { dropUnreadCountsOnRedisReady } from '../modules/notifications/notification.producer.js';
import { startMailConfigRefresh, stopMailConfigRefresh } from '../modules/email/email.settings.js';
import { startJobSchedulesRefresh, stopJobSchedulesRefresh } from '../modules/jobs/jobSchedules.apply.js';
import { startConnectorRefresh, stopConnectorRefresh } from '../modules/integrations/connector.store.js';
import { startIndiamartPulls, stopIndiamartPulls } from '../modules/integrations/indiamart.pull.js';
import { closeMail } from '../services/mail.service.js';
import { closeQueues } from './queues.js';
import { startWorkers, stopWorkers } from './workers/index.js';

async function main(): Promise<void> {
    // Reminders write notifications: unread counts invalidated while Redis was unreachable are dropped on reconnect.
    dropUnreadCountsOnRedisReady();
    connectRedis();
    await connectDatabase();
    startMailConfigRefresh();
    // Job schedules (SYS-01): this process's snapshot of the setting, refreshed every minute.
    startJobSchedulesRefresh();
    startConnectorRefresh();
    startWorkers();
    // Mass updates a restart or a crash interrupted carry on (checked now and every 30 s), also when the API runs
    // without workers.
    startMassActionResume();
    // Record merges (DAT-02): stalled background merges / undos carry on, and finished merges get their second
    // straggler sweep (checked now and every 30 s).
    startRecordMergeResume();
    // Import history (DAT-04): imports a restart or a crash cut short are marked interrupted (now and every minute).
    startImportRunSweep();
    // Security alerts (SEC-12): the minute sweep of failed sign-ins and deletes (one process at a time with Redis).
    startSecurityAlertSweep();
    // Storage and backup warnings (DAT-07 / DAT-08): the hourly check (one process at a time with Redis).
    startSystemHealthCheck();
    // Recycle bin (DAT-06): the purge of records deleted longer ago than the setting's days (one process at a time).
    startRecycleBinPurge();
    // IndiaMART (INT-01): the minute check whether a pull is due (one pull at a time across processes).
    startIndiamartPulls();

    let stopping = false;
    const shutdown = async (signal: string) => {
        if (stopping) return;
        stopping = true;
        logger.info({ signal }, 'Stopping workers');
        stopMassActionResume();
        stopRecordMergeResume();
        stopImportRunSweep();
        stopSecurityAlertSweep();
        stopSystemHealthCheck();
        stopRecycleBinPurge();
        stopIndiamartPulls();
        await stopWorkers();
        closeMail();
        stopMailConfigRefresh();
        stopJobSchedulesRefresh();
        await stopConnectorRefresh();
        await Promise.allSettled([closeQueues(), prisma.$disconnect(), redis.quit()]);
        process.exit(0);
    };
    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err: Error) => {
    logger.fatal({ err: err.message }, 'Worker process failed to start');
    process.exit(1);
});
