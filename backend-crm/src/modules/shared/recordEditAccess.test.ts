import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { assertRecordEditable, canEditRecord, VIEW_ONLY_RECORD_MESSAGE } from './recordEditAccess.js';

const user = (role: string, username = 'palak'): AuthUser => ({ id: 1, username, role });
const theirs = { assignedTo: 'nupur', createdBy: 'nupur' };
const mine = { assignedTo: 'palak', createdBy: 'nupur' };

const ROLES = [
    {
        name: 'Viewer',
        adminPanel: false,
        permissions: {
            leads: { view: 'all', create: 'all', edit: 'none', delete: 'none' },
            quotations: { view: 'all', create: 'all', edit: 'none', delete: 'none' },
            products: { view: 'all', edit: 'none' },
        },
    },
    {
        name: 'Owner',
        adminPanel: false,
        permissions: {
            leads: { view: 'all', create: 'all', edit: 'own', delete: 'own' },
            opportunities: { view: 'all', create: 'all', edit: 'group', delete: 'none' },
            tickets: { view: 'all', create: 'all', edit: 'own', delete: 'none' },
            activities: { view: 'all', create: 'all', edit: 'own', delete: 'own' },
            products: { view: 'all', edit: 'all' },
        },
    },
];

describe('canEditRecord (CRM-489: records the user can only view)', () => {
    afterEach(() => setSnapshotForTests(null));

    it('refuses every record when the role has no Edit, even ones the user owns', () => {
        setSnapshotForTests(ROLES);
        const viewer = user('Viewer');
        assert.equal(canEditRecord(viewer, 'leads', mine), false);
        assert.equal(canEditRecord(viewer, 'leads', theirs), false);
        assert.equal(canEditRecord(viewer, 'quotations', mine), false);
        assert.equal(canEditRecord(viewer, 'products', {}), false);
    });

    it("follows the Edit scope: Own reaches the user's records only, Group their teammates' too", () => {
        setSnapshotForTests(ROLES, [], [['palak', ['palak', 'ravi']]]);
        const owner = user('Owner');
        assert.equal(canEditRecord(owner, 'leads', mine), true);
        assert.equal(canEditRecord(owner, 'leads', { assignedTo: 'ravi', createdBy: 'palak' }), true);
        assert.equal(canEditRecord(owner, 'leads', theirs), false);
        assert.equal(canEditRecord(owner, 'opportunities', { assignedTo: 'ravi', createdBy: 'ravi' }), true);
        assert.equal(canEditRecord(owner, 'opportunities', theirs), false);
        assert.equal(canEditRecord(owner, 'products', {}), true);
    });

    it("lets a helpdesk team reach its unassigned tickets, and an activity's invitee only reply", () => {
        setSnapshotForTests(ROLES, [], [], [], [['palak', { lead: [], member: [4] }]]);
        const owner = user('Owner');
        assert.equal(canEditRecord(owner, 'tickets', { assignedTo: '', createdBy: 'nupur', teamId: 4 }), true);
        assert.equal(canEditRecord(owner, 'tickets', { assignedTo: 'nupur', createdBy: 'nupur', teamId: 4 }), false);
        assert.equal(canEditRecord(owner, 'activities', { ...theirs, attendees: [{ username: 'palak' }] }), false);
    });

    it('answers 403 with the view-only message', () => {
        setSnapshotForTests(ROLES);
        assert.throws(
            () => assertRecordEditable(user('Owner'), 'leads', theirs),
            (err: unknown) => err instanceof HttpError && err.statusCode === 403 && err.message === VIEW_ONLY_RECORD_MESSAGE,
        );
        assert.doesNotThrow(() => assertRecordEditable(user('Owner'), 'leads', mine));
    });
});
