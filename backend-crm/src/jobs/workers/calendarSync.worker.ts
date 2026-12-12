import { DelayedError, Worker, type Job } from 'bullmq';
import { logger } from '../../config/logger.js';
import { redis } from '../../config/redis.js';
import { checkConnection } from '../../modules/calendar-sync/calendarAccess.js';
import {
    CALENDAR_SYNC_JOBS,
    LEASE_RETRY_DELAY_MS,
    PULL_REASONS,
    WORKER_HEARTBEAT_EVERY_MS,
    type PullReason,
} from '../../modules/calendar-sync/sync.constants.js';
import { runCalendarNightly, runCalendarPoll, runEnrolled, runFallbackTick, sweepOutbox } from '../../modules/calendar-sync/sync.maintenance.js';
import { isWatchOp, runWatchJob } from '../../modules/calendar-sync/sync.channels.js';
import { pullConnection, type PullResult } from '../../modules/calendar-sync/sync.pull.js';
import { markPushExhausted, pushLink, type PushResult } from '../../modules/calendar-sync/sync.push.js';
import { rsvpRetryDelay, runRsvp } from '../../modules/calendar-sync/sync.rsvp.js';
import { checkConference, markConferenceExhausted } from '../../modules/calendar-sync/sync.conference.js';
import { scheduleQueue } from '../../modules/jobs/jobSchedules.apply.js';
import { pullAgainIfNotified } from '../../modules/calendar-sync/webhook.service.js';
import { writeWorkerHeartbeat } from '../../modules/calendar-sync/workerHeartbeat.js';
import { EMAIL_LOG_JOB } from '../../modules/email-log/emailLog.constants.js';
import { runEmailLogJob } from '../../modules/email-log/emailLog.ingest.js';
import { HELPDESK_MAIL_JOB } from '../../modules/email-to-ticket/emailToTicket.constants.js';
import { runHelpdeskMailTick } from '../../modules/email-to-ticket/emailToTicket.engine.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { createQueueConnection, isQueueAvailable, QUEUE_NAMES } from '../queues.js';
import { throttledLogger } from './throttledLogger.js';

/**
 * Calendar sync (Calendar Phase 2 spec §10, docs/system-design.md §5.4): the `crm-calendar-sync` queue.
 *   push      one link (`push-<linkId>-<dirtyAtMs>`, the sweep adds `-s<minute>`), after a CRM save and by the sweep
 *   enrolled  a connection row reached `ok`, first time or after an error
 *             (`enrolled-<connectionId>-<enrolledAtMs>-r<readyAtMs>`): push its dirty links
 *   check     a connection health check (`check-<connectionId>-<minute>`): new enrolments and due re-checks
 *   conference  read an event again until its video link is ready (`conference-<linkId>-<request>-<attempt>`, 5 s
 *             apart, at most 5 tries; Calendar Phase 3 P3-1)
 *   pull      calendar → CRM changes of one connection (`pull-<connectionId>-<10 s bucket>`, P2-5): poll fan-out,
 *             Sync now, the calendar page, the nightly Outlook re-baseline; one attempt (the next poll retries).
 *             On-demand pulls get `…-<ms>` when the bucket's job already started or finished (pending-only rule)
 *   watch     a webhook channel of one connection (`watch-<connectionId>-<op>-<minute>`, P2-7): ensure | renew |
 *             recreate | stop (Graph lifecycle notifications)
 *   rsvp      a colleague's CRM reply sent to their calendar copy (`rsvp-<activityId>-<username>-<respondedAtMs>`,
 *             P2-8, sync.rsvp.ts); transient failures retried by the queue
 *   poll      scheduler 'calendar-poll', every few minutes (default 5) inside the calendar sync hours (default
 *             07:00–22:00; Admin › Jobs Monitor › Schedules, SYS-01):
 *             a pull per synced person (with webhooks live, every CALENDAR_POLL_MINUTES_WITH_WEBHOOKS for people whose
 *             channel is healthy) + outbox sweep + due checks + up to 20 webhook channels created / renewed
 *   email-log one mailbox's email logging run (`email-log-<user tag>-<bucket>`, Calendar Phase 4), queued by the poll
 *   helpdesk-mail  scheduler 'helpdesk-mail', every 2 minutes (every 30 outside the sync hours): the helpdesk teams' support mailboxes
 *             (SVC-02 email to ticket, at most 10 per run)
 *   nightly   scheduler 'calendar-nightly', night start + 20 minutes (default 00:25): reconcile + due checks + admin digest (from the reminders worker),
 *             the follow-up activity backfill (from the reminders worker), error-link retries, client secrets
 *             expiring, expired leases cleared, stale video links failed (P3-1), Outlook delta windows
 *             re-baselined, webhook channels (P2-7), imported meetings auto-completed (P2-8), logged-email
 *             retention (Calendar Phase 4)
 * All in the business timezone. A push that finds the connection's lease taken, or the provider rate-limiting, moves
 * itself back without spending an attempt. Every Redis `ready` upserts the schedulers and runs one outbox sweep. While
 * Redis is down a one-minute tick runs due checks, pushes due links and pulls due people in-process inside the sync
 * hours only. A
 * heartbeat key (`calendar:worker:heartbeat`, 2 min TTL, Redis only) tells Admin › Integrations the worker is
 * alive. CALENDAR_SYNC_ENABLED=false skips push / enrolled / the sweep; checks and the nightly connection steps run.
 */

