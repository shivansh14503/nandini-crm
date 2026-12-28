import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import bcrypt from 'bcrypt';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { MailInput, MailResult } from '../../services/mail.service.js';
import { HttpError } from '../../utils/httpError.js';
import { decoyResetHint, INVALID_INVITE_MESSAGE, INVITE_USED_MESSAGE, inviteMail, inviteService, maskEmail } from './invite.service.js';
import { hashInviteToken } from './invite.token.js';
import { defaultPasswordPolicy, type PasswordPolicy } from './passwordPolicy.js';
import { tokenService } from './token.service.js';

/** UserInvite / User doubles on the real Prisma client (restored after each test). */
interface InviteRow {
    id: number;
    userId: number;
    tokenHash: string;
    purpose: string;
    expiresAt: Date;
    usedAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    createdBy: string | null;
}
interface UserRow {
    id: number;
    username: string;
    firstName: string | null;
    fullName: string;
    role: string;
    isActive: boolean;
    invitePending: boolean;
    passwordHash: string;
    passwordChangedAt: Date | null;
    lastLoginAt: Date | null;
    email?: string | null;
    isGroupUser?: boolean;
    failedLoginCount?: number;
    lastFailedLoginAt?: Date | null;
    lockedUntil?: Date | null;
}

type Where = Record<string, unknown>;
const matches = (row: Record<string, unknown>, where: Where = {}) =>
    Object.entries(where).every(([key, cond]) => {
        const value = row[key];
        if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
            const c = cond as { not?: unknown; lt?: number; gt?: Date };
            if ('not' in c) return value !== c.not;
            if ('lt' in c) return (value as number) < (c.lt as number);
            if ('gt' in c) return (value as Date).getTime() > (c.gt as Date).getTime();
        }
        return value === cond;
    });

const admin = { id: 1, username: 'admin', role: 'Admin' };
let invites: InviteRow[];
let users: UserRow[];
let mails: MailInput[];
let audits: AuditEntry[];
let nextId: number;
let history: { id: number; userId: number; passwordHash: string; createdAt: Date }[];
let storedPolicy: PasswordPolicy | null;
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

const pick = (row: Record<string, unknown> | undefined, select?: Record<string, unknown>) => {
    if (!row) return null;
    if (!select) return { ...row };
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(select)) if (key !== 'photo') out[key] = row[key];
    if ('photo' in select) out.photo = null;
    return out;
};

function install() {
    const userInvite = {
        create: async ({ data }: { data: Omit<InviteRow, 'id' | 'usedAt' | 'revokedAt'> }) => {
            const row: InviteRow = { usedAt: null, revokedAt: null, ...data, id: nextId++, createdBy: data.createdBy ?? null };
            invites.push(row);
            return { id: row.id };
        },
        findUnique: async ({ where }: { where: { tokenHash?: string; id?: number } }) => {
            const row = invites.find((i) => (where.id !== undefined ? i.id === where.id : i.tokenHash === where.tokenHash));
            if (!row) return null;
            const user = users.find((u) => u.id === row.userId)!;
            return { ...row, user: { ...user } };
        },
        updateMany: async ({ where, data }: { where: Where; data: Partial<InviteRow> }) => {
            const rows = invites.filter((i) => matches(i as unknown as Record<string, unknown>, where));
            for (const row of rows) Object.assign(row, data);
            return { count: rows.length };
        },
        delete: async ({ where }: { where: { id: number } }) => {
            invites = invites.filter((i) => i.id !== where.id);
            return {};
        },
        count: async ({ where }: { where: Where }) => invites.filter((i) => matches(i as unknown as Record<string, unknown>, where)).length,
    };
    const user = {
        findUnique: async ({ where, select }: { where: { id?: number; username?: string }; select?: Record<string, unknown> }) =>
            pick(users.find((u) => (where.id !== undefined ? u.id === where.id : u.username === where.username)) as never, select),
        findMany: async ({ where, select, take }: { where: Where; select?: Record<string, unknown>; take?: number }) =>
            users
                .filter((u) => matches({ isGroupUser: false, ...u } as unknown as Record<string, unknown>, where))
                .slice(0, take)
                .map((u) => pick(u as never, select)),
        update: async ({ where, data, select }: { where: { id: number }; data: Partial<UserRow>; select?: Record<string, unknown> }) => {
            const row = users.find((u) => u.id === where.id)!;
            Object.assign(row, data);
            return pick(row as never, select);
        },
    };
    const passwordHistory = {
        create: async ({ data }: { data: { userId: number; passwordHash: string; createdAt: Date } }) => {
            history.push({ ...data, id: nextId++ });
            return {};
        },
        findMany: async ({ where, take, select }: { where: { userId: number }; take?: number; select?: Record<string, unknown> }) =>
            history
                .filter((h) => h.userId === where.userId)
                .sort((a, b) => b.id - a.id)
                .slice(0, take)
                .map((h) => pick(h as never, select)),
        deleteMany: async ({ where }: { where: { userId: number; id: { lt: number } } }) => {
            const before = history.length;
            history = history.filter((h) => !(h.userId === where.userId && h.id < where.id.lt));
            return { count: before - history.length };
        },
    };
    stub('userInvite', userInvite);
    stub('user', user);
    stub('passwordHistory', passwordHistory);
    stub('moduleSetting', {
        findUnique: async ({ where }: { where: { module_key: { key: string } } }) =>
            where.module_key.key === 'security.passwordPolicy' && storedPolicy
                ? { valueJson: JSON.stringify(storedPolicy), version: 1, updatedBy: 'admin', updatedAt: new Date() }
                : null,
    });
    stub('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => {
        const snapshot = { invites: invites.map((i) => ({ ...i })), users: users.map((u) => ({ ...u })) };
        try {
            return await fn({ userInvite, user, passwordHistory, $queryRaw: async () => [{ result: 0 }] });
        } catch (err) {
            invites = snapshot.invites;
            users = snapshot.users;
            throw err;
        }
    });
    mock.method(auditService, 'record', async (_tx: unknown, entry: AuditEntry) => void audits.push(entry));
    mock.method(auditService, 'enqueue', async (entry: AuditEntry) => void audits.push(entry));
}

