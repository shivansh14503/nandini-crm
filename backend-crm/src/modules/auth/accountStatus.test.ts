import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { accountStillActive, forgetAccountStatus } from './accountStatus.js';
import { tokenService } from './token.service.js';

/** Code review S11: without Redis (or for an untracked session) the account itself must still be active. */
let row: { isActive: boolean; invitePending: boolean } | null;
let reads: number;
let failing: boolean;
const realUser = (prisma as unknown as Record<string, unknown>).user;

beforeEach(() => {
    row = { isActive: true, invitePending: false };
    reads = 0;
    failing = false;
    forgetAccountStatus();
    setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: {} }]);
    Object.defineProperty(prisma, 'user', {
        value: {
            findUnique: async () => {
                reads += 1;
                if (failing) throw new Error('database down');
                return row;
            },
        },
        configurable: true,
        writable: true,
    });
});

afterEach(() => {
    Object.defineProperty(prisma, 'user', { value: realUser, configurable: true, writable: true });
    setSnapshotForTests(null);
    forgetAccountStatus();
});

/** Runs authenticate with an untracked token (Redis is not connected in tests) and returns what it passed to next. */
async function signedInAs(userId: number): Promise<unknown> {
    const token = tokenService.generateToken({ id: userId, username: 'ravi', role: 'Sales' }, { jti: `j${userId}`, tracked: false });
    const req = { cookies: { token }, headers: {}, get: () => undefined } as unknown as Request;
    let passed: unknown = 'not called';
    await authenticate(req, {} as Response, (err?: unknown) => {
        passed = err;
    });
    return passed;
}

describe('sessions Redis cannot vouch for', () => {
    it('let an active account in and refuse a deactivated, deleted or invited one', async () => {
        assert.equal(await signedInAs(1), undefined);
        row = { isActive: false, invitePending: false };
        const refused = await signedInAs(2);
        assert.ok(refused instanceof HttpError && refused.statusCode === 401);
        row = null;
        assert.ok((await signedInAs(3)) instanceof HttpError);
        row = { isActive: true, invitePending: true };
        assert.ok((await signedInAs(4)) instanceof HttpError);
    });

    it('reads the account once per 30 seconds, and again at once after forgetAccountStatus', async () => {
        const t = Date.now();
        assert.equal(await accountStillActive(7, t), true);
        row = { isActive: false, invitePending: false };
        assert.equal(await accountStillActive(7, t + 10_000), true, 'cached');
        assert.equal(reads, 1);
        assert.equal(await accountStillActive(7, t + 31_000), false);
        row = { isActive: true, invitePending: false };
        forgetAccountStatus(7);
        assert.equal(await accountStillActive(7, t + 32_000), true);
        assert.equal(reads, 3);
    });

    it('trusts the token when the database cannot be read either', async () => {
        failing = true;
        assert.equal(await accountStillActive(8), true);
    });
});