const FALLBACK_TICK_MS = 60_000;
const ORIGIN = { source: 'JOB', route: 'job:calendar-sync' } as const;

const idOf = (data: unknown, key: string): string => {
    const value = (data as Record<string, unknown> | null)?.[key];
    return typeof value === 'string' ? value : '';
};

/** When a push that couldn't run now should run again (ms from now), or null when it is finished. Pure. */
export function pushRetryDelay(result: PushResult, random: () => number = Math.random): number | null {
    if (result.status === 'busy') return LEASE_RETRY_DELAY_MS + Math.floor(random() * 2_000);
    if (result.status === 'rate_limited') return Math.max(1_000, result.retryAfterMs) + Math.floor(random() * 1_000);
    return null;
}

/** When a pull that couldn't run now should run again (ms from now), or null. Pure. */
export function pullRetryDelay(result: PullResult, random: () => number = Math.random): number | null {
    if (result.status === 'busy') return LEASE_RETRY_DELAY_MS + Math.floor(random() * 2_000);
    if (result.status === 'rate_limited') return Math.max(1_000, result.retryAfterMs) + Math.floor(random() * 1_000);
    return null;
}

/** Re-exported for the worker tests (the in-process reply runner uses the same delays, P2-8). */
export { rsvpRetryDelay };

const reasonOf = (data: unknown): PullReason => {
    const value = (data as Record<string, unknown> | null)?.reason;
    return typeof value === 'string' && (PULL_REASONS as readonly string[]).includes(value) ? (value as PullReason) : 'poll';
};

/** Whether a failed job used its last attempt. Pure. */
export const isLastAttempt = (job: Pick<Job, 'attemptsMade' | 'opts'>): boolean => job.attemptsMade >= (job.opts.attempts ?? 1);