function mailReturns(result: MailResult, configured = true) {
    mock.method(inviteMail, 'isMailConfigured', () => configured);
    mock.method(inviteMail, 'loadTemplate', async () => null);
    mock.method(inviteMail, 'logoUrl', async () => '');
    mock.method(inviteMail, 'sendMail', async (input: MailInput) => {
        mails.push(input);
        return result;
    });
}

/** The token inside the last email's plain-text link. */
const lastToken = () => /token=([A-Za-z0-9_-]{43})/.exec(mails.at(-1)?.text ?? '')?.[1] ?? '';

const recipient = { id: 7, username: 'asha.k', email: 'asha@nandiniinfosys.com', firstName: 'Asha', fullName: 'Asha Kapoor' };

async function rejectsInvalid(promise: Promise<unknown>) {
    await assert.rejects(promise, (err: unknown) => err instanceof HttpError && err.statusCode === 400 && err.code === 'INVALID_INVITE' && err.message === INVALID_INVITE_MESSAGE);
}

async function rejectsUsed(promise: Promise<unknown>) {
    await assert.rejects(promise, (err: unknown) => err instanceof HttpError && err.statusCode === 400 && err.code === 'INVITE_USED' && err.message === INVITE_USED_MESSAGE);
}

beforeEach(() => {
    nextId = 1;
    invites = [];
    history = [];
    storedPolicy = null;
    mails = [];
    audits = [];
    users = [
        { id: 1, username: 'admin', firstName: 'Rahul', fullName: 'Rahul Mehta', role: 'Admin', isActive: true, invitePending: false, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: 'rahul@nandiniinfosys.com' },
        { id: 7, username: 'asha.k', firstName: 'Asha', fullName: 'Asha Kapoor', role: 'Sales Executive', isActive: true, invitePending: true, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: 'asha@nandiniinfosys.com' },
    ];
    install();
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
});

