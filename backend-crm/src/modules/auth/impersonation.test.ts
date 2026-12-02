import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { authenticate, forbidWhileImpersonating } from '../../middlewares/authMiddleware.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthSession } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { logout, returnToAccount } from './auth.controller.js';
import { IMPERSONATION_MAX_SECONDS, impersonationService, impersonationTtlSeconds, secondsLeft } from './impersonation.service.js';
import { sessionService, type SessionMetadata, type SessionOptions, type SessionRecord } from './session.service.js';
import { tokenService } from './token.service.js';

/** "Sign in as" for admins (SEC-11c), on doubles over the real Prisma client and the session store. */

interface UserRow {
    id: number;
    username: string;
    role: string;
    fullName: string;
    firstName: string | null;
    lastName: string | null;
    photo: null;
    isActive: boolean;
    invitePending: boolean;
}

const user = (id: number, username: string, role: string, fullName: string, extra: Partial<UserRow> = {}): UserRow => ({
    id,
    username,
    role,
    fullName,
    firstName: null,
    lastName: null,
    photo: null,
    isActive: true,
    invitePending: false,
    ...extra,
});

let users: Map<number, UserRow>;
/** Live sessions by `userId:jti`; a missing key has ended. `redisDown` makes every lookup answer null. */
let sessions: Map<string, SessionRecord>;
let redisDown: boolean;
let created: { userId: number; jti: string; metadata: SessionMetadata; options: SessionOptions }[];
let revoked: string[];
let audits: AuditEntry[];
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

const iso = (offsetSeconds: number, from: number = Date.now()) => new Date(from + offsetSeconds * 1000).toISOString();
const sessionRecord = (jti: string, endsInSeconds: number, extra: Partial<SessionRecord> = {}): SessionRecord => ({
    jti,
    ip: null,
    userAgent: null,
    createdAt: iso(-600),
    expiresAt: iso(endsInSeconds),
    lastSeenAt: null,
    endsAt: iso(endsInSeconds),
    idleMinutes: 30,
    ...extra,
});

const admin = { id: 2, username: 'meera', role: 'Admin' };
const adminSession: AuthSession = { jti: 'admin-j', tracked: true };

beforeEach(() => {
    users = new Map([
        [2, user(2, 'meera', 'Admin', 'Meera Iyer')],
        [7, user(7, 'asha', 'Sales Executive', 'Asha Kapoor')],
        [8, user(8, 'ravi', 'Sales Executive', 'Ravi Rao', { isActive: false })],
        [9, user(9, 'neha', 'Sales Executive', 'Neha Shah', { invitePending: true })],
        [10, user(10, 'root', 'Super Admin', 'Root')],
    ]);
    sessions = new Map([['2:admin-j', sessionRecord('admin-j', 6 * 3600)]]);
    redisDown = false;
    created = [];
    revoked = [];
    audits = [];
    stub('user', {
        findUnique: async ({ where, select }: { where: { id: number }; select?: Record<string, unknown> }) => {
            const row = users.get(where.id);
            if (!row) return null;
            return select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k as keyof UserRow]])) : { ...row };
        },
    });
    stub('role', {
        findMany: async () => [
            { name: 'Admin', adminPanel: true, adminAreasJson: null },
            { name: 'Sales Executive', adminPanel: false, adminAreasJson: null },
        ],
    });
    stub('moduleSetting', { findUnique: async () => null });
    mock.method(sessionService, 'isActive', async (userId: number, jti: string) => (redisDown ? null : sessions.has(`${userId}:${jti}`)));
    mock.method(sessionService, 'get', async (userId: number, jti: string) => (redisDown ? null : (sessions.get(`${userId}:${jti}`) ?? null)));
    mock.method(sessionService, 'create', async (userId: number, jti: string, metadata: SessionMetadata, options: SessionOptions) => {
        if (redisDown) return false;
        created.push({ userId, jti, metadata, options });
        sessions.set(
            `${userId}:${jti}`,
            sessionRecord(jti, options.ttlSeconds ?? 0, {
                createdAt: iso(-125),
                idleMinutes: options.idleMinutes ?? 0,
                impersonatorId: metadata.impersonatorId,
                impersonatorUsername: metadata.impersonatorUsername,
                impersonatorJti: metadata.impersonatorJti,
            }),
        );
        return true;
    });
    mock.method(sessionService, 'revoke', async (userId: number, jti: string) => {
        revoked.push(`${userId}:${jti}`);
        sessions.delete(`${userId}:${jti}`);
    });
    mock.method(auditService, 'enqueue', async (entry: AuditEntry) => void audits.push(entry));
    setSnapshotForTests(
        [
            { name: 'Admin', adminPanel: true, permissions: {} },
            { name: 'Sales Executive', adminPanel: false, permissions: {} },
        ],
        [
            [2, 'Admin'],
            [7, 'Sales Executive'],
        ],
    );
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
    setSnapshotForTests(null);
});

