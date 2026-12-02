import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { sessionService } from '../auth/session.service.js';
import { sessionsAdminService } from './sessionsAdmin.service.js';

/** Admin › Sessions sign-outs (SEC-02): who may sign out whom, and people whose user row is gone. */

const users = new Map([
    [1, { id: 1, username: 'admin', fullName: 'Asha Admin', role: 'Admin' }],
    [2, { id: 2, username: 'owner', fullName: 'Sam Super', role: 'Super Admin' }],
    [3, { id: 3, username: 'rep', fullName: 'Ravi Rep', role: 'Sales' }],
    [4, { id: 4, username: 'hr', fullName: 'Hema HR', role: 'HR' }],
]);
/** Admin is a full admin (no list), HR holds Users and security only (SEC-10). */
const roles = [
    { name: 'Admin', adminPanel: true, adminAreasJson: null },
    { name: 'HR', adminPanel: true, adminAreasJson: JSON.stringify(['users']) },
    { name: 'Sales', adminPanel: false, adminAreasJson: null },
];
const real = new Map<string, unknown>();
let audits: AuditEntry[];

beforeEach(() => {
    audits = [];
    real.set('user', (prisma as unknown as Record<string, unknown>).user);
    real.set('role', (prisma as unknown as Record<string, unknown>).role);
    Object.defineProperty(prisma, 'user', {
        value: { findUnique: async ({ where }: { where: { id: number } }) => users.get(where.id) ?? null },
        configurable: true,
        writable: true,
    });
    Object.defineProperty(prisma, 'role', { value: { findMany: async () => roles }, configurable: true, writable: true });
    mock.method(auditService, 'enqueue', async (entry: AuditEntry) => void audits.push(entry));
    mock.method(sessionService, 'revokeOne', async () => true);
    mock.method(sessionService, 'revokeAll', async () => 2);
    mock.method(sessionService, 'revokeAllExcept', async () => 1);
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
});

const admin = { id: 1, username: 'admin', role: 'Admin' };
const superAdmin = { id: 2, username: 'owner', role: 'Super Admin' };
const own = { jti: 'mine', tracked: true };

describe('sessionsAdminService sign-outs', () => {
    it('refuses an Admin signing out a Super Admin (403 SUPER_ADMIN_ONLY), as Admin › Users does', async () => {
        await assert.rejects(sessionsAdminService.revokeOne(admin, own, 2, 'x'), (err: { status?: number; statusCode?: number; details?: { code?: string } }) => {
            assert.equal(err.statusCode ?? err.status, 403);
            return true;
        });
        await assert.rejects(sessionsAdminService.revokeAll(admin, own, 2));
        assert.equal(audits.length, 0);
    });

    it('refuses an admin holding only some areas signing out someone with areas they lack (403 ADMIN_AREA_NOT_HELD)', async () => {
        const hr = { id: 4, username: 'hr', role: 'HR' };
        await assert.rejects(sessionsAdminService.revokeAll(hr, own, 1), (err: { statusCode?: number; status?: number; code?: string }) => {
            assert.equal(err.statusCode ?? err.status, 403);
            assert.equal(err.code, 'ADMIN_AREA_NOT_HELD');
            return true;
        });
        assert.deepEqual(await sessionsAdminService.revokeAll(hr, own, 3), { signedOutSessions: 2 });
    });

    it('lets a Super Admin sign out a Super Admin, and an Admin sign out anyone else', async () => {
        await sessionsAdminService.revokeOne(superAdmin, own, 2, 'other');
        assert.deepEqual(await sessionsAdminService.revokeAll(admin, own, 3), { signedOutSessions: 2 });
        assert.equal(audits.length, 2);
    });

    it('signs out every other session when the admin picks themselves', async () => {
        assert.deepEqual(await sessionsAdminService.revokeAll(admin, own, 1), { signedOutSessions: 1 });
    });

    it('can sign out a person whose user row is gone', async () => {
        await sessionsAdminService.revokeOne(admin, own, 99, 'left-behind');
        assert.deepEqual(await sessionsAdminService.revokeAll(admin, own, 99), { signedOutSessions: 2 });
        assert.equal(audits[0]?.entityId, '99');
    });

    it('404s an unknown person with nothing to sign out', async () => {
        mock.method(sessionService, 'revokeAll', async () => 0);
        await assert.rejects(sessionsAdminService.revokeAll(admin, own, 99), (err: { statusCode?: number; status?: number }) => (err.statusCode ?? err.status) === 404);
    });
});
