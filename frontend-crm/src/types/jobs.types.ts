/**
 * Admin › Jobs Monitor (SYS-02): the contract of `/api/admin/jobs` (backend modules/jobs/jobs.service.ts). Empty values
 * are `''`, never `null`.
 */

export const JOB_STATES = ['failed', 'waiting', 'active', 'delayed', 'completed'] as const;
export type JobState = (typeof JOB_STATES)[number];

/** A queue key of the backend's src/jobs/queues.ts (`import`, `mail`, …). */
export type JobQueueKey = string;

export interface JobCounts {
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
    completed: number;
}

export interface JobSchedule {
    name: string;
    /** `Every 10 seconds`, `Daily at 00:15 (Asia/Kolkata)`, `Cron …`. */
    repeat: string;
    nextRunAt: string;
}

export interface JobQueue {
    key: JobQueueKey;
    label: string;
    description: string;
    paused: boolean;
    counts: JobCounts;
    schedules: JobSchedule[];
    lastRun: { name: string; outcome: 'completed' | 'failed'; at: string } | null;
    /** Set when this queue could not be read. */
    error: string;
}

export interface JobWorker {
    host: string;
    pid: number;
    startedAt: string;
    lastBeatAt: string;
    live: boolean;
    queues: JobQueueKey[];
}

export interface JobsOverview {
    /** False while Redis can't be reached: no queue and no worker runs. */
    available: boolean;
    checkedAt: string;
    workers: JobWorker[];
    /** With no live worker: when the last one was seen, '' when none was ever seen. */
    downSince: string;
    queues: JobQueue[];
}

export interface Job {
    id: string;
    name: string;
    state: JobState;
    addedAt: string;
    runAt: string;
    startedAt: string;
    finishedAt: string;
    attempts: number;
    maxAttempts: number;
    error: string;
    stack: string;
}

export interface JobPage {
    items: Job[];
    total: number;
    page: number;
    pageSize: number;
}

/** How the page names each list (and its count). */
export const JOB_STATE_LABELS: Readonly<Record<JobState, string>> = {
    failed: 'Failed',
    waiting: 'Waiting',
    active: 'Running',
    delayed: 'Scheduled',
    completed: 'Finished',
};
