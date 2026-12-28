import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NotificationInput } from '../notifications/notification.producer.js';
import { notificationHref } from '../notifications/notification.service.js';
import type { AlertRecipient } from '../security-alerts/securityAlert.service.js';
import { BEAT_KEEP_MS, BEAT_STALE_MS, parseBeat, workerStates, type WorkerBeat } from './jobs.heartbeat.js';
import { JOB_QUEUE_KEYS } from './jobs.queues.js';
import { everyText, jobCounts, pageRanges, scheduleText, stackHead, STACK_LINES, WORKERS_DOWN_ALERT_MS, workersDownStep } from './jobs.rules.js';
import { toJobDto, toWorkerDto } from './jobs.service.js';
import { watchOnce, workersDownNotifications, type WatchDeps } from './jobs.watch.js';
import { QUEUE_NAMES } from '../../jobs/queues.js';

const NOW = new Date('2026-12-07T10:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

const RECIPIENTS: AlertRecipient[] = [
    { username: 'Mona', role: 'Admin', email: 'mona@nandini.in', firstName: 'Mona', fullName: 'Mona Iyer' },
    { username: 'ravi', role: 'Admin', email: null, firstName: 'Ravi', fullName: 'Ravi Rao' },
];

const beat = (over: Partial<WorkerBeat> = {}): WorkerBeat => ({
    id: 'app-1:42:abcd1234',
    host: 'app-1',
    pid: 42,
    startedAt: ago(60 * 60 * 1000),
    lastBeatAt: ago(10_000),
    queues: ['crm-mail', 'crm-import'],
    ...over,
});

describe('jobs monitor queues', () => {
    it('lists every queue of src/jobs/queues.ts', () => {
        assert.deepEqual([...JOB_QUEUE_KEYS].sort(), Object.keys(QUEUE_NAMES).sort());
    });
});

describe('jobs monitor rules', () => {
    it('counts waiting as the wait list plus prioritized jobs', () => {
        assert.deepEqual(jobCounts({ wait: 3, prioritized: 2, active: 1, delayed: 4, failed: 5, completed: 6 }), { waiting: 5, active: 1, delayed: 4, failed: 5, completed: 6 });
        assert.deepEqual(jobCounts({}), { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0 });
    });

    it('words repeats', () => {
        assert.equal(everyText(10_000), '10 seconds');
        assert.equal(everyText(60_000), '1 minute');
        assert.equal(everyText(2 * 60 * 60 * 1000), '2 hours');
        assert.equal(everyText(1_500), '1500 ms');
        assert.equal(scheduleText({ every: 10_000 }), 'Every 10 seconds');
        assert.equal(scheduleText({ pattern: '15 0 * * *', tz: 'Asia/Kolkata' }), 'Daily at 00:15 (Asia/Kolkata)');
        assert.equal(scheduleText({ pattern: '*/15 * * * *' }), 'Every 15 minutes');
        assert.equal(scheduleText({ pattern: '0 9-19 * * 1-6', tz: 'Asia/Kolkata' }), 'Cron 0 9-19 * * 1-6 (Asia/Kolkata)');
        assert.equal(scheduleText({}), 'Once');
    });

    it('keeps the head of the last stack trace', () => {
        const long = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n');
        assert.equal(stackHead(['first attempt', long]).split('\n').length, STACK_LINES);
        assert.ok(stackHead(['first attempt', long]).startsWith('line 0'));
        assert.equal(stackHead(null), '');
        assert.equal(stackHead([]), '');
    });

    it('pages across lists read one after another', () => {
        const segments = [
            { type: 'prioritized', count: 3 },
            { type: 'wait', count: 30 },
        ];
        assert.deepEqual(pageRanges(segments, 0, 20), [
            { type: 'prioritized', start: 0, end: 2 },
            { type: 'wait', start: 0, end: 16 },
        ]);
        assert.deepEqual(pageRanges(segments, 20, 20), [{ type: 'wait', start: 17, end: 29 }]);
        assert.deepEqual(pageRanges(segments, 40, 20), []);
        assert.deepEqual(pageRanges([{ type: 'failed', count: 0 }], 0, 20), []);
    });

    it('alerts only after the grace period without a live worker', () => {
        assert.equal(workersDownStep({ liveWorkers: 1, downSince: new Date(ago(60 * 60 * 1000)), now: NOW }), 'ok');
        assert.equal(workersDownStep({ liveWorkers: 0, downSince: null, now: NOW }), 'waiting');
        assert.equal(workersDownStep({ liveWorkers: 0, downSince: new Date(ago(WORKERS_DOWN_ALERT_MS - 1)), now: NOW }), 'waiting');
        assert.equal(workersDownStep({ liveWorkers: 0, downSince: new Date(ago(WORKERS_DOWN_ALERT_MS)), now: NOW }), 'alert');
    });
});

describe('worker heartbeat', () => {
    it('reads beats and drops unreadable ones', () => {
        assert.deepEqual(parseBeat(JSON.stringify(beat())), beat());
        assert.equal(parseBeat('not json'), null);
        assert.equal(parseBeat(JSON.stringify({ id: 'x' })), null);
    });

    it('marks live and stopped workers, live first, and expires old beats', () => {
        const hash = {
            stopped: JSON.stringify(beat({ id: 'stopped', lastBeatAt: ago(BEAT_STALE_MS + 1) })),
            live: JSON.stringify(beat({ id: 'live' })),
            old: JSON.stringify(beat({ id: 'old', lastBeatAt: ago(BEAT_KEEP_MS + 1) })),
            broken: '{',
        };
        const { workers, expired } = workerStates(hash, NOW);
        assert.deepEqual(
            workers.map((w) => [w.id, w.live]),
            [
                ['live', true],
                ['stopped', false],
            ],
        );
        assert.deepEqual(expired.sort(), ['broken', 'old']);
    });

    it('shows queue keys, not BullMQ names', () => {
        const dto = toWorkerDto({ ...beat({ queues: ['crm-mail', 'crm-events', 'gone-queue'] }), live: true });
        assert.deepEqual(dto.queues, ['mail', 'recordEvents']);
        assert.equal('id' in dto, false);
    });
});

describe('job presentation', () => {
    const job = {
        id: '17',
        name: 'deliver',
        timestamp: Date.parse('2026-12-07T09:00:00.000Z'),
        delay: 60_000,
        processedOn: Date.parse('2026-12-07T09:01:00.000Z'),
        finishedOn: Date.parse('2026-12-07T09:01:05.000Z'),
        attemptsMade: 3,
        opts: { attempts: 3 },
        failedReason: 'SMTP refused',
        stacktrace: ['Error: SMTP refused\n    at send (mail.ts:10)'],
        data: { to: 'someone@example.com' },
    };

    it('never carries the job data', () => {
        const dto = toJobDto(job as never, 'failed');
        assert.equal(JSON.stringify(dto).includes('someone@example.com'), false);
        assert.equal(dto.error, 'SMTP refused');
        assert.ok(dto.stack.startsWith('Error: SMTP refused'));
        assert.equal(dto.attempts, 3);
        assert.equal(dto.maxAttempts, 3);
        assert.equal(dto.runAt, '');
    });

    it('gives a delayed job its due time and no stack', () => {
        const dto = toJobDto({ ...job, processedOn: undefined, finishedOn: undefined } as never, 'delayed');
        assert.equal(dto.runAt, '2026-12-07T09:01:00.000Z');
        assert.equal(dto.startedAt, '');
        assert.equal(dto.stack, '');
    });
});

describe('workers not running watch', () => {
    function deps(over: Partial<WatchDeps> & { live?: number; lastBeatAt?: string | null; redis?: boolean } = {}) {
        const state: { downSince: string | null; alerted: string | null; notified: NotificationInput[]; cleared: number } = { downSince: null, alerted: null, notified: [], cleared: 0 };
        const d: WatchDeps = {
            redisReady: () => over.redis ?? true,
            workers: async () => ({ live: over.live ?? 0, lastBeatAt: over.lastBeatAt ?? null }),
            async markDown(start) {
                state.downSince ??= start;
                return state.downSince;
            },
            async clearDown() {
                state.cleared += 1;
                state.downSince = null;
                state.alerted = null;
            },
            async claimAlert(downSince) {
                if (state.alerted) return false;
                state.alerted = downSince;
                return true;
            },
            recipients: async () => RECIPIENTS,
            async notify(rows) {
                state.notified.push(...rows);
            },
            now: () => NOW,
            ...over,
        };
        return { d, state };
    }

    it('does nothing without Redis', async () => {
        const { d, state } = deps({ redis: false });
        assert.equal(await watchOnce(d), 'skipped');
        assert.equal(state.notified.length, 0);
    });

    it('clears the outage while a worker beats', async () => {
        const { d, state } = deps({ live: 1 });
        state.downSince = ago(10 * 60 * 1000);
        assert.equal(await watchOnce(d), 'ok');
        assert.equal(state.downSince, null);
    });

    it('waits through the grace period, then rings the bell once per outage', async () => {
        const first = deps();
        assert.equal(await watchOnce(first.d), 'waiting');
        assert.equal(first.state.downSince, NOW.toISOString());

        const { d, state } = deps({ lastBeatAt: ago(WORKERS_DOWN_ALERT_MS + 1_000) });
        assert.equal(await watchOnce(d), 'alerted');
        assert.equal(state.notified.length, 2);
        assert.equal(await watchOnce(d), 'quiet');
        assert.equal(state.notified.length, 2);
    });

    it('never throws', async () => {
        const { d } = deps({
            workers: async () => {
                throw new Error('down');
            },
        });
        assert.equal(await watchOnce(d), 'skipped');
    });

    it('bell rows open Jobs Monitor, one per admin per outage', () => {
        const since = new Date(ago(5 * 60 * 1000));
        const rows = workersDownNotifications(since, RECIPIENTS, 'Asia/Kolkata');
        assert.equal(rows.length, 2);
        assert.equal(rows[0].kind, 'workers_down');
        assert.equal(rows[0].dedupeKey, `workers_down:${since.toISOString()}:mona`);
        assert.equal(notificationHref(rows[0].entityModule ?? null, rows[0].entityId ?? null), '/admin/jobs');
    });
});