const rejectsWith = (promise: Promise<unknown>, status: number, code?: string) =>
    assert.rejects(promise, (err: unknown) => err instanceof HttpError && err.statusCode === status && (code === undefined || err.code === code));

describe('how long a "Sign in as" session lasts', () => {
    it('is an hour, or what is left of the admin’s own session', () => {
        assert.equal(impersonationTtlSeconds(null), IMPERSONATION_MAX_SECONDS);
        assert.equal(impersonationTtlSeconds(8 * 3600), 3600);
        assert.equal(impersonationTtlSeconds(1200), 1200);
        const now = Date.now();
        assert.equal(secondsLeft({ endsAt: iso(90, now), expiresAt: iso(30, now) }, now), 90);
        assert.equal(secondsLeft({ endsAt: null, expiresAt: iso(30, now) }, now), 30, 'rows from before endsAt: the key’s expiry');
        assert.equal(secondsLeft({ endsAt: null, expiresAt: null }, now), null);
    });
});

describe('impersonationService.start', () => {
    it('opens a tracked session as the user with the admin in the record and the token, outside the session limit', async () => {
        const started = await impersonationService.start(admin, adminSession, 7, { ip: '10.0.0.5', userAgent: 'Firefox' });
        assert.equal(created.length, 1);
        const [session] = created;
        assert.equal(session.userId, 7);
        assert.deepEqual(session.metadata, { ip: '10.0.0.5', userAgent: 'Firefox', impersonatorId: 2, impersonatorUsername: 'meera', impersonatorJti: 'admin-j' });
        assert.deepEqual(session.options, { ttlSeconds: 3600, idleMinutes: 30 });
        assert.equal(started.maxAgeMs, 3600 * 1000);

        const verified = tokenService.verifyToken(started.token);
        assert.equal(verified.id, 7);
        assert.equal(verified.jti, session.jti);
        assert.equal(verified.tracked, true);
        assert.deepEqual(verified.impersonator, { id: 2, username: 'meera', jti: 'admin-j' });

        assert.equal(started.user.id, 7);
        assert.deepEqual(started.user.impersonator, { id: 2, username: 'meera', name: 'Meera Iyer' });
        assert.equal(audits.length, 1);
        assert.equal(audits[0].action, 'IMPERSONATE_START');
        assert.equal(audits[0].changedBy, 'meera');
        assert.equal(audits[0].entityId, '7');
        assert.deepEqual(Object.keys(audits[0].changes as object), ['asUsername', 'asUserId', 'sessionId', 'expiresAt']);
        assert.ok(sessions.has('2:admin-j'), 'the admin’s own session is untouched');
    });

    it('never outlasts the admin’s own session', async () => {
        sessions.set('2:admin-j', sessionRecord('admin-j', 900));
        const started = await impersonationService.start(admin, adminSession, 7);
        const ttl = created[0].options.ttlSeconds!;
        assert.ok(ttl >= 898 && ttl <= 900, `ttl ${ttl}`);
        assert.equal(started.maxAgeMs, ttl * 1000);
    });

    it('refuses the admin’s own account, a deactivated user and one who never set up their account (400)', async () => {
        await rejectsWith(impersonationService.start(admin, adminSession, 2), 400, 'VALIDATION_ERROR');
        await rejectsWith(impersonationService.start(admin, adminSession, 8), 400, 'VALIDATION_ERROR');
        await rejectsWith(impersonationService.start(admin, adminSession, 9), 400, 'VALIDATION_ERROR');
        await rejectsWith(impersonationService.start(admin, adminSession, 404), 404);
        assert.equal(created.length, 0);
        assert.equal(audits.length, 0);
    });

    it('refuses signing in as someone from a "Sign in as" session (403 IMPERSONATION_FORBIDDEN)', async () => {
        const nested: AuthSession = { jti: 'imp-j', tracked: true, impersonator: { id: 2, username: 'meera', jti: 'admin-j' } };
        await rejectsWith(impersonationService.start({ id: 7, username: 'asha', role: 'Admin' }, nested, 10), 403, 'IMPERSONATION_FORBIDDEN');
    });

    it('follows the manage rule: only a Super Admin may sign in as a Super Admin', async () => {
        await rejectsWith(impersonationService.start(admin, adminSession, 10), 403, 'SUPER_ADMIN_ONLY');
        assert.equal(created.length, 0);
    });

    it('needs the session store (503 SERVICE_UNAVAILABLE without Redis or for an untracked admin session)', async () => {
        await rejectsWith(impersonationService.start(admin, { jti: 'admin-j', tracked: false }, 7), 503, 'SERVICE_UNAVAILABLE');
        redisDown = true;
        await rejectsWith(impersonationService.start(admin, adminSession, 7), 503, 'SERVICE_UNAVAILABLE');
        assert.equal(created.length, 0);
    });

    it('answers 401 when the admin’s own session has ended', async () => {
        sessions.delete('2:admin-j');
        await rejectsWith(impersonationService.start(admin, adminSession, 7), 401);
    });
});

