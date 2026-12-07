import type { Job, JobType, Queue } from 'bullmq';
import { logger } from '../../config/logger.js';
import { isQueueAvailable, QUEUE_NAMES } from '../../jobs/queues.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { readWorkers, type WorkerState } from './jobs.heartbeat.js';
import { isJobQueueKey, JOB_QUEUE_KEYS, JOB_QUEUES, type JobQueueKey } from './jobs.queues.js';
import { JOB_PAGE_SIZE, jobCounts, pageRanges, scheduleText, stackHead, type JobCounts, type JobState, type ListSegment } from './jobs.rules.js';
import type { JobListQuery } from './jobs.validator.js';
import { workersDownSince } from './jobs.watch.js';

/**
 * Admin › Jobs Monitor (SYS-02, Jira CRM-288): every BullMQ queue with its counts, schedules and last run, the jobs of
 * one list, Retry / Remove of a job and Pause / Resume of a queue; the worker processes from their heartbeat. Job data
 * is never shown (it can hold people's details); a failed job shows its error and the head of its stack trace. Every
 * change is audited (JobQueue, id = the queue key). Redis calls give up after REDIS_TIMEOUT_MS.
 */

const REDIS_TIMEOUT_MS = 5_000;
const MAX_SCHEDULES = 20;

export interface JobScheduleDto {
    name: string;
    /** `Every 10 seconds`, `Daily at 00:15 (Asia/Kolkata)`, `Cron …`. */
    repeat: string;
    /** ISO instant of the next run, '' when unknown. */
    nextRunAt: string;
}

export interface JobQueueDto {
    key: JobQueueKey;
    label: string;
    description: string;
    paused: boolean;
    counts: JobCounts;
    schedules: JobScheduleDto[];
    /** The newest finished or failed job still kept; null when none is. */
    lastRun: { name: string; outcome: 'completed' | 'failed'; at: string } | null;
    /** Set when this queue could not be read (the rest of the page still loads). */
    error: string;
}

export interface WorkerDto {
    host: string;
    pid: number;
    startedAt: string;
    lastBeatAt: string;
    live: boolean;
    /** Queue keys the process works. */
    queues: JobQueueKey[];
}

export interface JobsOverviewDto {
    /** False while Redis can't be reached: no queue and no worker runs (imports and exports then work inside the request). */
    available: boolean;
    checkedAt: string;
    workers: WorkerDto[];
    /** With no live worker: when the last one was seen (ISO), '' when none was ever seen. */
    downSince: string;
    queues: JobQueueDto[];
}

export interface JobDto {
    id: string;
    name: string;
    state: JobState;
    addedAt: string;
    /** Delayed jobs: when they are due. */
    runAt: string;
    startedAt: string;
    finishedAt: string;
    attempts: number;
    maxAttempts: number;
    error: string;
    stack: string;
}

export interface JobPageDto {
    items: JobDto[];
    total: number;
    page: number;
    pageSize: number;
}

const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : '');

function withTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([
        promise,
        new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Redis did not answer in time')), REDIS_TIMEOUT_MS);
        }),
    ]).finally(() => clearTimeout(timer));
}

function requireQueues(): void {
    if (!isQueueAvailable()) throw new HttpError('Background jobs are off: Redis can’t be reached.', 503, { code: 'JOBS_UNAVAILABLE' });
}

const QUEUE_KEY_BY_NAME = new Map<string, JobQueueKey>(JOB_QUEUE_KEYS.map((key) => [QUEUE_NAMES[key], key]));

/** BullMQ queue name → page key; names with no entry (an older process) are left out. */
const queueKeysOf = (names: readonly string[]): JobQueueKey[] => names.map((name) => QUEUE_KEY_BY_NAME.get(name)).filter((key): key is JobQueueKey => Boolean(key));

export const toWorkerDto = (w: WorkerState): WorkerDto => ({ host: w.host, pid: w.pid, startedAt: w.startedAt, lastBeatAt: w.lastBeatAt, live: w.live, queues: queueKeysOf(w.queues) });

