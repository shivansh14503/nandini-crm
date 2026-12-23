import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { helpdeskTeamService } from './helpdeskTeam.service.js';

/** A helpdesk team's lead sees all its tickets, its members the ones nobody has: a change of the team changes what they may see. */

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown): void {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
    setSnapshotForTests(null);
});

/** One group on Prisma doubles; answers what happens to the access snapshot and the caches, in order. */
function install(group: Record<string, unknown>): string[] {
    const events: string[] = [];
    const none = async () => [];
    const tx = {
        securityGroup: { findUnique: async () => ({ id: 1, isActive: true, teamLeadId: null, teamEmail: null, emailToTicket: false, emailAcknowledge: false, ...group }), findFirst: async () => null, update: async () => ({}) },
        user: { findFirst: async () => ({ id: 7, username: 'asha', isActive: true }), findUnique: async () => null },
        helpdeskMailbox: { deleteMany: async () => ({ count: 0 }) },
        ticket: { count: async () => 0 },
        $queryRaw: async () => [{ result: 0 }],
    };
    stub('$transaction', async (fn: (client: unknown) => Promise<unknown>) => {
        await fn(tx);
        events.push('commit');
    });
    stub('role', { findMany: async () => (events.push('access read'), []) });
    stub('securityGroup', { findMany: none });
    stub('securityGroupMember', { findMany: none });
    stub('user', { findMany: none });
    stub('ticket', { groupBy: none });
    mock.method(auditService, 'record', async () => undefined);
    mock.method(cacheService, 'invalidateAreas', async (...areas: string[]) => void events.push(...areas));
    return events;
}

describe('a helpdesk team and what is cached', () => {
    it('gives a new lead the team’s tickets on the dashboards at once', async () => {
        const events = install({ isHelpdeskTeam: false });
        await helpdeskTeamService.save(admin, 1, { leadId: 7, email: null });
        assert.deepEqual(events, ['commit', 'access read', 'dashboard']);
    });

    it('takes them away with the team', async () => {
        const events = install({ isHelpdeskTeam: true });
        await helpdeskTeamService.remove(admin, 1);
        assert.deepEqual(events, ['commit', 'access read', 'dashboard']);
    });
});
