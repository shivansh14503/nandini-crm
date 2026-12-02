import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { settingsService } from '../settings/settings.service.js';
import { loadAssignScope, mayAssign } from './assignmentPolicy.js';

/** The per-person scope from the company setting and the roles / groups / Reports to snapshot (SEC-07). */

const roles = [
    { name: 'Sales', adminPanel: false, permissions: {} },
    { name: 'Admin', adminPanel: true, permissions: {} },
];

afterEach(() => {
    mock.restoreAll();
    setSnapshotForTests(null);
});

describe('loadAssignScope', () => {
    it('reads the person’s reports from the snapshot under “my reports”', async () => {
        mock.method(settingsService, 'read', async () => ({ assignTo: 'myReports', pickersMyGroupsOnly: false }));
        setSnapshotForTests(roles, [[1, 'Sales']], [], [['asha', ['kiran']]]);
        const scope = await loadAssignScope({ id: 1, username: 'asha', role: 'Sales' });
        assert.ok(mayAssign(scope, 'kiran') && mayAssign(scope, 'asha'));
        assert.equal(mayAssign(scope, 'ravi'), false);
    });

    it('uses the person’s current role: an admin is never limited', async () => {
        mock.method(settingsService, 'read', async () => ({ assignTo: 'myGroups', pickersMyGroupsOnly: true }));
        setSnapshotForTests(roles, [[1, 'Admin']], [['asha', ['asha']]]);
        const scope = await loadAssignScope({ id: 1, username: 'asha', role: 'Sales' });
        assert.equal(scope.assign, null);
        assert.equal(scope.listed, null);
    });

    it('limits nobody when the rules can’t be read', async () => {
        mock.method(settingsService, 'read', async () => {
            throw new Error('database down');
        });
        assert.equal((await loadAssignScope({ username: 'asha', role: 'Sales' })).assign, null);
    });
});
