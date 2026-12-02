import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRoleSchema, requestedAdminAreas, updateRoleSchema } from './role.validator.js';

/** Admin › Roles request bodies: the admin areas (SEC-10), and the `adminPanel` switch older clients still send. */

describe('role bodies: adminAreas', () => {
    it('accepts a list of area keys, an empty list or null (full admin)', () => {
        assert.deepEqual(createRoleSchema.parse({ name: 'HR', adminAreas: ['users'], permissions: {} }).adminAreas, ['users']);
        assert.deepEqual(updateRoleSchema.parse({ adminAreas: [] }).adminAreas, []);
        assert.equal(updateRoleSchema.parse({ adminAreas: null }).adminAreas, null);
    });

    it('refuses an unknown area, with the error on adminAreas', () => {
        const result = updateRoleSchema.safeParse({ adminAreas: ['users', 'payroll'] });
        assert.equal(result.success, false);
        assert.equal(result.error?.issues[0]?.path[0], 'adminAreas');
    });
});

describe('requestedAdminAreas', () => {
    it('takes adminAreas when sent, over adminPanel', () => {
        assert.deepEqual(requestedAdminAreas({ adminAreas: ['data'], adminPanel: false }), ['data']);
        assert.equal(requestedAdminAreas({ adminAreas: null, adminPanel: false }), null);
        assert.deepEqual(requestedAdminAreas({ adminAreas: [], adminPanel: true }), []);
    });

    it('reads an older client’s adminPanel: true = full admin, false = none', () => {
        assert.equal(requestedAdminAreas({ adminPanel: true }), null);
        assert.equal(requestedAdminAreas({ adminPanel: true }, { adminPanel: false }), null);
        assert.deepEqual(requestedAdminAreas({ adminPanel: false }, { adminPanel: true }), []);
    });

    it('keeps the role’s areas when an older client sends adminPanel: true for a role that already has some', () => {
        assert.equal(requestedAdminAreas({ adminPanel: true }, { adminPanel: true }), undefined);
    });

    it('changes nothing when neither is sent', () => {
        assert.equal(requestedAdminAreas({}), undefined);
        assert.equal(requestedAdminAreas({}, { adminPanel: true }), undefined);
    });
});