/** A job as the page shows it: no data, the error and stack head of a failed one. */
export function toJobDto(job: Pick<Job, 'id' | 'name' | 'timestamp' | 'delay' | 'processedOn' | 'finishedOn' | 'attemptsMade' | 'opts' | 'failedReason' | 'stacktrace'>, state: JobState): JobDto {
    return {
        id: job.id ?? '',
        name: job.name,
        state,
        addedAt: iso(job.timestamp),
        runAt: state === 'delayed' ? iso(job.timestamp + (job.delay ?? 0)) : '',
        startedAt: iso(job.processedOn),
        finishedAt: iso(job.finishedOn),
        attempts: job.attemptsMade ?? 0,
        maxAttempts: job.opts?.attempts ?? 1,
        error: job.failedReason ?? '',
        stack: state === 'failed' ? stackHead(job.stacktrace) : '',
    };
}

async function lastRunOf(queue: Queue): Promise<JobQueueDto['lastRun']> {
    const [completed] = await queue.getJobs(['completed'], 0, 0, false);
    const [failed] = await queue.getJobs(['failed'], 0, 0, false);
    const candidates = [
        completed?.finishedOn ? { name: completed.name, outcome: 'completed' as const, at: completed.finishedOn } : null,
        failed?.finishedOn ? { name: failed.name, outcome: 'failed' as const, at: failed.finishedOn } : null,
    ].filter((run) => run !== null);
    const last = candidates.sort((a, b) => b.at - a.at)[0];
    return last ? { name: last.name, outcome: last.outcome, at: iso(last.at) } : null;
}

async function queueOverview(key: JobQueueKey): Promise<JobQueueDto> {
    const entry = JOB_QUEUES[key];
    const base: JobQueueDto = { key, label: entry.label, description: entry.description, paused: false, counts: jobCounts({}), schedules: [], lastRun: null, error: '' };
    try {
        const queue = entry.queue();
        const [raw, paused, schedulers, lastRun] = await withTimeout(
            Promise.all([
                queue.getJobCounts('wait', 'prioritized', 'active', 'delayed', 'failed', 'completed'),
                queue.isPaused(),
                queue.getJobSchedulers(0, MAX_SCHEDULES - 1, true),
                lastRunOf(queue),
            ]),
        );
        return {
            ...base,
            paused,
            counts: jobCounts(raw),
            schedules: schedulers.map((s) => ({ name: s.name, repeat: scheduleText(s), nextRunAt: iso(s.next) })),
            lastRun,
        };
    } catch (err) {
        logger.warn({ queue: key, err: (err as Error).message }, 'Jobs monitor could not read a queue');
        return { ...base, error: 'Could not read this queue.' };
    }
}

/** The BullMQ lists behind a page list, in the order the page reads them, and how many each holds. */
async function segmentsOf(queue: Queue, state: JobState): Promise<{ segments: ListSegment[]; asc: boolean }> {
    if (state === 'waiting') {
        const raw = await queue.getJobCounts('prioritized', 'wait');
        // Prioritized jobs run first, then the wait list (a paused queue keeps its jobs there), oldest first.
        return {
            segments: [
                { type: 'prioritized', count: raw.prioritized ?? 0 },
                { type: 'wait', count: raw.wait ?? 0 },
            ],
            asc: true,
        };
    }
    const raw = await queue.getJobCounts(state);
    // Finished and failed: newest first; running and delayed: next first.
    return { segments: [{ type: state, count: raw[state] ?? 0 }], asc: state === 'active' || state === 'delayed' };
}

function queueOf(key: string): { key: JobQueueKey; queue: Queue } {
    if (!isJobQueueKey(key)) throw new HttpError('There is no such queue.', 404, { code: 'QUEUE_NOT_FOUND' });
    return { key, queue: JOB_QUEUES[key].queue() };
}

async function jobOf(queue: Queue, id: string): Promise<Job> {
    const job = await withTimeout(queue.getJob(id));
    if (!job) throw new HttpError('This job is no longer there. It may have finished or been removed.', 404, { code: 'JOB_NOT_FOUND' });
    return job;
}

