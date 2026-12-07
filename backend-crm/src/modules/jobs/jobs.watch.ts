import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { formatExpiry } from '../auth/inviteEmail.render.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { monitoringAdmins, type AlertRecipient } from '../security-alerts/securityAlert.service.js';
import { readWorkers } from './jobs.heartbeat.js';
import { workersDownStep } from './jobs.rules.js';
import { JOBS_ENTITY_MODULE } from './jobsLinks.js';

/**
 * The "workers not running" watch (SYS-02; docs/system-design.md §3.6c). In the API process, every WATCH_MS from
 * FIRST_WATCH_DELAY_MS after start-up (a deploy restarting the worker process gets that much grace), with Redis up:
 *   - a live worker beat clears the outage (Redis keys DOWN_SINCE_KEY / ALERTED_KEY);
 *   - no live beat starts one (`SET NX` of the last beat seen, else now) and, once it lasts WORKERS_DOWN_ALERT_MS, rings the bell of
 *     every Monitoring admin (`workers_down`, opens Admin › Jobs Monitor), once per outage across API processes
 *     (`SET NX` of ALERTED_KEY). The bell, not email: queued email itself waits for a worker.
 * Without Redis nothing runs at all (no queue, no worker), and the page says so. Never throws (logs).
 */

export const WATCH_MS = 60 * 1000;
export const FIRST_WATCH_DELAY_MS = 2 * 60 * 1000;
export const DOWN_SINCE_KEY = 'jobs:workers:down-since';
export const ALERTED_KEY = 'jobs:workers:alerted';
const KEY_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface WatchDeps {
    redisReady(): boolean;
    /** Live worker processes, and the newest beat of any (live or stopped) seen in the last day. */
    workers(): Promise<{ live: number; lastBeatAt: string | null }>;
    /** Stores `start` as the outage's start unless one is stored; returns the stored start. */
    markDown(start: string): Promise<string | null>;
    clearDown(): Promise<void>;
    /** True for the one caller that may announce this outage. */
    claimAlert(downSince: string): Promise<boolean>;
    recipients(): Promise<AlertRecipient[]>;
    notify(rows: NotificationInput[]): Promise<unknown>;
    now(): Date;
}

/** Bell rows of an outage: one per recipient. Pure. */
export function workersDownNotifications(downSince: Date, recipients: readonly AlertRecipient[], timeZone: string): NotificationInput[] {
    const since = formatExpiry(downSince, timeZone);
    return recipients.map((r) => ({
        username: r.username,
        kind: 'workers_down',
        title: 'Background jobs are not running',
        body: `No worker has checked in since ${since}. Imports, exports, emails, reminders and automation wait in their queues until a worker runs again. Open Jobs Monitor for details.`,
        entityModule: JOBS_ENTITY_MODULE,
        entityId: null,
        actor: 'system',
        dedupeKey: `workers_down:${downSince.toISOString()}:${r.username.toLowerCase()}`,
    }));
}

export type WatchResult = 'skipped' | 'ok' | 'waiting' | 'alerted' | 'quiet';

/** One check. Never throws (logs). */
export async function watchOnce(deps: WatchDeps): Promise<WatchResult> {
    try {
        if (!deps.redisReady()) return 'skipped';
        const { live, lastBeatAt } = await deps.workers();
        const now = deps.now();
        if (live > 0) {
            await deps.clearDown();
            return 'ok';
        }
        const stored = await deps.markDown(lastBeatAt ?? now.toISOString());
        const downSince = stored ? new Date(stored) : null;
        if (!downSince || Number.isNaN(downSince.getTime())) return 'waiting';
        if (workersDownStep({ liveWorkers: live, downSince, now }) !== 'alert') return 'waiting';
        if (!(await deps.claimAlert(downSince.toISOString()))) return 'quiet';
        logger.error({ downSince: downSince.toISOString() }, 'Background workers are not running');
        await deps.notify(workersDownNotifications(downSince, await deps.recipients(), ENV.BUSINESS_TIMEZONE));
        return 'alerted';
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Workers watch failed');
        return 'skipped';
    }
}

const liveDeps: WatchDeps = {
    redisReady: isRedisReady,
    async workers() {
        const all = await readWorkers();
        return { live: all.filter((w) => w.live).length, lastBeatAt: all[0]?.lastBeatAt ?? null };
    },
    async markDown(start) {
        await redis.set(DOWN_SINCE_KEY, start, 'EX', KEY_TTL_SECONDS, 'NX');
        return redis.get(DOWN_SINCE_KEY);
    },
    async clearDown() {
        await redis.del(DOWN_SINCE_KEY, ALERTED_KEY);
    },
    claimAlert: async (downSince) => (await redis.set(ALERTED_KEY, downSince, 'EX', KEY_TTL_SECONDS, 'NX')) === 'OK',
    recipients: monitoringAdmins,
    notify: (rows) => notify(rows),
    now: () => new Date(),
};

/** When the current outage started (ISO), or null when none is recorded. Null without Redis. */
export async function workersDownSince(): Promise<string | null> {
    if (!isRedisReady()) return null;
    return redis.get(DOWN_SINCE_KEY);
}

let firstTimer: NodeJS.Timeout | undefined;
let watchTimer: NodeJS.Timeout | undefined;
let watching = false;

async function tick(): Promise<void> {
    if (watching) return;
    watching = true;
    try {
        await watchOnce(liveDeps);
    } finally {
        watching = false;
    }
}

/** In the API, from start-up: a check after FIRST_WATCH_DELAY_MS, then every WATCH_MS. */
export function startWorkersWatch(): void {
    if (firstTimer || watchTimer) return;
    firstTimer = setTimeout(() => {
        firstTimer = undefined;
        void tick();
        watchTimer = setInterval(() => void tick(), WATCH_MS);
        watchTimer.unref();
    }, FIRST_WATCH_DELAY_MS);
    firstTimer.unref();
}

export function stopWorkersWatch(): void {
    clearTimeout(firstTimer);
    clearInterval(watchTimer);
    firstTimer = undefined;
    watchTimer = undefined;
}