export async function processCalendarJob(job: Job, token?: string): Promise<unknown> {
    return runWithAuditOrigin(ORIGIN, async () => {
        switch (job.name) {
            case CALENDAR_SYNC_JOBS.push: {
                const linkId = idOf(job.data, 'linkId');
                if (!linkId) return null;
                const result = await pushLink(linkId);
                const delay = pushRetryDelay(result);
                if (delay !== null) {
                    // Not an attempt: the lease holder or the provider asked us to wait.
                    await job.moveToDelayed(Date.now() + delay, token);
                    throw new DelayedError();
                }
                return result;
            }
            case CALENDAR_SYNC_JOBS.enrolled: {
                const connectionId = idOf(job.data, 'connectionId');
                return connectionId ? runEnrolled(connectionId) : null;
            }
            case CALENDAR_SYNC_JOBS.pull: {
                const connectionId = idOf(job.data, 'connectionId');
                if (!connectionId) return null;
                const startedAt = new Date();
                const result = await pullConnection(connectionId, reasonOf(job.data));
                const delay = pullRetryDelay(result);
                if (delay !== null) {
                    // Not an attempt: a push / pull of the same calendar holds the lease, or the provider asked to wait.
                    await job.moveToDelayed(Date.now() + delay, token);
                    throw new DelayedError();
                }
                // D26 (P2-7): a webhook that arrived while this pull ran gets one more pull.
                if (result.status === 'done') await pullAgainIfNotified(connectionId, startedAt).catch(() => false);
                return result;
            }
            case CALENDAR_SYNC_JOBS.watch: {
                const connectionId = idOf(job.data, 'connectionId');
                const op = (job.data as Record<string, unknown> | null)?.op;
                return connectionId && isWatchOp(op) ? { outcome: await runWatchJob(connectionId, op) } : null;
            }
            case CALENDAR_SYNC_JOBS.rsvp: {
                const activityId = idOf(job.data, 'activityId');
                const username = idOf(job.data, 'username');
                if (!activityId || !username) return null;
                const result = await runRsvp(activityId, username);
                const delay = rsvpRetryDelay(result);
                if (delay !== null) {
                    // Not an attempt: the lease holder or the provider asked us to wait.
                    await job.moveToDelayed(Date.now() + delay, token);
                    throw new DelayedError();
                }
                return result;
            }
            case CALENDAR_SYNC_JOBS.check: {
                const connectionId = idOf(job.data, 'connectionId');
                return connectionId ? { outcome: await checkConnection(connectionId) } : null;
            }
            case CALENDAR_SYNC_JOBS.conference: {
                const linkId = idOf(job.data, 'linkId');
                const data = job.data as { request?: unknown; attempt?: unknown };
                if (!linkId || typeof data.request !== 'number' || typeof data.attempt !== 'number') return null;
                return { outcome: await checkConference({ linkId, request: data.request, attempt: data.attempt }) };
            }
            case EMAIL_LOG_JOB:
                // Calendar Phase 4: one mailbox's email logging run (emailLog.ingest.ts).
                return runEmailLogJob(job.data);
            case HELPDESK_MAIL_JOB:
                // SVC-02: the support mailboxes of the helpdesk teams (emailToTicket.engine.ts).
                return runHelpdeskMailTick();
            case CALENDAR_SYNC_JOBS.poll:
                return runCalendarPoll();
            case CALENDAR_SYNC_JOBS.nightly:
                return runCalendarNightly();
            default:
                logger.warn({ job: job.name }, 'Unknown calendar sync job');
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

/** On every Redis `ready`: schedulers and one outbox sweep (pushes the fallback tick didn't get to). */
async function recover(): Promise<void> {
    if (recovering) return;
    recovering = true;
    try {
        await runWithAuditOrigin(ORIGIN, async () => {
            await step('Could not schedule the calendar sync jobs', () => scheduleQueue('calendar'));
            await step('Calendar outbox sweep after Redis came back failed', () => sweepOutbox());
        });
    } finally {
        recovering = false;
    }
}

let ticking = false;

async function fallbackTick(): Promise<void> {
    if (ticking || isQueueAvailable()) return;
    ticking = true;
    try {
        await runWithAuditOrigin(ORIGIN, async () => {
            await step('Calendar sync (Redis unavailable) failed', () => runFallbackTick());
            // Support mailboxes: every 2 minutes inside the sync hours (each mailbox's nextRunAt), every 30 outside them.
            await step('Email to ticket (Redis unavailable) failed', () => runHelpdeskMailTick());
        });
    } finally {
        ticking = false;
    }
}

export function startCalendarSyncWorker(): Worker {
    const worker = new Worker(QUEUE_NAMES.calendarSync, processCalendarJob, {
        connection: createQueueConnection(),
        concurrency: 4,
        limiter: { max: 10, duration: 1_000 },
    });
    const warn = throttledLogger();
    worker.on('failed', (job, err) => {
        logger.error({ job: job?.name, jobId: job?.id, attempts: job?.attemptsMade, err: err.message }, 'Calendar sync job failed');
        if (job?.name === CALENDAR_SYNC_JOBS.push && isLastAttempt(job)) {
            void markPushExhausted(idOf(job.data, 'linkId')).catch((e: Error) => logger.warn({ err: e.message }, 'Could not mark a calendar push as failed'));
        }
        // P3-1: a video link check that failed on every attempt (the database, not the provider) gives up for good.
        if (job?.name === CALENDAR_SYNC_JOBS.conference && isLastAttempt(job)) {
            void markConferenceExhausted(job.data as { linkId?: string; request?: number }).catch((e: Error) => logger.warn({ err: e.message }, 'Could not mark a video link check as failed'));
        }
    });
    worker.on('error', (err) => warn(err.message, 'Calendar sync worker error'));

    const onReady = () => {
        void recover();
        void writeWorkerHeartbeat();
    };
    redis.on('ready', onReady);
    if (isQueueAvailable()) onReady();
    else logger.warn('Redis is unavailable: calendar pushes and pulls fall back to a once-a-minute in-process check (inside the sync hours) until it is back');

    const tick = setInterval(() => void fallbackTick(), FALLBACK_TICK_MS);
    tick.unref();
    const beat = setInterval(() => void writeWorkerHeartbeat(), WORKER_HEARTBEAT_EVERY_MS);
    beat.unref();
    worker.once('closing', () => {
        clearInterval(tick);
        clearInterval(beat);
        redis.off('ready', onReady);
    });
    return worker;
}