/** Runs `authenticate` on a request carrying `token`; returns what reached `next` and the request. */
async function authenticateWith(token: string): Promise<{ passed: unknown; req: Request }> {
    const req = { cookies: { [ENV.COOKIE.NAME]: token }, headers: {}, get: () => undefined } as unknown as Request;
    let passed: unknown = 'not called';
    await authenticate(req, {} as Response, ((err?: unknown) => {
        passed = err;
    }) as NextFunction);
    return { passed, req };
}

describe('authenticate with a "Sign in as" session', () => {
    it('lets the request in as the user, with the admin on req.auth', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const { passed, req } = await authenticateWith(token);
        assert.equal(passed, undefined);
        assert.equal(req.user?.id, 7);
        assert.equal(req.user?.username, 'asha');
        assert.deepEqual(req.auth?.impersonator, { id: 2, username: 'meera', jti: 'admin-j' });
    });

    it('signs the session out (401) once the admin’s own session has ended', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const jti = tokenService.verifyToken(token).jti;
        sessions.delete('2:admin-j');
        const { passed } = await authenticateWith(token);
        assert.ok(passed instanceof HttpError && passed.statusCode === 401);
        assert.deepEqual(revoked, [`7:${jti}`]);
    });

    it('signs the session out (401) when the admin no longer holds the Users admin area', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        setSnapshotForTests(
            [
                { name: 'Admin', adminPanel: true, permissions: {} },
                { name: 'Sales Executive', adminPanel: false, permissions: {} },
            ],
            [
                [2, 'Sales Executive'],
                [7, 'Sales Executive'],
            ],
        );
        const { passed } = await authenticateWith(token);
        assert.ok(passed instanceof HttpError && passed.statusCode === 401);
        assert.equal(revoked.length, 1);
    });

    it('signs the session out (401) when the user’s role gains admin areas the admin doesn’t hold (Admin › Roles edits)', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const jti = tokenService.verifyToken(token).jti;
        const roles = (salesAreas: string[] | null) => [
            { name: 'Admin', adminPanel: true, permissions: {}, adminAreas: ['users', 'data'] },
            { name: 'Sales Executive', adminPanel: salesAreas !== null, permissions: {}, adminAreas: salesAreas },
        ];
        const people: [number, string][] = [
            [2, 'Admin'],
            [7, 'Sales Executive'],
        ];

        // Areas the admin holds too: still allowed.
        setSnapshotForTests(roles(['data']), people);
        assert.equal((await authenticateWith(token)).passed, undefined);

        // The user's role now holds an area the admin (Users and Data only) doesn't.
        setSnapshotForTests(roles(['data', 'company']), people);
        const { passed } = await authenticateWith(token);
        assert.ok(passed instanceof HttpError && passed.statusCode === 401);
        assert.deepEqual(revoked, [`7:${jti}`]);
    });

    it('signs the session out (401) when the user becomes a Super Admin and the admin isn’t one', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        setSnapshotForTests(
            [
                { name: 'Admin', adminPanel: true, permissions: {} },
                { name: 'Super Admin', adminPanel: true, permissions: {} },
            ],
            [
                [2, 'Admin'],
                [7, 'Super Admin'],
            ],
        );
        const { passed } = await authenticateWith(token);
        assert.ok(passed instanceof HttpError && passed.statusCode === 401);
        assert.equal(revoked.length, 1);
    });

    it('trusts the token while Redis can’t be asked, as for any session', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        redisDown = true;
        const { passed, req } = await authenticateWith(token);
        assert.equal(passed, undefined);
        assert.equal(req.auth?.impersonator?.id, 2);
    });
});

