import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import bcrypt from 'bcrypt';
import { prisma } from '../../config/prisma.js';
import { loginRateLimit } from '../../middlewares/rateLimiter.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { HttpError } from '../../utils/httpError.js';
import { authService, type LoginResult } from './auth.service.js';
import { defaultPasswordPolicy, type PasswordPolicy } from './passwordPolicy.js';
import { sessionService } from './session.service.js';
import { tokenService } from './token.service.js';

/** Sign-in with account lockout, on a User double over the real Prisma client (restored after each test). */
interface Row {
    id: number;
    username: string;
    role: string;
    passwordHash: string;
    isActive: boolean;
    invitePending: boolean;
    failedLoginCount: number;
    lastFailedLoginAt: Date | null;
    lockedUntil: Date | null;
    lastLoginAt: Date | null;
    fullName: string;
    firstName: string | null;
    lastName: string | null;
    passwordChangedAt: Date | null;
    createdAt: Date;
}

let row: Row;
/** The company's password policy as stored (null = never saved: the built-in rules). */
let storedPolicy: PasswordPolicy | null;
let invites: { userId: number; purpose: string; expiresAt: Date; createdBy: string | null }[];
let audits: AuditEntry[];
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

const pick = (select?: Record<string, unknown>) => {
    if (!select) return { ...row, photo: null };
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(select)) out[key] = key === 'photo' ? null : (row as unknown as Record<string, unknown>)[key];
    return out;
};

