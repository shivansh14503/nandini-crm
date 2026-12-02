import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FULL_ADMIN_AREAS, NO_ADMIN_AREAS, type AdminAreaGrant } from '../roles/adminAreas.js';
import { adminAreasNotHeldIssue, adminGuardIssue, fullNameLengthIssue, losesAdminAccess, managerIssue, MAX_MANAGER_DEPTH, superAdminOnly } from './userAdmin.rules.js';

describe('managerIssue (reports-to cycles)', () => {
    // 2 → 1, 3 → 2, 4 → 3 ; 5 reports to nobody.
    const chain = new Map<number, number | null>([
        [1, null],
        [2, 1],
        [3, 2],
        [4, 3],
        [5, null],
    ]);
    it('refuses the user themselves', () => assert.equal(managerIssue(3, 3, chain), 'self'));
    it('refuses someone below the user (directly or not)', () => {
        assert.equal(managerIssue(2, 3, chain), 'cycle');
        assert.equal(managerIssue(1, 4, chain), 'cycle');
    });
    it('allows someone above or beside', () => {
        assert.equal(managerIssue(4, 1, chain), null);
        assert.equal(managerIssue(5, 4, chain), null);
        assert.equal(managerIssue(1, 5, chain), null);
    });
    it('a new user (null) can report to anyone', () => assert.equal(managerIssue(null, 4, chain), null));
    it('stops on an existing loop and on chains deeper than the limit', () => {
        const looped = new Map<number, number | null>([
            [1, 2],
            [2, 1],
        ]);
        assert.equal(managerIssue(9, 1, looped), 'cycle');
        const deep = new Map<number, number | null>(Array.from({ length: MAX_MANAGER_DEPTH + 5 }, (_, i) => [i + 1, i + 2] as [number, number]));
        assert.equal(managerIssue(1000, 1, deep), 'cycle');
        const shallow = new Map<number, number | null>(Array.from({ length: MAX_MANAGER_DEPTH - 1 }, (_, i) => [i + 1, i + 2 < MAX_MANAGER_DEPTH ? i + 2 : null] as [number, number | null]));
        assert.equal(managerIssue(1000, 1, shallow), null);
    });
});

describe('adminGuardIssue (SEC-10: full admins and admin areas)', () => {
    const FULL = FULL_ADMIN_AREAS;
    const HR: AdminAreaGrant = { fullAdmin: false, areas: ['users'] };
    const HR_DATA: AdminAreaGrant = { fullAdmin: false, areas: ['users', 'data'] };
    const admin = { id: 2, grant: FULL, isActive: true };
    it('lets admins change anyone while another full admin remains', () => {
        assert.equal(adminGuardIssue({ actorId: 1, target: admin, next: { grant: NO_ADMIN_AREAS, isActive: true }, activeFullAdminCount: 2 }), null);
        assert.equal(adminGuardIssue({ actorId: 1, target: admin, next: { grant: FULL, isActive: false }, activeFullAdminCount: 2 }), null);
    });
    it('refuses taking away any admin area you hold yourself', () => {
        assert.equal(adminGuardIssue({ actorId: 2, target: admin, next: { grant: NO_ADMIN_AREAS, isActive: true }, activeFullAdminCount: 5 }), 'SELF_LOCKOUT');
        assert.equal(adminGuardIssue({ actorId: 2, target: admin, next: { grant: FULL, isActive: false }, activeFullAdminCount: 5 }), 'SELF_LOCKOUT');
        assert.equal(adminGuardIssue({ actorId: 2, target: admin, next: { grant: HR_DATA, isActive: true }, activeFullAdminCount: 5 }), 'SELF_LOCKOUT');
        const hr = { id: 7, grant: HR_DATA, isActive: true };
        assert.equal(adminGuardIssue({ actorId: 7, target: hr, next: { grant: HR, isActive: true }, activeFullAdminCount: 5 }), 'SELF_LOCKOUT');
        assert.equal(adminGuardIssue({ actorId: 7, target: hr, next: { grant: FULL, isActive: true }, activeFullAdminCount: 5 }), null);
    });
    it('refuses taking full admin from the last active full admin', () => {
        assert.equal(adminGuardIssue({ actorId: 1, target: admin, next: { grant: NO_ADMIN_AREAS, isActive: true }, activeFullAdminCount: 1 }), 'LAST_ADMIN');
        assert.equal(adminGuardIssue({ actorId: 1, target: admin, next: { grant: HR_DATA, isActive: true }, activeFullAdminCount: 1 }), 'LAST_ADMIN');
        assert.equal(adminGuardIssue({ actorId: 1, target: admin, next: { grant: FULL, isActive: false }, activeFullAdminCount: 1 }), 'LAST_ADMIN');
    });
    it('a partial admin never counts as the last admin', () => {
        const hr = { id: 3, grant: HR_DATA, isActive: true };
        assert.equal(adminGuardIssue({ actorId: 1, target: hr, next: { grant: NO_ADMIN_AREAS, isActive: true }, activeFullAdminCount: 1 }), null);
    });
    it('ignores changes that keep the areas or never had any', () => {
        assert.equal(adminGuardIssue({ actorId: 2, target: admin, next: { grant: FULL, isActive: true }, activeFullAdminCount: 1 }), null);
        const rep = { id: 3, grant: NO_ADMIN_AREAS, isActive: true };
        assert.equal(adminGuardIssue({ actorId: 1, target: rep, next: { grant: NO_ADMIN_AREAS, isActive: false }, activeFullAdminCount: 1 }), null);
        assert.equal(losesAdminAccess({ grant: FULL, isActive: false }, { grant: NO_ADMIN_AREAS, isActive: false }), false);
        assert.equal(losesAdminAccess({ grant: HR, isActive: true }, { grant: HR_DATA, isActive: true }), false);
    });
});

