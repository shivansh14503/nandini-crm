import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { settingsService } from '../settings/settings.service.js';
import { loadAssignScope, mayAssign } from './assignmentPolicy.js';

/** The per-person scope from the company setting and the roles / groups / Reports to snapshot (SEC-07). */

const roles = [
    { name: 'Sales', adminPanel: false, permissions: {} },
    { name: 'Admin', adminPanel: true, permissions: {} },
    { name: 'HR', adminPanel: true, adminAreas: ['users'], permissions: {} },
    { name: 'Auditor', adminPanel: true, adminAreas: ['monitoring'], permissions: {} },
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

    it('leaves only holders of the Users and security area unlimited, not every admin area (SEC-10)', async () => {
        mock.method(settingsService, 'read', async () => ({ assignTo: 'myGroups', pickersMyGroupsOnly: true }));
        setSnapshotForTests(roles, [[1, 'HR'], [2, 'Auditor']], [['asha', ['asha', 'kiran']], ['ravi', ['ravi']]]);
        const hr = await loadAssignScope({ id: 1, username: 'asha', role: 'HR' });
        assert.equal(hr.assign, null);
        assert.ok(mayAssign(hr, 'ravi'));
        const auditor = await loadAssignScope({ id: 2, username: 'ravi', role: 'Auditor' });
        assert.ok(mayAssign(auditor, 'ravi'));
        assert.equal(mayAssign(auditor, 'asha'), false);
    });

    it('fails closed when the rules can’t be read, and limits nobody only for display (lenient)', async () => {
        mock.method(settingsService, 'read', async () => {
            throw new Error('database down');
        });
        await assert.rejects(loadAssignScope({ username: 'asha', role: 'Sales' }), /database down/);
        assert.equal((await loadAssignScope({ username: 'asha', role: 'Sales' }, { lenient: true })).assign, null);
    });

    it('reads the rules on the write’s transaction and keeps the request’s snapshot', async () => {
        const read = mock.method(settingsService, 'read', async () => ({ assignTo: 'myReports', pickersMyGroupsOnly: false }));
        setSnapshotForTests(roles, [[1, 'Sales']], [], [['asha', ['kiran']]]);
        const tx = {} as never;
        const scope = await loadAssignScope({ id: 1, username: 'asha', role: 'Sales' }, { db: tx });
        assert.equal(read.mock.calls[0]?.arguments[1], tx);
        assert.ok(mayAssign(scope, 'kiran'));
    });
});
