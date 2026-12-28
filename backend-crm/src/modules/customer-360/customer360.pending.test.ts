import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { JudgedContract } from './customer360.contracts.js';
import { actionOf, byUrgency, contractsPending, isOwn, oursDto, theirsDto, waitsForCustomer, type FoundOurs, type FoundTheirs } from './customer360.pending.js';
import { reminderBody } from './customer360.remind.js';

const TODAY = '2026-12-26';
const person = (name: string) => ({ username: name, name, photoUrl: null, away: false });
const people = { ownerOf: (owner: string | null | undefined) => (owner ? person(owner) : null) };

const role = (name: string, permissions: Record<string, object>) => ({ name, adminPanel: false, permissions });
const as = (roleName: string, username = 'asha') => ({ user: { id: 1, username, role: roleName } as AuthUser });

beforeEach(() =>
    setSnapshotForTests([
        role('Sales', { opportunities: { view: 'all', create: 'all', edit: 'own' }, quotations: { view: 'all', create: 'all', edit: 'own' }, tickets: { view: 'all' }, activities: { view: 'all', create: 'all' } }),
        role('Reader', { opportunities: { view: 'all' }, quotations: { view: 'all' }, tickets: { view: 'all' }, activities: { view: 'all' } }),
        role('Support', { tickets: { view: 'all', edit: 'all' }, quotations: { view: 'all' } }),
    ]),
);
afterEach(() => setSnapshotForTests(null));

const ours = (over: Partial<FoundOurs> = {}): FoundOurs => ({ module: 'tickets', id: 'T1', kind: 'ticket', title: 'E-invoice error', count: null, amount: null, type: null, contact: null, day: null, at: null, late: false, deal: null, ownerText: 'ravi', ...over });

describe('the order of what we owe', () => {
    it('has the late things first, then what is due next, then what has no date', () => {
        const list = [
            ours({ id: 'none' }),
            ours({ id: 'later', day: '2027-01-02' }),
            ours({ id: 'at five', day: '2026-12-26', at: '2026-12-26T11:30:00Z' }),
            ours({ id: 'at four', day: '2026-12-26', at: '2026-12-26T10:30:00Z' }),
            ours({ id: 'late', day: '2026-12-24', late: true }),
            ours({ id: 'latest', day: '2026-12-20', late: true }),
        ];
        assert.deepEqual(list.sort(byUrgency).map(({ id }) => id), ['latest', 'late', 'at four', 'at five', 'later', 'none']);
    });
});

describe('what a contract asks of us', () => {
    const contract = (over: Partial<JudgedContract> = {}): JudgedContract => ({
        id: 'C1',
        assignedTo: 'amit',
        createdBy: 'amit',
        title: 'Tally AMC',
        serial: null,
        yearly: 12000,
        from: '2026-01-05',
        to: '2027-01-04',
        state: 'running',
        daysLeft: 9,
        through: 0.97,
        warn: true,
        quoted: false,
        visits: null,
        renewed: false,
        quoteBy: null,
        renewalDeal: null,
        visitsLeft: 0,
        ...over,
    });
    const pending = (over: Partial<JudgedContract>) => contractsPending([contract(over)], TODAY).map(({ kind, day, late, count }) => ({ kind, day, late, count }));

    it('is a quotation for the next one, from 30 days before the day it is due', () => {
        assert.deepEqual(pending({ quoteBy: '2026-12-20' }), [{ kind: 'renewal', day: '2026-12-20', late: true, count: null }]);
        assert.deepEqual(pending({ quoteBy: TODAY }), [{ kind: 'renewal', day: TODAY, late: false, count: null }]);
        assert.equal(pending({ quoteBy: '2027-01-25' }).length, 1);
        assert.equal(pending({ quoteBy: '2027-01-26' }).length, 0);
    });

    it('is the visits left when it ends soon, never as something late', () => {
        const visits = { used: 4, agreed: 6 };
        assert.deepEqual(pending({ visits, visitsLeft: 2, daysLeft: 60, through: 0.1 }), [{ kind: 'visits', day: '2027-01-04', late: false, count: 2 }]);
        assert.equal(pending({ visits, visitsLeft: 0 }).length, 0);
    });

    it('is the visits left when one is behind an even spread', () => {
        const visits = { used: 1, agreed: 6 };
        assert.equal(pending({ visits, visitsLeft: 5, daysLeft: 200, through: 0.4 }).length, 1);
        assert.equal(pending({ visits, visitsLeft: 5, daysLeft: 220, through: 0.33 }).length, 0);
    });
});