describe('forbidWhileImpersonating', () => {
    const run = (auth: AuthSession | undefined) => {
        let passed: unknown = 'not called';
        forbidWhileImpersonating({ auth } as Request, {} as Response, (err?: unknown) => {
            passed = err;
        });
        return passed;
    };

    it('refuses a "Sign in as" session with 403 IMPERSONATION_FORBIDDEN and lets everyone else through', () => {
        const refused = run({ jti: 'imp', tracked: true, impersonator: { id: 2, username: 'meera', jti: 'admin-j' } });
        assert.ok(refused instanceof HttpError && refused.statusCode === 403 && refused.code === 'IMPERSONATION_FORBIDDEN');
        assert.equal(run({ jti: 'own', tracked: true }), undefined);
    });

    it('guards the password, profile, session, booking link and email log routes and Sign in as itself', async () => {
        type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: { handle: { name: string } }[] }; handle: { name: string } };
        const guarded = (router: { stack: Layer[] }, method: string, path: string) => {
            const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
            assert.ok(layer, `${method.toUpperCase()} ${path} exists`);
            return layer.route!.stack.some((s) => s.handle === forbidWhileImpersonating);
        };
        const routers = {
            auth: (await import('./auth.routes.js')).default,
            profile: (await import('../profile/profile.routes.js')).default,
            bookingLinks: (await import('../booking-links/bookingLink.routes.js')).default,
            emailLogs: (await import('../email-log/emailLog.routes.js')).default,
            users: (await import('../user-admin/userAdmin.routes.js')).default,
        } as unknown as Record<string, { stack: Layer[] }>;
        const expected: [string, string, string, boolean][] = [
            ['auth', 'post', '/change-password', true],
            ['auth', 'post', '/impersonation/return', false],
            ['profile', 'patch', '/profile', true],
            ['profile', 'put', '/photo', true],
            ['profile', 'delete', '/photo', true],
            ['profile', 'patch', '/preferences', true],
            ['profile', 'delete', '/sessions/:id', true],
            ['profile', 'delete', '/sessions', true],
            ['profile', 'get', '/sessions', false],
            ['bookingLinks', 'post', '/', true],
            ['bookingLinks', 'put', '/:id', true],
            ['bookingLinks', 'post', '/:id/new-address', true],
            ['emailLogs', 'get', '/', true],
            ['users', 'post', '/:id/impersonate', true],
        ];
        for (const [router, method, path, want] of expected) {
            assert.equal(guarded(routers[router], method, path), want, `${router} ${method.toUpperCase()} ${path}`);
        }
    });
});

interface FakeResponse {
    statusCode: number;
    body: unknown;
    cookies: { name: string; value: string; maxAge?: number }[];
    cleared: string[];
}

function fakeResponse(): { res: Response; out: FakeResponse } {
    const out: FakeResponse = { statusCode: 0, body: undefined, cookies: [], cleared: [] };
    const res = {
        setHeader: () => res,
        cookie: (name: string, value: string, options: { maxAge?: number }) => {
            out.cookies.push({ name, value, maxAge: options.maxAge });
            return res;
        },
        clearCookie: (name: string) => {
            out.cleared.push(name);
            return res;
        },
        status: (code: number) => {
            out.statusCode = code;
            return res;
        },
        json: (body: unknown) => {
            out.body = body;
            return res;
        },
    };
    return { res: res as unknown as Response, out };
}

