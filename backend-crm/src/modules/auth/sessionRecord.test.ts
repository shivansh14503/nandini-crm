import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countsTowardSessionLimit, parseSessionRecord, sessionKey, sessionKeyPattern, userIdOfSessionKey } from './sessionRecord.js';

const now = new Date('2026-11-26T10:00:00.000Z');
const jti = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const key = sessionKey(7, jti);

describe('session keys', () => {
    it('are session:{userId}:{jti}, matched per user', () => {
        assert.equal(key, `session:7:${jti}`);
        assert.equal(sessionKeyPattern(7), 'session:7:*');
        assert.equal(userIdOfSessionKey(key), 7);
        assert.equal(userIdOfSessionKey('session:x:abc'), null);
        assert.equal(userIdOfSessionKey('session:7:'), null);
        assert.equal(userIdOfSessionKey('cache:7:abc'), null);
    });
});

describe('parseSessionRecord', () => {
    it('reads the stored details and the expiry from the PTTL', () => {
        const value = JSON.stringify({ ip: '10.0.0.5', userAgent: 'Firefox/133.0', createdAt: '2026-11-26T08:00:00.000Z' });
        assert.deepEqual(parseSessionRecord(key, value, 3_600_000, now), {
            jti,
            ip: '10.0.0.5',
            userAgent: 'Firefox/133.0',
            createdAt: '2026-11-26T08:00:00.000Z',
            expiresAt: '2026-11-26T11:00:00.000Z',
            lastSeenAt: null,
            endsAt: null,
            idleMinutes: 0,
        });
    });

    it('reads the activity details kept since the session rules (SEC-02)', () => {
        const value = JSON.stringify({ createdAt: '2026-11-26T08:00:00.000Z', lastSeenAt: '2026-11-26T09:59:00.000Z', endsAt: '2026-11-26T16:00:00.000Z', idleMinutes: 30 });
        const record = parseSessionRecord(key, value, 1_800_000, now);
        assert.equal(record?.lastSeenAt, '2026-11-26T09:59:00.000Z');
        assert.equal(record?.endsAt, '2026-11-26T16:00:00.000Z');
        assert.equal(record?.idleMinutes, 30);
        assert.equal(parseSessionRecord(key, JSON.stringify({ idleMinutes: -5 }), -1, now)?.idleMinutes, 0);
    });

    it('skips a key that is gone', () => {
        assert.equal(parseSessionRecord(key, null, 1000, now), null);
        assert.equal(parseSessionRecord(key, '{}', -2, now), null);
        assert.equal(parseSessionRecord('session:7:', '{}', 1000, now), null);
    });

    it('keeps a session whose value is not the expected JSON, without details', () => {
        const empty = { jti, ip: null, userAgent: null, createdAt: null, expiresAt: null, lastSeenAt: null, endsAt: null, idleMinutes: 0 };
        assert.deepEqual(parseSessionRecord(key, 'not json', -1, now), empty);
        assert.deepEqual(parseSessionRecord(key, '[1,2]', -1, now), empty);
        assert.deepEqual(parseSessionRecord(key, JSON.stringify({ ip: 5, userAgent: '', createdAt: 'yesterday' }), -1, now), empty);
    });

    it('cuts an oversized User-Agent', () => {
        const record = parseSessionRecord(key, JSON.stringify({ userAgent: 'x'.repeat(1000) }), 1000, now);
        assert.equal(record?.userAgent?.length, 400);
    });

    it('reads the admin behind a "Sign in as" session (SEC-11c), which never counts towards the session limit', () => {
        const value = JSON.stringify({ createdAt: '2026-11-26T09:30:00.000Z', impersonatorId: 2, impersonatorUsername: 'meera', impersonatorJti: 'admin-j' });
        const record = parseSessionRecord(key, value, 1000, now);
        assert.equal(record?.impersonatorId, 2);
        assert.equal(record?.impersonatorUsername, 'meera');
        assert.equal(record?.impersonatorJti, 'admin-j');
        assert.equal(countsTowardSessionLimit(record!), false);

        const own = parseSessionRecord(key, JSON.stringify({ createdAt: '2026-11-26T09:30:00.000Z', impersonatorId: 'x' }), 1000, now);
        assert.equal('impersonatorId' in own!, false);
        assert.equal('impersonatorUsername' in own!, false);
        assert.equal(countsTowardSessionLimit(own!), true);
    });
});