async function audit(entry: Omit<AuditEntry, 'entityType' | 'changedBy'>, user: AuthUser): Promise<void> {
    try {
        const label = isJobQueueKey(entry.entityId) ? `${JOB_QUEUES[entry.entityId].label} queue` : entry.entityId;
        await auditService.write({ ...entry, entityType: 'JobQueue', changedBy: user.username, changes: { _meta: { label }, ...(entry.changes as object) } });
    } catch (err) {
        logger.error({ err: (err as Error).message, queue: entry.entityId }, 'Jobs monitor change could not be audited');
    }
}

export const jobsService = {
    async overview(): Promise<JobsOverviewDto> {
        const checkedAt = new Date().toISOString();
        const empty = JOB_QUEUE_KEYS.map((key): JobQueueDto => ({ key, label: JOB_QUEUES[key].label, description: JOB_QUEUES[key].description, paused: false, counts: jobCounts({}), schedules: [], lastRun: null, error: '' }));
        if (!isQueueAvailable()) return { available: false, checkedAt, workers: [], downSince: '', queues: empty };
        const [workers, downSince, queues] = await Promise.all([
            withTimeout(readWorkers()).catch((err: Error) => {
                logger.warn({ err: err.message }, 'Jobs monitor could not read the worker heartbeats');
                return [] as WorkerState[];
            }),
            withTimeout(workersDownSince()).catch(() => null),
            Promise.all(JOB_QUEUE_KEYS.map(queueOverview)),
        ]);
        const anyLive = workers.some((w) => w.live);
        return {
            available: true,
            checkedAt,
            workers: workers.map(toWorkerDto),
            downSince: anyLive ? '' : (downSince ?? workers[0]?.lastBeatAt ?? ''),
            queues,
        };
    },

    async jobs(key: string, query: JobListQuery): Promise<JobPageDto> {
        requireQueues();
        const { queue } = queueOf(key);
        const { state, page } = query;
        const { segments, asc } = await withTimeout(segmentsOf(queue, state));
        const total = segments.reduce((sum, s) => sum + s.count, 0);
        const items: JobDto[] = [];
        for (const range of pageRanges(segments, (page - 1) * JOB_PAGE_SIZE, JOB_PAGE_SIZE)) {
            const jobs = await withTimeout(queue.getJobs([range.type as JobType], range.start, range.end, asc));
            items.push(...jobs.filter(Boolean).map((job) => toJobDto(job, state)));
        }
        return { items, total, page, pageSize: JOB_PAGE_SIZE };
    },

    /** Runs a failed job again (409 JOB_NOT_FAILED otherwise). */
    async retry(key: string, id: string, user: AuthUser): Promise<void> {
        requireQueues();
        const { key: queueKey, queue } = queueOf(key);
        const job = await jobOf(queue, id);
        if ((await withTimeout(job.getState())) !== 'failed') throw new HttpError('Only a failed job can be retried.', 409, { code: 'JOB_NOT_FAILED' });
        await withTimeout(job.retry('failed'));
        await audit({ entityId: queueKey, action: 'UPDATE', changes: { retryJob: { id, name: job.name } } }, user);
    },

    /** Deletes a job that isn't running (409 JOB_RUNNING while a worker has it). */
    async remove(key: string, id: string, user: AuthUser): Promise<void> {
        requireQueues();
        const { key: queueKey, queue } = queueOf(key);
        const job = await jobOf(queue, id);
        const state = await withTimeout(job.getState());
        if (state === 'active') throw new HttpError('This job is running. Remove it once it has finished or failed.', 409, { code: 'JOB_RUNNING' });
        await withTimeout(job.remove());
        await audit({ entityId: queueKey, action: 'UPDATE', changes: { removeJob: { id, name: job.name, state } } }, user);
    },

    /** Pauses or resumes a queue for every worker: running jobs finish, waiting ones stay until it is resumed. */
    async setPaused(key: string, paused: boolean, user: AuthUser): Promise<JobQueueDto> {
        requireQueues();
        const { key: queueKey, queue } = queueOf(key);
        const was = await withTimeout(queue.isPaused());
        if (was !== paused) {
            await withTimeout(paused ? queue.pause() : queue.resume());
            await audit({ entityId: queueKey, action: 'UPDATE', changes: { paused: { from: was, to: paused } } }, user);
        }
        return queueOverview(queueKey);
    },
};
