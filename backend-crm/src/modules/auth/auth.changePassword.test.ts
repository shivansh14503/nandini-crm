import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import bcrypt from 'bcrypt';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { HttpError } from '../../utils/httpError.js';
import { authService } from './auth.service.js';
import { defaultPasswordPolicy, type PasswordPolicy } from './passwordPolicy.js';
import { PASSWORD_HISTORY_KEEP } from './passwordHistory.js';
import { sessionService } from './session.service.js';

/** My Profile › Change password under the company policy (SEC-01), on doubles over the real Prisma client. */
let row: { id: number; username: string; isActive: boolean; passwordHash: string; passwordChangedAt: Date | null };
let history: { id: number; userId: number; passwordHash: string; createdAt: Date }[];
let storedPolicy: PasswordPolicy | null;
let nextId: number;
let links: { userId: number; usedAt: Date | null; revokedAt: Date | null }[];
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

const pick = (source: Record<string, unknown>, select?: Record<string, unknown>) =>
    select ? Object.fromEntries(Object.keys(select).map((k) => [k, source[k]])) : { ...source };

beforeEach(async () => {
    row = { id: 5, username: 'asha.k', isActive: true, passwordHash: await bcrypt.hash('Start2026', 4), passwordChangedAt: null };
    history = [];
    storedPolicy = null;
    nextId = 1;
    links = [{ userId: 5, usedAt: null, revokedAt: null }];
    const user = {
        findUnique: async ({ select }: { select?: Record<string, unknown> }) => pick(row, select),
        update: async ({ data }: { data: Partial<typeof row> }) => Object.assign(row, data),
    };
    const passwordHistory = {
        create: async ({ data }: { data: Omit<(typeof history)[number], 'id'> }) => void history.push({ ...data, id: nextId++ }),
        findMany: async ({ where, take, select }: { where: { userId: number }; take?: number; select?: Record<string, unknown> }) =>
            history
                .filter((h) => h.userId === where.userId)
                .sort((a, b) => b.id - a.id)
                .slice(0, take)
                .map((h) => pick(h, select)),
        deleteMany: async ({ where }: { where: { userId: number; id: { lt: number } } }) => {
            history = history.filter((h) => !(h.userId === where.userId && h.id < where.id.lt));
        },
    };
    const userInvite = {
        updateMany: async ({ where, data }: { where: { userId: number }; data: { revokedAt: Date } }) => {
            const open = links.filter((l) => l.userId === where.userId && !l.usedAt && !l.revokedAt);
            for (const l of open) l.revokedAt = data.revokedAt;
            return { count: open.length };
        },
    };
    stub('user', user);
    stub('userInvite', userInvite);
    stub('passwordHistory', passwordHistory);
    stub('moduleSetting', {
        findUnique: async ({ where }: { where: { module_key: { key: string } } }) =>
            where.module_key.key === 'security.passwordPolicy' && storedPolicy
                ? { valueJson: JSON.stringify(storedPolicy), version: 1, updatedBy: 'admin', updatedAt: new Date() }
                : null,
    });
    stub('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => fn({ user, userInvite, passwordHistory, $queryRaw: async () => [{ result: 0 }] }));
    mock.method(auditService, 'record', async () => undefined);
    mock.method(sessionService, 'revokeAllExcept', async () => 0);
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
});

const me = { id: 5, username: 'asha.k', role: 'Sales Executive' };
const session = { jti: 'j1', tracked: true };
let current = 'Start2026';
async function change(to: string) {
    await authService.changePassword(me, session as never, { currentPassword: current, newPassword: to });
    current = to;
}
const weak = (pattern: RegExp) => (err: unknown) => err instanceof HttpError && err.code === 'WEAK_PASSWORD' && pattern.test(err.message);

describe('changePassword under the company password policy', () => {
    beforeEach(() => {
        current = 'Start2026';
    });

    it('keeps the default behaviour: only the current password is refused, but every replaced hash is remembered', async () => {
        await assert.rejects(change('Start2026'), weak(/different from your current password/));
        await change('Second2026');
        await change('Start2026');
        assert.equal(history.length, 2);
        assert.ok(await bcrypt.compare('Second2026', history[1].passwordHash));
        assert.ok(row.passwordChangedAt instanceof Date);
    });

    it('revokes outstanding set-password links (an expired-password link must not outlive the old password)', async () => {
        await change('Second2026');
        assert.ok(links[0].revokedAt instanceof Date);
    });

    it('refuses any of the last N remembered passwords', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), historyCount: 2 };
        await change('Second2026');
        await change('Third2026');
        await assert.rejects(change('Start2026'), weak(/any of your last 2\./));
        await assert.rejects(change('Second2026'), weak(/haven’t used recently/));
        await change('Fourth2026');
        await change('Start2026'); // three back now
    });

    it('applies the company character rules', async () => {
        storedPolicy = { ...defaultPasswordPolicy(), requireUppercase: true, requireSymbol: true };
        await assert.rejects(change('second2026!'), weak(/capital letter/));
        await assert.rejects(change('Second2026'), weak(/symbol/));
        await change('Second2026!');
    });

    it('keeps at most the newest PASSWORD_HISTORY_KEEP hashes', async () => {
        for (let i = 0; i < PASSWORD_HISTORY_KEEP + 2; i++) await change(`Pass${i}word2026`);
        assert.equal(history.length, PASSWORD_HISTORY_KEEP);
        assert.ok(!(await bcrypt.compare('Start2026', history[0].passwordHash)), 'the oldest ones are dropped');
    });
});
