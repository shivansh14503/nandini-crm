import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { setSnapshotForTests } from './roleRegistry.js';
import { userRoleTier } from './roleTier.js';

describe('userRoleTier', () => {
    setSnapshotForTests(
        [
            { name: 'Super Admin', adminPanel: true, permissions: {} },
            { name: 'Administrator', adminPanel: true, permissions: {} },
            { name: 'Holiday Keeper', adminPanel: true, adminAreas: ['company'], permissions: {} },
            { name: 'Sales Manager', adminPanel: false, permissions: {} },
            { name: 'Sales Executive', adminPanel: false, permissions: {} },
        ],
        [],
        [],
        [['anshul', ['abinash']]],
    );
    after(() => setSnapshotForTests(null));

    it('labels full admins and Super Admin as admin', () => {
        assert.equal(userRoleTier('Super Admin', 'root'), 'admin');
        assert.equal(userRoleTier('Administrator', 'a'), 'admin');
    });

    it('does not call a role with only some admin areas an admin', () => {
        assert.equal(userRoleTier('Holiday Keeper', 'h'), 'team');
    });

    it('labels a Manager role, or someone with reports, as manager', () => {
        assert.equal(userRoleTier('Sales Manager', 'm'), 'manager');
        assert.equal(userRoleTier('Sales Executive', 'Anshul'), 'manager');
    });

    it('labels everyone else as team', () => {
        assert.equal(userRoleTier('Sales Executive', 'abinash'), 'team');
    });
});