describe('inviteService.send', () => {
    it('emails a link whose token is stored only as a hash, valid for 72 hours, and audits it without the token', async () => {
        mailReturns({ status: 'sent', logId: 'l1' });
        const now = new Date('2026-11-27T10:00:00.000Z');
        const outcome = await inviteService.send(admin, recipient, 'invite', now);
        assert.deepEqual(outcome, { status: 'sent', purpose: 'invite', sentTo: 'asha@nandiniinfosys.com', expiresAt: '2026-11-30T10:00:00.000Z' });
        assert.equal(mails.length, 1);
        assert.equal(mails[0].to, 'asha@nandiniinfosys.com');
        assert.equal(mails[0].kind, 'user_invite');
        const token = lastToken();
        assert.equal(invites.length, 1);
        assert.equal(invites[0].tokenHash, hashInviteToken(token));
        assert.notEqual(invites[0].tokenHash, token);
        assert.match(mails[0].html, /Rahul Mehta added you/);
        const audit = audits.find((a) => a.action === 'INVITE_SENT');
        assert.deepEqual(audit?.changes, { purpose: 'invite', email: 'sent', expiresAt: '2026-11-30T10:00:00.000Z' });
        assert.equal(JSON.stringify(audits).includes(token), false);
    });

    it('stops the older links once a new one is sent', async () => {
        mailReturns({ status: 'sent' });
        await inviteService.send(admin, recipient, 'invite');
        await inviteService.send(admin, recipient, 'invite');
        assert.equal(invites.length, 2);
        assert.notEqual(invites[0].revokedAt, null);
        assert.equal(invites[1].revokedAt, null);
    });

    it('reports a failed send with the reason, drops the new link and keeps the older one working', async () => {
        mailReturns({ status: 'sent' });
        await inviteService.send(admin, recipient, 'invite');
        mailReturns({ status: 'failed', error: '550 mailbox unavailable' });
        const outcome = await inviteService.send(admin, recipient, 'invite');
        assert.deepEqual(outcome, { status: 'failed', purpose: 'invite', sentTo: recipient.email, error: '550 mailbox unavailable' });
        assert.equal(invites.length, 1);
        assert.equal(invites[0].revokedAt, null);
        assert.deepEqual(audits.at(-1)?.changes, { purpose: 'invite', email: 'failed' });
    });

    it('says so when outgoing email is turned off, without creating a link', async () => {
        mailReturns({ status: 'skipped' }, false);
        const outcome = await inviteService.send(admin, recipient, 'reset');
        assert.equal(outcome.status, 'mail_disabled');
        assert.match('error' in outcome ? outcome.error : '', /Outbound Email/);
        assert.equal(invites.length, 0);
        assert.equal(mails.length, 0);
    });
});