describe('adminAreasNotHeldIssue (ADMIN_AREA_NOT_HELD)', () => {
    const HR: AdminAreaGrant = { fullAdmin: false, areas: ['users'] };
    const HR_DATA: AdminAreaGrant = { fullAdmin: false, areas: ['users', 'data'] };
    const DATA_MON: AdminAreaGrant = { fullAdmin: false, areas: ['data', 'monitoring'] };
    it('never limits a full admin', () => {
        assert.equal(adminAreasNotHeldIssue(FULL_ADMIN_AREAS, FULL_ADMIN_AREAS, DATA_MON), null);
    });
    it('lets an admin manage users whose roles hold only areas they hold', () => {
        assert.equal(adminAreasNotHeldIssue(HR, null, NO_ADMIN_AREAS), null);
        assert.equal(adminAreasNotHeldIssue(HR, HR, null), null);
        assert.equal(adminAreasNotHeldIssue(HR_DATA, HR, HR_DATA), null);
    });
    it('names the areas they lack, before or after the change', () => {
        assert.deepEqual(adminAreasNotHeldIssue(HR, null, HR_DATA), ['data']);
        assert.deepEqual(adminAreasNotHeldIssue(HR, DATA_MON, NO_ADMIN_AREAS), ['data', 'monitoring']);
        assert.deepEqual(adminAreasNotHeldIssue(HR, { fullAdmin: false, areas: ['monitoring'] }, HR_DATA), ['data', 'monitoring']);
    });
    it('treats full admin as something a partial admin never holds', () => {
        assert.equal(adminAreasNotHeldIssue(HR, FULL_ADMIN_AREAS, null), 'full');
        assert.equal(adminAreasNotHeldIssue(HR_DATA, null, FULL_ADMIN_AREAS), 'full');
    });
});

describe('fullNameLengthIssue', () => {
    it('matches My Profile', () => {
        assert.equal(fullNameLengthIssue('a'.repeat(100)), null);
        assert.equal(fullNameLengthIssue('a'.repeat(101)), 'First and last name together cannot exceed 99 characters.');
    });
});

describe('superAdminOnly', () => {
    it('lets a Super Admin manage anyone, including Super Admins', () => {
        assert.equal(superAdminOnly('Super Admin', 'Super Admin', null), false);
        assert.equal(superAdminOnly('super admin', null, 'Super Admin'), false);
        assert.equal(superAdminOnly('Super Admin', 'Sales Executive', 'Admin'), false);
    });
    it('stops other admins from creating, promoting to, demoting or editing a Super Admin', () => {
        assert.equal(superAdminOnly('Admin', null, 'Super Admin'), true);
        assert.equal(superAdminOnly('Admin', 'Sales Executive', 'super  admin'), true);
        assert.equal(superAdminOnly('Administrator', 'Super Admin', 'Admin'), true);
        assert.equal(superAdminOnly('Admin', 'Super Admin', null), true);
    });
    it('leaves every other change to any admin', () => {
        assert.equal(superAdminOnly('Admin', 'Sales Executive', 'Sales Manager'), false);
        assert.equal(superAdminOnly('Administrator', null, 'Admin'), false);
    });
});
