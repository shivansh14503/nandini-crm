import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { DEFAULT_SESSION_RULES, type SessionRules } from './core/sessionRules.js';
import { sessionService, type SessionOptions, type SessionRecord } from './session.service.js';
import { assertSessionAllowed, openSession } from './sessionStart.js';

const rules = (overrides: Partial<SessionRules>): SessionRules => ({ ...DEFAULT_SESSION_RULES, ...overrides });
const record = (jti: string, createdAt: string): SessionRecord => ({ jti, ip: null, userAgent: null, createdAt, expiresAt: null, lastSeenAt: null, endsAt: null, idleMinutes: 0 });

afterEach(() => mock.restoreAll());

describe('assertSessionAllowed', () => {
    it('refuses with 409 SESSION_LIMIT only when the role refuses at the limit and the person is at it', async () => {
        mock.method(sessionService, 'list', async () => [record('a', '2026-12-01T08:00:00.000Z'), record('b', '2026-12-01T09:00:00.000Z')]);
        await assert.rejects(
            assertSessionAllowed(5, rules({ maxSessions: 2, atLimit: 'refuse' })),
            (err: unknown) => err instanceof HttpError && err.statusCode === 409 && err.code === 'SESSION_LIMIT',
        );
        await assertSessionAllowed(5, rules({ maxSessions: 3, atLimit: 'refuse' }));
        await assertSessionAllowed(5, rules({ maxSessions: 2, atLimit: 'signOutOldest' }));
        await assertSessionAllowed(5, rules({ maxSessions: 0, atLimit: 'refuse' }));
    });

    it('leaves an admin’s "Sign in as" session out of the count (SEC-11c)', async () => {
        mock.method(sessionService, 'list', async () => [record('a', '2026-12-01T08:00:00.000Z'), { ...record('imp', '2026-12-01T09:00:00.000Z'), impersonatorId: 2, impersonatorUsername: 'meera' }]);
        await assertSessionAllowed(5, rules({ maxSessions: 2, atLimit: 'refuse' }));
    });

    it('lets the sign-in through when sessions can’t be read (Redis down)', async () => {
        mock.method(sessionService, 'list', async () => null);
        await assertSessionAllowed(5, rules({ maxSessions: 1, atLimit: 'refuse' }));
    });
});

describe('openSession', () => {
    it('records the session with the longest session and idle timeout, and the token lasts as long', async () => {
        const created: SessionOptions[] = [];
        mock.method(sessionService, 'create', async (_u: number, _j: string, _m: unknown, options: SessionOptions) => {
            created.push(options);
            return true;
        });
        const listed = mock.method(sessionService, 'list', async () => []);
        const opened = await openSession(5, { ip: '10.0.0.1' }, rules({ longestSessionHours: 12, idleMinutes: 30 }));
        assert.deepEqual(created, [{ ttlSeconds: 12 * 3600, idleMinutes: 30 }]);
        assert.equal(opened.ttlSeconds, 12 * 3600);
        assert.equal(opened.tracked, true);
        assert.equal(opened.signedOut, 0);
        assert.equal(listed.mock.callCount(), 0, 'no limit: sessions are not even counted');
    });

    it('signs out the oldest beyond the limit, never the new one', async () => {
        let newJti = '';
        mock.method(sessionService, 'create', async (_u: number, jti: string) => {
            newJti = jti;
            return true;
        });
        mock.method(sessionService, 'list', async () => [record('a', '2026-12-01T08:00:00.000Z'), record('b', '2026-12-01T09:00:00.000Z'), record(newJti, '2026-12-02T10:00:00.000Z')]);
        const revoked: string[][] = [];
        mock.method(sessionService, 'revokeMany', async (_u: number, jtis: readonly string[]) => {
            revoked.push([...jtis]);
            return jtis.length;
        });
        const opened = await openSession(5, {}, rules({ maxSessions: 1 }));
        assert.deepEqual(revoked, [['a', 'b']]);
        assert.equal(opened.signedOut, 2);
    });

    it('never signs out an admin’s "Sign in as" session to make room (SEC-11c)', async () => {
        let newJti = '';
        mock.method(sessionService, 'create', async (_u: number, jti: string) => {
            newJti = jti;
            return true;
        });
        const impersonated = { ...record('imp', '2026-11-30T08:00:00.000Z'), impersonatorId: 2, impersonatorUsername: 'meera', impersonatorJti: 'admin-j' };
        mock.method(sessionService, 'list', async () => [impersonated, record('a', '2026-12-01T08:00:00.000Z'), record(newJti, '2026-12-02T10:00:00.000Z')]);
        const revoked: string[][] = [];
        mock.method(sessionService, 'revokeMany', async (_u: number, jtis: readonly string[]) => {
            revoked.push([...jtis]);
            return jtis.length;
        });
        await openSession(5, {}, rules({ maxSessions: 1 }));
        assert.deepEqual(revoked, [['a']]);
    });

    it('counts nothing for an untracked session (Redis down)', async () => {
        mock.method(sessionService, 'create', async () => false);
        const listed = mock.method(sessionService, 'list', async () => []);
        const opened = await openSession(5, {}, rules({ maxSessions: 1 }));
        assert.equal(opened.tracked, false);
        assert.equal(listed.mock.callCount(), 0);
    });
});