beforeEach(async () => {
    audits = [];
    row = {
        id: 5,
        username: 'asha.k',
        role: 'Sales Executive',
        passwordHash: await bcrypt.hash('Right2026', 4),
        isActive: true,
        invitePending: false,
        failedLoginCount: 0,
        lastFailedLoginAt: null,
        lockedUntil: null,
        lastLoginAt: null,
        fullName: 'Asha Kapoor',
        firstName: 'Asha',
        lastName: 'Kapoor',
        passwordChangedAt: new Date(),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    storedPolicy = null;
    invites = [];
    const user = {
        findUnique: async ({ select }: { select?: Record<string, unknown> }) => pick(select),
        update: async ({ data, select }: { data: Partial<Row>; select?: Record<string, unknown> }) => {
            Object.assign(row, data);
            return pick(select);
        },
    };
    stub('user', user);
    stub('moduleSetting', {
        findUnique: async ({ where }: { where: { module_key: { key: string } } }) =>
            where.module_key.key === 'security.passwordPolicy' && storedPolicy
                ? { valueJson: JSON.stringify(storedPolicy), version: 1, updatedBy: 'admin', updatedAt: new Date() }
                : null,
    });
    const userInvite = {
        create: async ({ data }: { data: (typeof invites)[number] }) => {
            invites.push(data);
            return data;
        },
    };
    stub('userInvite', userInvite);
    stub('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => fn({ user, userInvite, $queryRaw: async () => [{ result: 0 }] }));
    mock.method(auditService, 'record', async (_tx: unknown, entry: AuditEntry) => void audits.push(entry));
    mock.method(auditService, 'enqueue', async (entry: AuditEntry) => void audits.push(entry));
    mock.method(loginRateLimit, 'recordFailure', async () => undefined);
    mock.method(loginRateLimit, 'reset', async () => undefined);
    mock.method(sessionService, 'create', async () => false);
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
});

const signIn = (password: string) => authService.loginUser({ username: 'asha.k', password }, { ip: '10.0.0.9' });
const isCode = (code: string) => (err: unknown) => err instanceof HttpError && err.code === code;

describe('sign-in with account lockout', () => {
    it('locks the account on the fifth wrong password and audits it once', async () => {
        for (let i = 1; i <= 4; i++) {
            await assert.rejects(signIn('wrong'), isCode('INVALID_CREDENTIALS'));
            assert.equal(row.failedLoginCount, i);
        }
        await assert.rejects(signIn('wrong'), (err: unknown) => isCode('ACCOUNT_LOCKED')(err) && (err as HttpError).statusCode === 423 && /15 more minutes/.test((err as Error).message));
        assert.ok(row.lockedUntil && row.lockedUntil.getTime() > Date.now());
        assert.equal(row.failedLoginCount, 0);
        const locked = audits.filter((a) => a.action === 'ACCOUNT_LOCKED');
        assert.equal(locked.length, 1);
        assert.equal((locked[0].changes as Record<string, unknown>).failedAttempts, 5);
    });

    it('refuses even the right password while locked, without counting it', async () => {
        row.lockedUntil = new Date(Date.now() + 10 * 60_000);
        await assert.rejects(signIn('Right2026'), isCode('ACCOUNT_LOCKED'));
        assert.equal(row.lastLoginAt, null);
        assert.equal((audits.at(-1)?.changes as Record<string, unknown>).reason, 'Account locked');
    });

    it('lets the user in once the lock has passed, and a sign-in clears the count', async () => {
        Object.assign(row, { lockedUntil: new Date(Date.now() - 1000), failedLoginCount: 3, lastFailedLoginAt: new Date() });
        const result = (await signIn('Right2026')) as LoginResult;
        assert.equal(result.user.username, 'asha.k');
        assert.equal(tokenService.verifyToken(result.token).firstSignIn, true);
        assert.equal(row.failedLoginCount, 0);
        assert.equal(row.lockedUntil, null);
        assert.equal(row.lastFailedLoginAt, null);
        const again = (await signIn('Right2026')) as LoginResult;
        assert.equal(tokenService.verifyToken(again.token).firstSignIn, undefined);
    });
});

describe('the company password policy at sign-in (SEC-01)', () => {
    it('locks after the admin’s number of wrong passwords, for the admin’s length', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), lockout: { maxAttempts: 3, windowMinutes: 10, lockMinutes: 45 } };
        for (let i = 0; i < 2; i++) await assert.rejects(signIn('wrong'), isCode('INVALID_CREDENTIALS'));
        await assert.rejects(signIn('wrong'), (err: unknown) => isCode('ACCOUNT_LOCKED')(err) && /45 more minutes/.test((err as Error).message));
    });

    it('sends a user whose password expired to a short set-password link instead of signing them in', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), expiryDays: 30 };
        Object.assign(row, { passwordChangedAt: new Date(Date.now() - 31 * 86_400_000), failedLoginCount: 2, lastFailedLoginAt: new Date() });
        const result = await signIn('Right2026');
        assert.ok('passwordExpired' in result && result.passwordExpired);
        assert.ok(typeof result.setPasswordToken === 'string' && result.setPasswordToken.length > 20);
        assert.equal(row.lastLoginAt, null, 'not signed in');
        assert.equal(row.failedLoginCount, 0, 'the right password still ends the run of wrong ones');
        assert.equal(invites.length, 1);
        assert.equal(invites[0].purpose, 'expired');
        assert.equal(invites[0].createdBy, null, 'not counted against the forgot-password limit');
        const minutes = (invites[0].expiresAt.getTime() - Date.now()) / 60_000;
        assert.ok(minutes > 14 && minutes <= 15, `link lasts 15 minutes (${minutes})`);
        assert.equal((audits.at(-1)?.changes as Record<string, unknown>).reason, 'Password expired: asked to choose a new one');
    });

    it('issues no link when the password changed while it was being checked (a reset that just committed)', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), expiryDays: 30 };
        Object.assign(row, { passwordChangedAt: new Date(Date.now() - 31 * 86_400_000) });
        const oldHash = row.passwordHash;
        const newHash = await bcrypt.hash('Reset2026', 4);
        // The sign-in reads the row (old hash); the reset commits before the link is issued.
        const user = prisma.user as unknown as { findUnique: (args: { select?: Record<string, unknown> }) => Promise<unknown> };
        const realFind = user.findUnique;
        let reads = 0;
        user.findUnique = async (args) => {
            reads += 1;
            if (reads === 1) return { ...(await realFind(args)) as object, passwordHash: oldHash };
            row.passwordHash = newHash;
            return realFind(args);
        };
        await assert.rejects(signIn('Right2026'), isCode('INVALID_CREDENTIALS'));
        assert.equal(invites.length, 0);
    });

    it('counts from when the account was created when the password was never changed', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), expiryDays: 30 };
        Object.assign(row, { passwordChangedAt: null, createdAt: new Date(Date.now() - 40 * 86_400_000) });
        assert.ok('passwordExpired' in (await signIn('Right2026')));
        Object.assign(row, { createdAt: new Date(Date.now() - 5 * 86_400_000) });
        assert.equal(((await signIn('Right2026')) as LoginResult).user.username, 'asha.k');
    });

    it('never expires passwords while expiry is 0, and still refuses a wrong password first', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), expiryDays: 0 };
        Object.assign(row, { passwordChangedAt: new Date('2020-01-01T00:00:00.000Z') });
        assert.equal(((await signIn('Right2026')) as LoginResult).user.username, 'asha.k');
        storedPolicy = { ...defaultPasswordPolicy(), expiryDays: 30 };
        await assert.rejects(signIn('wrong'), isCode('INVALID_CREDENTIALS'));
        assert.equal(invites.length, 0);
    });
});
