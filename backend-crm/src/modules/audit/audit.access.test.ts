import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { isAuditAdmin, mayReadAdminTrail, toTrailEntries } from './audit.service.js';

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

describe('record trails: acknowledged duplicates (DAT-01)', () => {
    afterEach(() => setSnapshotForTests(null));

    const ack = [
        { ruleId: 'contacts.mobile', module: 'leads', id: 'lead-uuid', code: 'LD-4', visible: true, field: 'mobile', value: '+919811234567' },
        // Written before the visible flag: id and code kept for every match.
        { ruleId: 'contacts.mobile', module: 'contacts', id: 'contact-uuid', code: 'CON-9', field: 'mobile', value: '+919811234567' },
    ];
    const rows = [{ id: 7n, action: 'CREATE', changedBy: 'asha', createdAt: new Date('2026-12-01T10:00:00Z'), changesJson: JSON.stringify({ name: 'Ravi', _duplicatesAcknowledged: ack }) }];

    it("strips the matched records' id and code for a reader who isn't an audit admin", () => {
        setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: {} }]);
        const [entry] = toTrailEntries(rows, user('Sales'));
        const changes = entry.changes as Record<string, unknown>;
        assert.equal(changes.name, 'Ravi');
        assert.deepEqual(changes._duplicatesAcknowledged, [
            { ruleId: 'contacts.mobile', module: 'leads', visible: true, field: 'mobile', value: '+919811234567' },
            { ruleId: 'contacts.mobile', module: 'contacts', field: 'mobile', value: '+919811234567' },
        ]);
        assert.ok(!JSON.stringify(entry).includes('lead-uuid') && !JSON.stringify(entry).includes('LD-4'));
    });

    it('keeps them for an audit admin', () => {
        setSnapshotForTests([{ name: 'Auditor', adminPanel: true, adminAreas: ['monitoring'], permissions: {} }]);
        const [entry] = toTrailEntries(rows, user('Auditor'));
        assert.deepEqual((entry.changes as Record<string, unknown>)._duplicatesAcknowledged, ack);
        assert.equal(entry.id, '7');
    });
});
