import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { isAuditAdmin, mayReadAdminTrail } from './audit.service.js';

/** Who reads the admin-area record trails (SEC-10): Monitoring reads every trail, each area its own. */

const user = (role: string) => ({ role });

describe('admin-area trails', () => {
    afterEach(() => setSnapshotForTests(null));

    it('lets Monitoring and full admins read every trail', () => {
        setSnapshotForTests([
            { name: 'Auditor', adminPanel: true, adminAreas: ['monitoring'], permissions: {} },
            { name: 'Admin', adminPanel: true, permissions: {} },
        ]);
        assert.equal(isAuditAdmin(user('Auditor')), true);
        assert.equal(isAuditAdmin(user('Admin')), true);
        for (const type of ['User', 'Role', 'SecurityGroup', 'PdfTemplate', 'Scorecard', 'form-configs'] as const) {
            assert.equal(mayReadAdminTrail(user('Auditor'), type), true, type);
        }
    });

    it('lets Users and security read user, role and group trails, and Customization the template and form trails', () => {
        setSnapshotForTests([
            { name: 'HR', adminPanel: true, adminAreas: ['users'], permissions: {} },
            { name: 'Designer', adminPanel: true, adminAreas: ['customization'], permissions: {} },
        ]);
        assert.equal(isAuditAdmin(user('HR')), false);
        assert.deepEqual(
            (['User', 'Role', 'SecurityGroup', 'PdfTemplate', 'Scorecard', 'form-configs'] as const).map((t) => mayReadAdminTrail(user('HR'), t)),
            [true, true, true, false, false, false],
        );
        assert.deepEqual(
            (['User', 'Role', 'SecurityGroup', 'PdfTemplate', 'Scorecard', 'form-configs'] as const).map((t) => mayReadAdminTrail(user('Designer'), t)),
            [false, false, false, true, true, true],
        );
    });

    it('gives other roles no admin-area trail', () => {
        setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: {} }]);
        assert.equal(mayReadAdminTrail(user('Sales'), 'Role'), false);
        assert.equal(mayReadAdminTrail(user('Sales'), 'Lead'), false);
    });
});
