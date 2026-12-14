import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { helpdeskTeamsByUser, setSnapshotForTests } from '../roles/roleRegistry.js';
import { canAccessTicket, reachesThroughTeam, ticketScopeWhere } from './helpdeskTeam.access.js';

const OWN = { view: 'own', create: 'all', edit: 'own', delete: 'own', export: 'none', import: 'none' };
const user = { id: 7, username: 'asha', role: 'Support' };

function withTeams(teams: { member: number[]; lead: number[] }, tickets: Record<string, string> = OWN) {
    setSnapshotForTests([{ name: 'Support', adminPanel: false, permissions: { tickets } }], [], [], [], [['asha', teams]]);
}

describe('helpdeskTeamsByUser', () => {
    it('lists the active teams a person is in and those they lead', () => {
        const map = helpdeskTeamsByUser(
            [
                { id: 1, isActive: true, isHelpdeskTeam: true, teamLeadId: 7 },
                { id: 2, isActive: true, isHelpdeskTeam: false, teamLeadId: null },
                { id: 3, isActive: false, isHelpdeskTeam: true, teamLeadId: 7 },
                { id: 4, isActive: true, isHelpdeskTeam: true, teamLeadId: 99 },
            ],
            [
                { groupId: 1, username: 'Ravi' },
                { groupId: 2, username: 'Ravi' },
                { groupId: 3, username: 'Ravi' },
                { groupId: 4, username: 'Asha' },
            ],
            [
                { id: 7, username: 'Asha' },
                { id: 8, username: 'Ravi' },
            ],
        );
        assert.deepEqual(map.get('ravi'), { member: [1], lead: [] });
        assert.deepEqual(map.get('asha'), { member: [4], lead: [1] });
    });
});

describe('ticket access through a helpdesk team', () => {
    afterEach(() => setSnapshotForTests(null));

    it('opens a team’s unassigned tickets to its members and all of them to its lead', () => {
        const teams = { member: [1], lead: [2] };
        assert.equal(reachesThroughTeam(teams, { teamId: 1, assignedTo: '' }), true);
        assert.equal(reachesThroughTeam(teams, { teamId: 1, assignedTo: 'ravi' }), false);
        assert.equal(reachesThroughTeam(teams, { teamId: 2, assignedTo: 'ravi' }), true);
        assert.equal(reachesThroughTeam(teams, { teamId: 3, assignedTo: '' }), false);
        assert.equal(reachesThroughTeam(teams, { teamId: null, assignedTo: '' }), false);
    });

    it('lets a member view and edit a queued ticket, but not delete it', () => {
        withTeams({ member: [1], lead: [] });
        const queued = { teamId: 1, assignedTo: '', createdBy: 'web' };
        assert.equal(canAccessTicket(user, queued, 'view'), true);
        assert.equal(canAccessTicket(user, queued, 'edit'), true);
        assert.equal(canAccessTicket(user, queued, 'delete'), false);
        assert.equal(canAccessTicket(user, { teamId: 1, assignedTo: 'ravi', createdBy: 'web' }, 'view'), false);
        assert.equal(canAccessTicket(user, { teamId: null, assignedTo: 'asha', createdBy: 'web' }, 'view'), true);
    });

    it('gives nothing to a role with no right on Tickets', () => {
        withTeams({ member: [1], lead: [1] }, { view: 'none', create: 'none', edit: 'none', delete: 'none', export: 'none', import: 'none' });
        assert.equal(canAccessTicket(user, { teamId: 1, assignedTo: '', createdBy: 'web' }, 'view'), false);
    });

    it('adds the teams to the list filter', () => {
        withTeams({ member: [1], lead: [2] });
        assert.deepEqual(ticketScopeWhere(user, 'view'), {
            OR: [{ assignedTo: 'asha' }, { createdBy: 'asha' }, { teamId: { in: [2] } }, { teamId: { in: [1] }, assignedTo: '' }],
        });
        assert.deepEqual(ticketScopeWhere(user, 'delete'), { OR: [{ assignedTo: 'asha' }, { createdBy: 'asha' }] });
        withTeams({ member: [], lead: [] });
        assert.deepEqual(ticketScopeWhere(user, 'view'), { OR: [{ assignedTo: 'asha' }, { createdBy: 'asha' }] });
    });
});
