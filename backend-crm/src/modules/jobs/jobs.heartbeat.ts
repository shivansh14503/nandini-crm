import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { logger } from '../../config/logger.js';
import { isRedisReady, redis } from '../../config/redis.js';

/**
 * Worker heartbeat (SYS-02 jobs monitor): every process that runs the background workers (the API with RUN_WORKERS=true,
 * or `npm run worker`) writes a beat to the Redis hash WORKERS_KEY every HEARTBEAT_MS, one field per process. A beat
 * older than BEAT_STALE_MS means that process stopped; stopped beats are kept for BEAT_KEEP_MS (the page shows when
 * they were last seen), then dropped. A clean shutdown removes its own field at once.
 */

export const WORKERS_KEY = 'jobs:workers';
export const HEARTBEAT_MS = 30_000;
/** Three missed beats: the process is gone. */
export const BEAT_STALE_MS = 90_000;
export const BEAT_KEEP_MS = 24 * 60 * 60 * 1000;

export interface WorkerBeat {
    id: string;
    host: string;
    pid: number;
    /** ISO instants. */
    startedAt: string;
    lastBeatAt: string;
    /** BullMQ names of the queues the process works. */
    queues: string[];
}

export interface WorkerState extends WorkerBeat {
    live: boolean;
}

/** Parses one hash value; null for anything unreadable. Pure. */
export function parseBeat(raw: string): WorkerBeat | null {
    try {
        const beat = JSON.parse(raw) as Partial<WorkerBeat>;
        if (typeof beat.id !== 'string' || typeof beat.host !== 'string' || typeof beat.pid !== 'number') return null;
        if (typeof beat.startedAt !== 'string' || typeof beat.lastBeatAt !== 'string' || Number.isNaN(Date.parse(beat.lastBeatAt))) return null;
        return { id: beat.id, host: beat.host, pid: beat.pid, startedAt: beat.startedAt, lastBeatAt: beat.lastBeatAt, queues: Array.isArray(beat.queues) ? beat.queues.map(String) : [] };
    } catch {
        return null;
    }
}

/**
 * The hash's beats as worker states, live ones first (then the most recent), and the fields to drop: unreadable ones
 * and beats older than BEAT_KEEP_MS. Pure.
 */
export function workerStates(hash: Record<string, string>, now: Date): { workers: WorkerState[]; expired: string[] } {
    const workers: WorkerState[] = [];
    const expired: string[] = [];
    for (const [field, raw] of Object.entries(hash)) {
        const beat = parseBeat(raw);
        const age = beat ? now.getTime() - Date.parse(beat.lastBeatAt) : Infinity;
        if (!beat || age > BEAT_KEEP_MS) {
            expired.push(field);
            continue;
        }
        workers.push({ ...beat, live: age <= BEAT_STALE_MS });
    }
    workers.sort((a, b) => Number(b.live) - Number(a.live) || b.lastBeatAt.localeCompare(a.lastBeatAt));
    return { workers, expired };
}

/** Every worker process seen in the last day (live or stopped); drops expired fields. Throws when Redis fails. */
export async function readWorkers(now = new Date()): Promise<WorkerState[]> {
    const { workers, expired } = workerStates(await redis.hgetall(WORKERS_KEY), now);
    if (expired.length) await redis.hdel(WORKERS_KEY, ...expired).catch(() => undefined);
    return workers;
}

let timer: NodeJS.Timeout | undefined;
let current: WorkerBeat | undefined;

async function beat(): Promise<void> {
    if (!current || !isRedisReady()) return;
    current.lastBeatAt = new Date().toISOString();
    try {
        await redis.hset(WORKERS_KEY, current.id, JSON.stringify(current));
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Worker heartbeat could not be written');
    }
}

/** From startWorkers: beats now and every HEARTBEAT_MS for the given queues. */
export function startWorkerHeartbeat(queues: readonly string[]): void {
    if (timer) return;
    const now = new Date().toISOString();
    current = { id: `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`, host: hostname(), pid: process.pid, startedAt: now, lastBeatAt: now, queues: [...queues] };
    void beat();
    timer = setInterval(() => void beat(), HEARTBEAT_MS);
    timer.unref();
}

/** From stopWorkers: stops beating and removes this process's field. */
export async function stopWorkerHeartbeat(): Promise<void> {
    clearInterval(timer);
    timer = undefined;
    const id = current?.id;
    current = undefined;
    if (id && isRedisReady()) await redis.hdel(WORKERS_KEY, id).catch(() => undefined);
}