describe('Return to your account', () => {
    it('ends the "Sign in as" session and signs the admin’s own session back in with the same session id', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const verified = tokenService.verifyToken(token);
        users.get(2)!.role = 'Admin';
        const ended = await impersonationService.stop(verified, verified);
        assert.ok(ended.returned);
        assert.deepEqual(revoked, [`7:${verified.jti}`]);
        const back = tokenService.verifyToken(ended.token);
        assert.deepEqual(back, { id: 2, username: 'meera', role: 'Admin', jti: 'admin-j', tracked: true });
        assert.ok(Math.abs(ended.maxAgeMs - 6 * 3600 * 1000) < 5000, 'what is left of the admin’s session');
        assert.equal(ended.user.id, 2);
        assert.equal(ended.user.impersonator, null);

        const end = audits.find((a) => a.action === 'IMPERSONATE_END')!;
        assert.equal(end.changedBy, 'meera');
        assert.equal(end.entityId, '7');
        assert.deepEqual(end.actor, { id: 2, role: 'Admin', sessionId: 'admin-j', impersonator: null });
        const { durationSeconds, ...rest } = end.changes as { durationSeconds: number };
        assert.deepEqual(rest, { asUsername: 'asha', asUserId: 7, sessionId: verified.jti });
        assert.ok(durationSeconds >= 125 && durationSeconds <= 130, `durationSeconds ${durationSeconds}`);
    });

    it('re-signs the admin with their role as it is now', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        users.get(2)!.role = 'HR Admin';
        const verified = tokenService.verifyToken(token);
        const ended = await impersonationService.stop(verified, verified);
        assert.ok(ended.returned);
        assert.equal(tokenService.verifyToken(ended.token).role, 'HR Admin');
    });

    it('answers 400 for a session that isn’t "Sign in as"', async () => {
        await rejectsWith(impersonationService.stop({ id: 2, username: 'meera', role: 'Admin' }, adminSession), 400, 'VALIDATION_ERROR');
    });

    it('POST /api/auth/impersonation/return sets the admin’s cookie, or clears it with 401 when their session has ended', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const verified = tokenService.verifyToken(token);
        const req = { user: { id: 7, username: 'asha', role: 'Sales Executive' }, auth: { jti: verified.jti, tracked: true, impersonator: verified.impersonator } } as unknown as Request;
        const { res, out } = fakeResponse();
        await returnToAccount(req, res);
        assert.equal(out.statusCode, 200);
        assert.equal(tokenService.verifyToken(out.cookies[0].value).jti, 'admin-j');
        assert.equal((out.body as { user: { id: number } }).user.id, 2);

        const again = await impersonationService.start(admin, adminSession, 7);
        const second = tokenService.verifyToken(again.token);
        sessions.delete('2:admin-j');
        const gone = fakeResponse();
        const req2 = { user: { id: 7, username: 'asha', role: 'Sales Executive' }, auth: { jti: second.jti, tracked: true, impersonator: second.impersonator } } as unknown as Request;
        await rejectsWith(returnToAccount(req2, gone.res), 401);
        assert.deepEqual(gone.out.cleared, [ENV.COOKIE.NAME]);
        assert.equal(gone.out.cookies.length, 0);
    });

    it('POST /api/auth/logout while signed in as someone returns to the admin instead of signing out', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const req = { cookies: { [ENV.COOKIE.NAME]: token }, headers: {} } as unknown as Request;
        const { res, out } = fakeResponse();
        await logout(req, res);
        assert.equal(out.statusCode, 200);
        assert.equal((out.body as { returnedToAccount?: boolean }).returnedToAccount, true);
        assert.equal(tokenService.verifyToken(out.cookies[0].value).jti, 'admin-j');
        assert.ok(sessions.has('2:admin-j'), 'the admin’s own session stays signed in');
        assert.equal(audits.filter((a) => a.action === 'LOGOUT').length, 0);
        assert.equal(audits.filter((a) => a.action === 'IMPERSONATE_END').length, 1);
    });

    it('never swaps a "Sign in as" session that has ended for the admin’s session (POST /api/auth/logout)', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const verified = tokenService.verifyToken(token);
        // Signed out from My Profile or Who's signed in; the token itself is still signed and unexpired.
        sessions.delete(`7:${verified.jti}`);
        const req = { cookies: {}, headers: { authorization: `Bearer ${token}` } } as unknown as Request;
        const { res, out } = fakeResponse();
        await logout(req, res);
        assert.equal(out.statusCode, 200);
        assert.equal((out.body as { returnedToAccount?: boolean }).returnedToAccount, undefined);
        assert.deepEqual(out.cleared, [ENV.COOKIE.NAME]);
        assert.equal(out.cookies.length, 0, 'no admin cookie');
        assert.equal(audits.filter((a) => a.action === 'IMPERSONATE_END').length, 0);
        assert.ok(sessions.has('2:admin-j'), 'the admin’s own session is left alone');
    });

    it('returns to the admin only once: the same token again gets nothing and audits nothing', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const verified = tokenService.verifyToken(token);
        assert.ok((await impersonationService.stop(verified, verified)).returned);
        assert.deepEqual(await impersonationService.stop(verified, verified), { returned: false });
        assert.equal(audits.filter((a) => a.action === 'IMPERSONATE_END').length, 1);
    });

    it('doesn’t return to the admin while Redis can’t be asked', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        const verified = tokenService.verifyToken(token);
        redisDown = true;
        assert.deepEqual(await impersonationService.stop(verified, verified), { returned: false });
        assert.equal(audits.filter((a) => a.action === 'IMPERSONATE_END').length, 0);
    });

    it('POST /api/auth/logout just clears the cookie when the admin’s own session has ended', async () => {
        const { token } = await impersonationService.start(admin, adminSession, 7);
        sessions.delete('2:admin-j');
        const req = { cookies: { [ENV.COOKIE.NAME]: token }, headers: {} } as unknown as Request;
        const { res, out } = fakeResponse();
        await logout(req, res);
        assert.equal(out.statusCode, 200);
        assert.deepEqual(out.cleared, [ENV.COOKIE.NAME]);
        assert.equal(out.cookies.length, 0);
    });
});