describe('a ticket', () => {
    it('waits for the customer while its clock is stopped, or in a status that stops one', () => {
        const pausing = new Set(['pending customer']);
        assert.equal(waitsForCustomer({ sla: { pausedAt: new Date() }, ticketStatus: 'Open' }, pausing), true);
        assert.equal(waitsForCustomer({ sla: null, ticketStatus: ' Pending Customer ' }, pausing), true);
        assert.equal(waitsForCustomer({ sla: { pausedAt: null }, ticketStatus: 'Open' }, pausing), false);
    });
});

describe('the button of a thing we owe', () => {
    it('opens what is the viewer’s own or nobody’s, and reminds others', () => {
        assert.equal(isOwn('Asha', 'ravi, asha'), true);
        assert.equal(isOwn('asha', ''), true);
        assert.equal(isOwn('asha', 'ravi'), false);
        assert.equal(actionOf(as('Reader'), ours({ ownerText: 'asha' })), 'open');
        assert.equal(actionOf(as('Reader'), ours()), 'remind');
    });

    it('makes the renewal quotation only for who may', () => {
        const mine = { id: 'O1', assignedTo: 'asha', createdBy: 'ravi' };
        const other = { id: 'O2', assignedTo: 'ravi', createdBy: 'ravi' };
        const renewal = (deal: FoundOurs['deal']) => ours({ module: 'contracts', kind: 'renewal', deal });
        assert.equal(actionOf(as('Sales'), renewal(null)), 'quote');
        assert.equal(actionOf(as('Sales'), renewal(mine)), 'quote');
        assert.equal(actionOf(as('Sales'), renewal(other)), 'remind');
        assert.equal(actionOf(as('Reader'), renewal(null)), 'remind');
    });

    it('plans a visit only for who may make an activity', () => {
        const visits = ours({ module: 'contracts', kind: 'visits' });
        assert.equal(actionOf(as('Sales'), visits), 'plan');
        assert.equal(actionOf(as('Reader'), visits), 'remind');
    });

    it('names the deal only to who quotes from it, and the last reminder only where there is one to send', () => {
        const at = new Date('2026-12-26T09:00:00Z');
        const reminded = new Map([['contracts:C1', at]]);
        const found = ours({ module: 'contracts', id: 'C1', kind: 'renewal', deal: { id: 'O2', assignedTo: 'ravi', createdBy: 'ravi' } });
        const reader = oursDto(found, as('Reader'), people, reminded);
        assert.deepEqual([reader.action, reader.opportunityId, reader.remindedAt, reader.owner?.username], ['remind', null, at.toISOString(), 'ravi']);
        const owner = oursDto(found, as('Sales', 'ravi'), people, reminded);
        assert.deepEqual([owner.action, owner.opportunityId, owner.remindedAt], ['quote', 'O2', null]);
        for (const key of ['deal', 'ownerText']) assert.equal(key in owner, false, key);
    });
});

describe('an email about a thing they owe', () => {
    const record = { assignedTo: 'ravi', createdBy: 'ravi' };
    const theirs = (over: Partial<FoundTheirs> = {}): FoundTheirs => ({ module: 'quotations', id: 'Q1', kind: 'quote', title: 'Payroll', count: null, amount: 45000, contact: { id: 'P1', name: 'Kiran' }, since: '2026-12-20', record, ...over });
    const kiran = [{ id: 'P1', canEmail: true }];

    it('is written from its own record by who may edit that', () => {
        assert.deepEqual(theirsDto(theirs(), as('Sales', 'ravi'), kiran).email, { module: 'quotations', id: 'Q1' });
        assert.deepEqual(theirsDto(theirs({ module: 'tickets', id: 'T1', kind: 'ticket' }), as('Support'), []).email, { module: 'tickets', id: 'T1' });
    });

    it('is written from the contact otherwise, when the viewer may write to them', () => {
        assert.deepEqual(theirsDto(theirs(), as('Support'), kiran).email, { module: 'contacts', id: 'P1' });
        assert.deepEqual(theirsDto(theirs({ module: 'development-projects', kind: 'answers', record: null }), as('Sales'), kiran).email, { module: 'contacts', id: 'P1' });
        assert.equal(theirsDto(theirs(), as('Support'), [{ id: 'P1', canEmail: false }]).email, null);
        assert.equal(theirsDto(theirs({ contact: null }), as('Support'), kiran).email, null);
    });

    it('does not say whose the record is', () => {
        assert.equal('record' in theirsDto(theirs(), as('Sales'), kiran), false);
    });
});

describe('a reminder', () => {
    it('says what, for whom and until when', () => {
        const day = (value: string) => `on ${value}`;
        assert.equal(reminderBody(ours({ day: '2026-12-24' }), 'Suvarna Polymers', day), 'Ticket for Suvarna Polymers: E-invoice error, due on 2026-12-24.');
        assert.equal(reminderBody(ours({ kind: 'project', title: null }), 'Suvarna Polymers', day), 'Development project for Suvarna Polymers.');
    });
});
