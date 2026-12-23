import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../../types/user.types.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { mayCall } from './screen.rows.js';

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