describe('inviteService.verify / accept', () => {
    async function sendLink(purpose: 'invite' | 'reset' = 'invite') {
        mailReturns({ status: 'sent' });
        await inviteService.send(admin, recipient, purpose);
        return lastToken();
    }

    it('tells the page who the link is for', async () => {
        const token = await sendLink();
        const check = await inviteService.verify(token);
        assert.equal(check.username, 'asha.k');
        assert.equal(check.name, 'Asha');
        assert.equal(check.purpose, 'invite');
    });

    it('answers every bad link the same way', async () => {
        const token = await sendLink();
        await rejectsInvalid(inviteService.verify('not-a-token'));
        await rejectsInvalid(inviteService.verify(undefined));
        await rejectsInvalid(inviteService.verify(`${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`));
        await rejectsInvalid(inviteService.verify(token, new Date(Date.now() + 73 * 60 * 60 * 1000)));
        users[1].isActive = false;
        await rejectsInvalid(inviteService.verify(token));
    });

    it('sets the password with the app rules, burns the link, clears Invited and signs the user in', async () => {
        const token = await sendLink();
        await assert.rejects(inviteService.accept(token, 'short'), (err: unknown) => err instanceof HttpError && err.code === 'WEAK_PASSWORD');
        // A refused password leaves the link working.
        assert.equal(invites[0].usedAt, null);

        const result = await inviteService.accept(token, 'Welcome2026', { ip: '10.0.0.5' });
        assert.equal(result.user.username, 'asha.k');
        assert.equal(tokenService.verifyToken(result.token).firstSignIn, true);
        assert.notEqual(invites[0].usedAt, null);
        assert.equal(users[1].invitePending, false);
        assert.ok(users[1].passwordChangedAt);
        assert.equal(await bcrypt.compare('Welcome2026', users[1].passwordHash), true);
        assert.deepEqual(
            audits.map((a) => a.action),
            ['INVITE_SENT', 'PASSWORD_SET', 'LOGIN'],
        );
        assert.equal(JSON.stringify(audits).includes('Welcome2026'), false);
        // Single use: a second visit is told to sign in, never offered a new link (CRM-485).
        await rejectsUsed(inviteService.accept(token, 'Another2026'));
        await rejectsUsed(inviteService.verify(token));
        // A used link past its expiry still says so.
        await rejectsUsed(inviteService.verify(token, new Date(Date.now() + 73 * 60 * 60 * 1000)));
    });

    it('a used link stops every other outstanding link of the user', async () => {
        const first = await sendLink();
        invites[0].revokedAt = null; // as if both were live (two sends racing)
        mailReturns({ status: 'sent' });
        await inviteService.send(admin, recipient, 'invite');
        invites[0].revokedAt = null;
        await inviteService.accept(lastToken(), 'Welcome2026');
        // The password was set after the first link was sent: it is spent too.
        await rejectsUsed(inviteService.verify(first));
    });

    it('a link sent before the password was changed elsewhere says the password is set (CRM-485)', async () => {
        users[1].invitePending = false;
        const token = await sendLink('reset');
        users[1].passwordChangedAt = new Date(Date.now() + 1000); // changed on My Profile after the email
        invites[0].revokedAt = new Date();
        await rejectsUsed(inviteService.verify(token));
    });

    it('a link that expired or was replaced before any password was set stays a plain invalid link (new link allowed)', async () => {
        const first = await sendLink();
        await rejectsInvalid(inviteService.verify(first, new Date(Date.now() + 73 * 60 * 60 * 1000)));
        await sendLink();
        await rejectsInvalid(inviteService.verify(first));
    });

    it('a used link of a deactivated account answers like any bad link', async () => {
        const token = await sendLink();
        await inviteService.accept(token, 'Welcome2026');
        users[1].isActive = false;
        await rejectsInvalid(inviteService.verify(token));
    });

    it('a reset link refuses the current password', async () => {
        users[1].invitePending = false;
        users[1].passwordHash = await bcrypt.hash('Current2026', 4);
        const token = await sendLink('reset');
        await assert.rejects(inviteService.accept(token, 'Current2026'), /different from your current password/);
        await inviteService.accept(token, 'Brandnew2026');
    });

    it('a reset link remembers the replaced password and refuses the last N under the policy (SEC-01)', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), historyCount: 2 };
        users[1].invitePending = false;
        users[1].passwordHash = await bcrypt.hash('First2026', 4);
        await inviteService.accept(await sendLink('reset'), 'Second2026');
        assert.equal(history.length, 1);
        assert.ok(await bcrypt.compare('First2026', history[0].passwordHash), 'only the hash is kept');
        await assert.rejects(inviteService.accept(await sendLink('reset'), 'First2026'), /any of your last 2\./);
        await inviteService.accept(await sendLink('reset'), 'Third2026');
        await inviteService.accept(await sendLink('reset'), 'Fourth2026');
        // Remembered: Third (current is Fourth), Second, First; only the last 2 count.
        await assert.rejects(inviteService.accept(await sendLink('reset'), 'Second2026'), /haven’t used recently/);
        await inviteService.accept(await sendLink('reset'), 'First2026');
    });

    it('an invite link keeps no history (the stored hash is of a random secret)', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), historyCount: 5 };
        await inviteService.accept(await sendLink(), 'Welcome2026');
        assert.equal(history.length, 0);
    });

    it('a link applies the company rules', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), minLength: 12, requireSymbol: true };
        users[1].invitePending = false;
        const token = await sendLink('reset');
        await assert.rejects(inviteService.accept(token, 'Brandnew2026'), /at least one symbol/);
        await assert.rejects(inviteService.accept(token, 'Brand2026!'), /at least 12 characters/);
        await inviteService.accept(token, 'Brandnew2026!');
    });

    it('a new password from a link ends a lockout', async () => {
        Object.assign(users[1], { failedLoginCount: 3, lastFailedLoginAt: new Date(), lockedUntil: new Date(Date.now() + 10 * 60_000) });
        const token = await sendLink();
        await inviteService.accept(token, 'Welcome2026');
        assert.equal(users[1].failedLoginCount, 0);
        assert.equal(users[1].lastFailedLoginAt, null);
        assert.equal(users[1].lockedUntil, null);
    });
});

