import { Worker, type Job } from 'bullmq';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { processRecordEvents, purgeRecordEvents, RECORD_EVENT_BATCH, workerIdentity } from '../../modules/record-events/recordEvents.service.js';
import { ruleRunsService } from '../../modules/auto-assignment/ruleRuns.service.js';
import { createQueueConnection, isQueueAvailable, QUEUE_NAMES, recordEventsQueue } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';
import { purgeConnectorUsage } from '../../modules/integrations/connector.store.js';
import { purgeIndiamartHistory } from '../../modules/integrations/indiamart.pull.js';
import { purgeWebFormSubmissions } from '../../modules/web-forms/webForm.service.js';
import { registerRecordEventHandler, recordEventHandlers } from '../../modules/record-events/recordEvents.handlers.js';
import { runQueuedWorkflows, sweepTimedRules, workflowRecordEventHandler } from '../../modules/workflows/workflow.engine.js';
import { approvalRecordEventHandler, sweepApprovals } from '../../modules/approvals/approval.engine.js';
import { sweepSla } from '../../modules/sla/sla.engine.js';

const DRAIN_SCHEDULER = 'record-events-drain';
const PURGE_SCHEDULER = 'record-events-purge';
const DATES_SCHEDULER = 'workflow-dates';
const APPROVALS_SCHEDULER = 'approval-reminders';
const SLA_SCHEDULER = 'sla-timers';
const DRAIN_EVERY_MS = 10_000;
/** 03:30 every day in the business timezone. */
const PURGE_PATTERN = '30 3 * * *';
/** Workflow date rules (AUT-01): every 15 minutes, each rule from its own hour. */
const DATES_PATTERN = '*/15 * * * *';
/** Approval reminders and escalation (AUT-03): every 15 minutes, counted in business hours. */
const APPROVALS_PATTERN = '5-59/15 * * * *';
/** SLA warnings, breaches and escalation (AUT-04): every 15 minutes. */
const SLA_PATTERN = '10-59/15 * * * *';
/** One drain run handles at most this many batches, so a backlog never holds the worker for long. */
const MAX_BATCHES_PER_RUN = 20;

/** Processes batches until the outbox is empty (or the per-run cap). */
export async function drainRecordEvents(workerId = workerIdentity()): Promise<{ batches: number; done: number; retried: number; failed: number }> {
    const total = { batches: 0, done: 0, retried: 0, failed: 0 };
    for (let i = 0; i < MAX_BATCHES_PER_RUN; i++) {
        const result = await processRecordEvents(workerId);
        if (result.claimed === 0) break;
        total.batches++;
        total.done += result.done;
        total.retried += result.retried;
        total.failed += result.failed;
        if (result.claimed < RECORD_EVENT_BATCH) break;
    }
    return total;
}

/**
 * `crm-events` worker (admin plan F-03): `drain` every 10 s hands pending record events to the rule engines (the
 * workflow rules of AUT-01, the approvals of AUT-03), then runs the workflow runs that are due (a Wait over, a queued
 * Run workflow; CRM-637), `dates` every 15 minutes runs the workflow date and scheduled rules, `approvals`
 * every 15 minutes sends approval reminders and escalations, `sla` every 15 minutes sends SLA warnings and breach
 * notices and runs breach actions, `purge` nightly deletes old events. Concurrency 1 per process; several processes are safe (claims use READPAST).
 * Without Redis nothing schedules a drain: events wait in the outbox until Redis is back.
 */
export function startRecordEventsWorker(): Worker {
    const workerId = workerIdentity();
    // The engines that react to record events: workflow rules (AUT-01), then approvals (AUT-03), which see what a rule changed.
    for (const handler of [workflowRecordEventHandler, approvalRecordEventHandler]) {
        if (!recordEventHandlers().some((h) => h.name === handler.name)) registerRecordEventHandler(handler);
    }
    const worker = new Worker(
        QUEUE_NAMES.recordEvents,
        async (job: Job) => {
            // The nightly purge also drops rule runs past their 180 days (F-05 run log), connector usage past 400 (INT-07)
            // IndiaMART's run log (runs 90 days, enquiries 400; INT-01) and web form submissions past 400 days (SAL-05).
            if (job.name === 'purge') {
                return {
                    purged: await purgeRecordEvents(),
                    ruleRunsPurged: await ruleRunsService.purgeOld(),
                    connectorUsagePurged: await purgeConnectorUsage(),
                    indiamartPurged: await purgeIndiamartHistory(),
                    webFormSubmissionsPurged: await purgeWebFormSubmissions(),
                };
            }
            if (job.name === 'dates') return sweepTimedRules();
            if (job.name === 'approvals') return sweepApprovals();
            if (job.name === 'sla') return sweepSla();
            const drained = await drainRecordEvents(workerId);
            // Then the workflow runs whose time has come: paused ones after a Wait, queued ones of Run workflow.
            return { ...drained, workflows: await runQueuedWorkflows() };
        },
        { connection: createQueueConnection(), concurrency: 1 },
    );
    const warn = throttledLogger();
    worker.on('failed', (job, err) => warn(err.message, `Record events ${job?.name ?? ''} job failed`));
    worker.on('error', (err) => warn(err.message, 'Record events worker error'));
    void schedule();
    return worker;
}

async function schedule(): Promise<void> {
    if (!isQueueAvailable()) {
        logger.warn('Redis is unavailable: record events wait in the outbox until it is back');
        return;
    }
    try {
        const queue = recordEventsQueue();
        await queue.upsertJobScheduler(DRAIN_SCHEDULER, { every: DRAIN_EVERY_MS }, { name: 'drain' });
        await queue.upsertJobScheduler(PURGE_SCHEDULER, { pattern: PURGE_PATTERN, tz: ENV.BUSINESS_TIMEZONE }, { name: 'purge' });
        await queue.upsertJobScheduler(DATES_SCHEDULER, { pattern: DATES_PATTERN, tz: ENV.BUSINESS_TIMEZONE }, { name: 'dates' });
        await queue.upsertJobScheduler(APPROVALS_SCHEDULER, { pattern: APPROVALS_PATTERN, tz: ENV.BUSINESS_TIMEZONE }, { name: 'approvals' });
        await queue.upsertJobScheduler(SLA_SCHEDULER, { pattern: SLA_PATTERN, tz: ENV.BUSINESS_TIMEZONE }, { name: 'sla' });
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Could not schedule the record events worker');
    }
}
