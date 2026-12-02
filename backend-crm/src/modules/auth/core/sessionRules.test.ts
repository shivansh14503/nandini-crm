import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    DEFAULT_SESSION_RULES,
    defaultSessionPolicy,
    planSessionLimit,
    sessionLimitMessage,
    sessionRulesFor,
    sessionTouchIntervalMs,
    sessionTtlMs,
    shouldTouchSession,
    type SessionRules,
} from './sessionRules.js';

const rules = (overrides: Partial<SessionRules>): SessionRules => ({ ...DEFAULT_SESSION_RULES, ...overrides });
const s = (jti: string, createdAt: string | null) => ({ jti, createdAt });

describe('session rules per role', () => {
    it('uses a role’s own rules, else everyone’s; the default changes nothing', () => {
        assert.deepEqual(DEFAULT_SESSION_RULES, { maxSessions: 0, atLimit: 'signOutOldest', idleMinutes: 0, longestSessionHours: 8 });
        const policy = { ...defaultSessionPolicy(), roles: { '3': rules({ maxSessions: 1 }) } };
        assert.equal(sessionRulesFor(policy, 3).maxSessions, 1);
        assert.equal(sessionRulesFor(policy, '3').maxSessions, 1);
        assert.equal(sessionRulesFor(policy, 4).maxSessions, 0);
        assert.equal(sessionRulesFor(policy, null).maxSessions, 0);
    });
});

describe('planSessionLimit', () => {
    const live = [s('a', '2026-12-01T08:00:00.000Z'), s('b', '2026-12-01T09:00:00.000Z'), s('new', '2026-12-02T10:00:00.000Z')];

    it('does nothing without a limit or below it', () => {
        assert.deepEqual(planSessionLimit(live, 'new', rules({ maxSessions: 0 })), { refuse: false, signOut: [] });
        assert.deepEqual(planSessionLimit(live, 'new', rules({ maxSessions: 3 })), { refuse: false, signOut: [] });
    });

    it('signs out the oldest so the newest sign-ins stay within the limit', () => {
        assert.deepEqual(planSessionLimit(live, 'new', rules({ maxSessions: 2 })), { refuse: false, signOut: ['a'] });
        assert.deepEqual(planSessionLimit(live, 'new', rules({ maxSessions: 1 })), { refuse: false, signOut: ['a', 'b'] });
        assert.deepEqual(planSessionLimit([s('old', null), ...live], 'new', rules({ maxSessions: 3 })), { refuse: false, signOut: ['old'] }, 'unknown sign-in time = oldest');
    });

    it('refuses at the limit when the role says so', () => {
        assert.deepEqual(planSessionLimit(live, 'new', rules({ maxSessions: 2, atLimit: 'refuse' })), { refuse: true, signOut: [] });
        assert.deepEqual(planSessionLimit(live.slice(0, 2), '', rules({ maxSessions: 2, atLimit: 'refuse' })), { refuse: true, signOut: [] });
        assert.deepEqual(planSessionLimit(live.slice(0, 1), '', rules({ maxSessions: 2, atLimit: 'refuse' })), { refuse: false, signOut: [] });
    });

    it('two sign-ins at the same moment end with the newest, not with neither', () => {
        const both = [s('old', '2026-12-01T08:00:00.000Z'), s('x', '2026-12-02T10:00:00.000Z'), s('y', '2026-12-02T10:00:00.001Z')];
        const one = rules({ maxSessions: 1 });
        const fromX = planSessionLimit(both, 'x', one);
        const fromY = planSessionLimit(both, 'y', one);
        assert.deepEqual(fromX.signOut, ['old'], 'x never signs out y, which is newer');
        assert.deepEqual(fromY.signOut.sort(), ['old', 'x']);
        const left = both.filter((b) => !fromX.signOut.includes(b.jti) && !fromY.signOut.includes(b.jti)).map((b) => b.jti);
        assert.deepEqual(left, ['y']);
    });
});

describe('idle timeout and longest session', () => {
    const now = Date.parse('2026-12-02T10:00:00.000Z');

    it('keeps a session until its end, or the idle timeout when that is sooner', () => {
        const end = now + 8 * 3_600_000;
        assert.equal(sessionTtlMs(now, end, 0), 8 * 3_600_000);
        assert.equal(sessionTtlMs(now, end, 30), 30 * 60_000);
        assert.equal(sessionTtlMs(end - 60_000, end, 30), 60_000, 'never past the end');
        assert.ok(sessionTtlMs(end + 1, end, 30) <= 0);
    });

    it('refreshes at most once a minute, sooner under a short idle timeout', () => {
        assert.equal(sessionTouchIntervalMs(0), 60_000);
        assert.equal(sessionTouchIntervalMs(30), 60_000);
        assert.equal(sessionTouchIntervalMs(2), 30_000);
        assert.equal(shouldTouchSession(null, 0, now), true);
        assert.equal(shouldTouchSession('garbage', 0, now), true);
        assert.equal(shouldTouchSession(new Date(now - 59_000).toISOString(), 0, now), false);
        assert.equal(shouldTouchSession(new Date(now - 60_000).toISOString(), 0, now), true);
        assert.equal(shouldTouchSession(new Date(now - 31_000).toISOString(), 2, now), true);
    });

    it('explains a refused sign-in', () => {
        assert.match(sessionLimitMessage(1), /signed in on another device/);
        assert.match(sessionLimitMessage(3), /signed in on 3 devices/);
    });
});
