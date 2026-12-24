import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../../types/user.types.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { mayCall, whoToCall } from './screen.rows.js';

/** What a row of the dashboards tells whom. */

const user: AuthUser = { id: 1, username: 'neha', role: 'Sales' };
const withView = (view: string) => setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: { activities: { view } } }], [[1, 'Sales']], [['neha', ['neha', 'asha']]], [], []);

describe('the number to call on an activity’s row', () => {
    afterEach(() => setSnapshotForTests(null));

    it('is for whoever the activity is, or who made it', () => {
        withView('own');
        assert.equal(mayCall(user, { assignedTo: ' Neha', createdBy: 'ravi' }), true);
        assert.equal(mayCall(user, { assignedTo: 'ravi', createdBy: 'NEHA' }), true);
    });

    it('is not for somebody who only sees it because they are invited', () => {
        withView('own');
        assert.equal(mayCall(user, { assignedTo: 'ravi', createdBy: 'ravi' }), false);
        withView('group');
        assert.equal(mayCall(user, { assignedTo: 'ravi', createdBy: 'ravi' }), false);
        assert.equal(mayCall(user, { assignedTo: 'asha', createdBy: 'ravi' }), true);
    });

    it('is for everybody who may see everyone’s activities', () => {
        withView('all');
        assert.equal(mayCall(user, { assignedTo: 'ravi', createdBy: 'ravi' }), true);
    });
});

describe('who a row says to call', () => {
    afterEach(() => setSnapshotForTests(null));
    const withContacts = (view: string) => setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: { contacts: { view } } }], [[1, 'Sales']], [['neha', ['neha', 'asha']]], [], []);
    const contact = { mobile: '98100 00001', doNotCall: false, assignedTo: 'ravi', createdBy: 'ravi', isDeleted: false };

    it('is told the number on the record itself, whoever the contact is', () => {
        withContacts('own');
        assert.deepEqual(whoToCall(user, ' Priya ', ' 98200 00002 ', contact), { name: 'Priya', phone: '98200 00002' });
        assert.deepEqual(whoToCall(user, '', '98200 00002'), { name: null, phone: '98200 00002' });
    });

    it('is told the contact’s number only by somebody who may open the contact', () => {
        withContacts('own');
        assert.equal(whoToCall(user, 'Priya', null, contact), null);
        assert.deepEqual(whoToCall(user, 'Priya', null, { ...contact, assignedTo: 'neha' }), { name: 'Priya', phone: '98100 00001' });
        assert.equal(whoToCall(user, 'Priya', null, { ...contact, assignedTo: 'asha' }), null);
        withContacts('group');
        assert.deepEqual(whoToCall(user, 'Priya', null, { ...contact, assignedTo: 'asha' }), { name: 'Priya', phone: '98100 00001' });
        withContacts('all');
        assert.deepEqual(whoToCall(user, 'Priya', '  ', contact), { name: 'Priya', phone: '98100 00001' });
        assert.equal(whoToCall(user, 'Priya', null, { ...contact, isDeleted: true }), null);
        withContacts('none');
        assert.equal(whoToCall(user, 'Priya', null, { ...contact, assignedTo: 'neha' }), null);
    });

    it('is nobody when the contact asked not to be called, or there is no number', () => {
        withContacts('all');
        assert.equal(whoToCall(user, 'Priya', '98200 00002', { ...contact, doNotCall: true }), null);
        assert.equal(whoToCall(user, 'Priya', null, { ...contact, mobile: ' ' }), null);
        assert.equal(whoToCall(user, 'Priya', null), null);
    });
});
