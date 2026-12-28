import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { FULL_PULSE, TEAM_PULSE } from '../../roles/pulseRights.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { assertLocates, locationSightOf } from './location.access.js';

const user = (username: string, role: string) => ({ username, role });
const EVERYBODY = [user('root', 'Super Admin'), user('office', 'Admin'), user('meera', 'Manager'), user('asha', 'Sales'), user('ravi', 'Sales')];
const ROLES = [
    { name: 'Super Admin', adminPanel: true, permissions: {} },
    { name: 'Admin', adminPanel: true, permissions: {}, pulse: FULL_PULSE },
    { name: 'Manager', adminPanel: false, permissions: {}, pulse: { ...TEAM_PULSE, location: true } },
    { name: 'Sales', adminPanel: false, permissions: {} },
];

describe('who sees where somebody is', () => {
    beforeEach(() => setSnapshotForTests(ROLES, [], [], [['meera', ['asha']], ['asha', ['ravi']]], [], EVERYBODY));
    afterEach(() => setSnapshotForTests(null));

    it('takes the right to it: seeing somebody’s activity isn’t enough', () => {
        assert.deepEqual(locationSightOf(user('asha', 'Sales')), { kind: 'nobody' });
        assert.throws(() => assertLocates(user('asha', 'Sales'), 'ravi'), { statusCode: 403 });
        assert.doesNotThrow(() => assertLocates(user('meera', 'Manager'), 'asha'));
    });

    it('never reaches somebody above: an admin can’t locate a Super Admin, nor a manager theirs', () => {
        assert.throws(() => assertLocates(user('office', 'Admin'), 'ROOT'), { statusCode: 403, message: 'You can’t see the location of somebody above you.' });
        assert.throws(() => assertLocates(user('meera', 'Manager'), 'office'), { statusCode: 403 });
        assert.doesNotThrow(() => assertLocates(user('root', 'Super Admin'), 'office'));
    });
});
