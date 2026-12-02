import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { redis } from '../../config/redis.js';
import { sessionService } from './session.service.js';
import { sessionKey } from './sessionRecord.js';

/** An in-memory stand-in for the few Redis commands sessions use, with a clock the tests move. */
let now: number;
let store: Map<string, { value: string; expiresAt: number }>;
const live = (key: string) => {
    const row = store.get(key);
    if (row && row.expiresAt <= now) store.delete(key);
    return store.get(key);
};

beforeEach(() => {
    now = Date.parse('2026-12-02T10:00:00.000Z');
    store = new Map();
    mock.method(Date, 'now', () => now);
    Object.defineProperty(redis, 'status', { value: 'ready', configurable: true });
    mock.method(redis, 'set', async (key: string, value: string, _px: string, ttl: number, flag?: string) => {
        if (flag === 'XX' && !live(key)) return null;
        store.set(key, { value, expiresAt: now + ttl });
        return 'OK';
    });
    mock.method(redis, 'del', async (key: string) => (store.delete(key) ? 1 : 0));
    mock.method(redis, 'pipeline', () => {
        const ops: (() => [null, unknown])[] = [];
        const p = {
            get(key: string) {
                ops.push(() => [null, live(key)?.value ?? null]);
                return p;
            },
            pttl(key: string) {
                ops.push(() => {
                    const row = live(key);
                    return [null, row ? row.expiresAt - now : -2];
                });
                return p;
            },
            exec: async () => ops.map((op) => op()),
        };
        return p;
    });
});

afterEach(() => {
    mock.restoreAll();
    delete (redis as unknown as { status?: string }).status;
});

const key = sessionKey(5, 'j1');
const stored = () => JSON.parse(store.get(key)!.value) as Record<string, unknown>;

describe('session heartbeat (idle timeout and longest session, SEC-02)', () => {
    it('ends a session left idle for longer than its idle timeout', async () => {
        await sessionService.create(5, 'j1', { ip: '10.0.0.1' }, { ttlSeconds: 8 * 3600, idleMinutes: 30 });
        assert.equal(store.get(key)!.expiresAt - now, 30 * 60_000);
        now += 31 * 60_000;
        assert.equal(await sessionService.isActive(5, 'j1'), false);
    });

    it('keeps an active session alive, refreshing at most once a minute, but never past its longest life', async () => {
        await sessionService.create(5, 'j1', {}, { ttlSeconds: 3600, idleMinutes: 30 });
        now += 20 * 60_000;
        assert.equal(await sessionService.isActive(5, 'j1'), true);
        assert.equal(store.get(key)!.expiresAt - now, 30 * 60_000, 'idle clock restarted');
        assert.equal(stored().lastSeenAt, new Date(now).toISOString());
        const setCalls = (redis.set as unknown as { mock: { callCount(): number } }).mock.callCount();
        now += 30_000;
        assert.equal(await sessionService.isActive(5, 'j1'), true);
        assert.equal((redis.set as unknown as { mock: { callCount(): number } }).mock.callCount(), setCalls, 'no write within the minute');
        now += 20 * 60_000; // 40.5 min after sign-in; 20 min idle
        assert.equal(await sessionService.isActive(5, 'j1'), true);
        assert.equal(store.get(key)!.expiresAt, Date.parse('2026-12-02T11:00:00.000Z'), 'capped at the session’s end');
        now = Date.parse('2026-12-02T11:00:01.000Z');
        assert.equal(await sessionService.isActive(5, 'j1'), false);
    });

    it('does not count a request the app sent while nobody used the page (touch: false)', async () => {
        await sessionService.create(5, 'j1', {}, { ttlSeconds: 8 * 3600, idleMinutes: 15 });
        for (let minute = 1; minute <= 14; minute++) {
            now += 60_000; // the bell polls every minute
            assert.equal(await sessionService.isActive(5, 'j1', { touch: false }), true);
        }
        assert.equal(stored().lastSeenAt, '2026-12-02T10:00:00.000Z', 'last active unchanged');
        now += 61_000;
        assert.equal(await sessionService.isActive(5, 'j1', { touch: false }), false, 'idle timeout still ends it');
    });

    it('never brings back a session signed out between the read and the write', async () => {
        await sessionService.create(5, 'j1', {}, { ttlSeconds: 3600 });
        now += 2 * 60_000;
        const realPipeline = redis.pipeline;
        mock.method(redis, 'pipeline', () => {
            const p = (realPipeline as unknown as () => { exec(): Promise<unknown> } & Record<string, unknown>)();
            const exec = p.exec;
            p.exec = async () => {
                const out = await exec();
                store.delete(key); // signed out right after the read
                return out;
            };
            return p;
        });
        assert.equal(await sessionService.isActive(5, 'j1'), true, 'this request already passed');
        assert.equal(store.has(key), false, 'not recreated');
    });

    it('keeps sessions from before the rules as they were (no end time stored)', async () => {
        store.set(key, { value: JSON.stringify({ createdAt: new Date(now).toISOString() }), expiresAt: now + 3_600_000 });
        now += 5 * 60_000;
        assert.equal(await sessionService.isActive(5, 'j1'), true);
        assert.equal(store.get(key)!.expiresAt - now, 55 * 60_000, 'expiry unchanged');
        assert.equal(stored().lastSeenAt, new Date(now).toISOString());
    });
});