describe('inviteService.requestPasswordReset (Forgot password)', () => {
    const now = new Date('2026-11-27T10:00:00.000Z');
    beforeEach(() => {
        users.push({
            id: 9,
            username: 'vikram.s',
            firstName: 'Vikram',
            fullName: 'Vikram Shah',
            role: 'Sales Executive',
            isActive: true,
            invitePending: false,
            passwordHash: 'x',
            passwordChangedAt: null,
            lastLoginAt: null,
            email: 'vikram@nandiniinfosys.com',
        });
    });

    it('emails a reset link found by username, saying the user asked for it, and audits it as self-service', async () => {
        mailReturns({ status: 'sent' });
        assert.equal(await inviteService.requestPasswordReset('vikram.s', { ip: '10.0.0.5' }, now), 'sent');
        assert.equal(mails.length, 1);
        assert.equal(mails[0].to, 'vikram@nandiniinfosys.com');
        assert.equal(mails[0].kind, 'password_reset_link');
        assert.match(mails[0].text, /We received a request to reset the password/);
        assert.equal(invites[0].purpose, 'reset');
        assert.equal(invites[0].createdBy, 'vikram.s');
        assert.equal(invites[0].expiresAt.toISOString(), '2026-11-30T10:00:00.000Z');
        const audit = audits.find((a) => a.action === 'INVITE_SENT');
        assert.equal(audit?.changedBy, 'vikram.s');
        assert.deepEqual(audit?.changes, { purpose: 'reset', email: 'sent', requestedBy: 'self', ip: '10.0.0.5', expiresAt: '2026-11-30T10:00:00.000Z' });
    });

    it('finds the account by work email in any case', async () => {
        mailReturns({ status: 'sent' });
        assert.equal(await inviteService.requestPasswordReset('  Vikram@NandiniInfosys.com ', {}, now), 'sent');
        assert.equal(mails[0].to, 'vikram@nandiniinfosys.com');
    });

    it('sends an Invited user their invite again', async () => {
        mailReturns({ status: 'sent' });
        await inviteService.requestPasswordReset('asha.k', {}, now);
        assert.equal(invites[0].purpose, 'invite');
    });

    it('sends nothing for an unknown, deactivated or email-less account', async () => {
        mailReturns({ status: 'sent' });
        users.push({ id: 10, username: 'gone', firstName: null, fullName: 'Gone', role: 'Sales Executive', isActive: false, invitePending: false, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: 'gone@nandiniinfosys.com' });
        users.push({ id: 11, username: 'nomail', firstName: null, fullName: 'No Mail', role: 'Sales Executive', isActive: true, invitePending: false, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: null });
        for (const who of ['nobody', 'nobody@nandiniinfosys.com', 'gone', 'gone@nandiniinfosys.com', 'nomail', '   ']) {
            assert.equal(await inviteService.requestPasswordReset(who, {}, now), 'skipped', who);
        }
        assert.equal(mails.length, 0);
        assert.equal(invites.length, 0);
    });

    it('sends nothing when an email address is shared by more than one active person', async () => {
        mailReturns({ status: 'sent' });
        users.push({ id: 12, username: 'vikram.dup', firstName: null, fullName: 'Dup', role: 'Sales Executive', isActive: true, invitePending: false, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: 'vikram@nandiniinfosys.com' });
        assert.equal(await inviteService.requestPasswordReset('vikram@nandiniinfosys.com', {}, now), 'skipped');
        assert.equal(mails.length, 0);
    });

    it('stops after 3 self-service links an hour for one account', async () => {
        mailReturns({ status: 'sent' });
        for (let i = 0; i < 3; i++) assert.equal(await inviteService.requestPasswordReset('vikram.s', {}, now), 'sent');
        assert.equal(await inviteService.requestPasswordReset('vikram.s', {}, now), 'skipped');
        assert.equal(mails.length, 3);
        // An hour later it works again.
        assert.equal(await inviteService.requestPasswordReset('vikram.s', {}, new Date(now.getTime() + 61 * 60_000)), 'sent');
    });
});

describe('Forgot password: the masked address in the answer', () => {
    beforeEach(() => {
        users.push({ id: 9, username: 'vikram.s', firstName: 'Vikram', fullName: 'Vikram Shah', role: 'Sales Executive', isActive: true, invitePending: false, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: 'vikram@nandiniinfosys.com' });
        users.push({ id: 10, username: 'gone', firstName: null, fullName: 'Gone', role: 'Sales Executive', isActive: false, invitePending: false, passwordHash: 'x', passwordChangedAt: null, lastLoginAt: null, email: 'zed@nandiniinfosys.com' });
    });

    it('masks an email to its first character and domain', () => {
        assert.equal(maskEmail('asha.k@company.com'), 'a***@company.com');
        assert.equal(maskEmail('nope'), '***');
    });

    it('shows the account’s real work email, masked', async () => {
        assert.equal(await inviteService.resetRecipientHint('vikram.s'), 'v***@nandiniinfosys.com');
        assert.equal(await inviteService.resetRecipientHint(' vikram@nandiniinfosys.com '), 'v***@nandiniinfosys.com');
    });

    it('shows a stand-in shaped the same way for an unknown or deactivated account', async () => {
        assert.equal(decoyResetHint('nobody', 'nandiniinfosys.com'), 'n***@nandiniinfosys.com');
        assert.match(await inviteService.resetRecipientHint('nobody'), /^n\*\*\*@[a-z0-9.-]+$/);
        // Deactivated: the stand-in from what was typed, not the account's own address (zed@…).
        assert.match(await inviteService.resetRecipientHint('gone'), /^g\*\*\*@/);
        assert.equal(await inviteService.resetRecipientHint('who@else.com'), 'w***@else.com');
    });
});
