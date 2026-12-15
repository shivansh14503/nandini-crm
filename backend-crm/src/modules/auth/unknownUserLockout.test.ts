import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { redis } from '../../config/redis.js';
import { DEFAULT_LOCKOUT_POLICY } from './accountLockout.js';
import { recordUnknownUserFailure } from './unknownUserLockout.js';

/** Code review S9: wrong passwords for a username that doesn't exist lock it like a real account. */
let store: Map<string, { value: string; ttl: number }>;

beforeEach(() => {
    store = new Map();
    Object.defineProperty(redis, 'status', { value: 'ready', configurable: true });
    mock.method(redis, 'get', async (key: string) => store.get(key)?.value ?? null);
    mock.method(redis, 'set', async (key: string, value: string, _ex: string, ttl: number) => {
        store.set(key, { value, ttl });
        return 'OK';
    });
});

afterEach(() => {
    mock.restoreAll();
    delete (redis as unknown as { status?: string }).status;
});

const policy = { ...DEFAULT_LOCKOUT_POLICY };
const t0 = new Date('2026-12-15T10:00:00.000Z');
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

describe('lockout for unknown usernames', () => {
    it('locks on the same wrong password as a real account, then refuses without counting', async () => {
        for (let i = 1; i < policy.maxAttempts; i++) assert.equal(await recordUnknownUserFailure('ghost', policy, at(i / 10)), null);
        const lockedUntil = await recordUnknownUserFailure('ghost', policy, at(1));
        assert.deepEqual(lockedUntil, at(1 + policy.lockMinutes));
        // While locked: the same lock comes back, and nothing new is counted.
        assert.deepEqual(await recordUnknownUserFailure('ghost', policy, at(5)), lockedUntil);
        const [{ value, ttl }] = [...store.values()];
        assert.equal(JSON.parse(value).failedLoginCount, 0);
        assert.ok(ttl >= policy.lockMinutes * 60, 'kept at least until the lock ends');
    });

    it('starts again once the lock is over, and after a quiet window', async () => {
        for (let i = 0; i < policy.maxAttempts; i++) await recordUnknownUserFailure('ghost', policy, t0);
        assert.equal(await recordUnknownUserFailure('ghost', policy, at(policy.lockMinutes + 1)), null);

        store.clear();
        for (let i = 1; i < policy.maxAttempts; i++) await recordUnknownUserFailure('other', policy, t0);
        // The last wrong password is older than the window: the run starts over.
        assert.equal(await recordUnknownUserFailure('other', policy, at(policy.windowMinutes + 1)), null);
    });

    it('treats names as the database does (case and spaces) and keeps no typed text in the key', async () => {
        for (let i = 1; i < policy.maxAttempts; i++) await recordUnknownUserFailure('Ghost.User', policy, t0);
        assert.ok(await recordUnknownUserFailure('  ghost.user ', policy, t0));
        assert.equal(store.size, 1);
        assert.doesNotMatch([...store.keys()][0], /ghost/i);
    });

    it('counts nothing without Redis', async () => {
        delete (redis as unknown as { status?: string }).status;
        for (let i = 0; i < policy.maxAttempts + 2; i++) assert.equal(await recordUnknownUserFailure('ghost', policy, t0), null);
        assert.equal(store.size, 0);
    });
});
