import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    ADMIN_AREA_KEYS,
    ADMIN_AREA_LABELS,
    adminAreaNotHeldMessage,
    adminAreasAuditValue,
    adminRosterIssue,
    areasNotHeld,
    FULL_ADMIN_AREAS,
    holdsAdminArea,
    losesAdminAreas,
    NO_ADMIN_AREAS,
    parseAdminAreas,
    storedAdminAreas,
    type AdminAreaGrant,
} from './adminAreas.js';

/** Admin areas per role (SEC-10): how a role stores them, and the rules that keep someone able to administer. */

const HR: AdminAreaGrant = { fullAdmin: false, areas: ['users'] };
const HR_DATA: AdminAreaGrant = { fullAdmin: false, areas: ['users', 'data'] };

describe('parseAdminAreas', () => {
    it('reads no areas while the admin panel is off, whatever the list says', () => {
        assert.deepEqual(parseAdminAreas(false, null), NO_ADMIN_AREAS);
        assert.deepEqual(parseAdminAreas(false, '["users"]'), NO_ADMIN_AREAS);
    });

    it('reads a role with the admin panel and no list as a full admin (every role before SEC-10)', () => {
        assert.deepEqual(parseAdminAreas(true, null), { fullAdmin: true, areas: ADMIN_AREA_KEYS });
        assert.deepEqual(parseAdminAreas(true, undefined), FULL_ADMIN_AREAS);
        assert.deepEqual(parseAdminAreas(true, 'null'), FULL_ADMIN_AREAS);
    });

    it('reads a list as only those areas: unknown keys dropped, each once, in the admin home order', () => {
        assert.deepEqual(parseAdminAreas(true, '["monitoring","users","nowhere","users"]'), { fullAdmin: false, areas: ['users', 'monitoring'] });
    });

    it('keeps a list that names every area a list (areas added later are not included)', () => {
        const grant = parseAdminAreas(true, JSON.stringify(ADMIN_AREA_KEYS));
        assert.equal(grant.fullAdmin, false);
        assert.deepEqual(grant.areas, [...ADMIN_AREA_KEYS]);
    });

    it('reads an empty list, a list of unknown keys or broken JSON as no areas', () => {
        assert.deepEqual(parseAdminAreas(true, '[]'), NO_ADMIN_AREAS);
        assert.deepEqual(parseAdminAreas(true, '["nowhere"]'), NO_ADMIN_AREAS);
        assert.deepEqual(parseAdminAreas(true, '{not json'), NO_ADMIN_AREAS);
        assert.deepEqual(parseAdminAreas(true, '{"users":true}'), NO_ADMIN_AREAS);
    });
});

describe('storedAdminAreas', () => {
    it('stores full admin as the admin panel with no list', () => {
        assert.deepEqual(storedAdminAreas(null), { adminPanel: true, adminAreasJson: null });
    });

    it('stores every area ticked as full admin, and no area as no admin access', () => {
        assert.deepEqual(storedAdminAreas([...ADMIN_AREA_KEYS].reverse()), { adminPanel: true, adminAreasJson: null });
        assert.deepEqual(storedAdminAreas([]), { adminPanel: false, adminAreasJson: null });
    });

    it('stores some areas as a tidy list that reads back the same', () => {
        const stored = storedAdminAreas(['data', 'users', 'data']);
        assert.deepEqual(stored, { adminPanel: true, adminAreasJson: '["users","data"]' });
        assert.deepEqual(parseAdminAreas(stored.adminPanel, stored.adminAreasJson), HR_DATA);
    });
});

describe('holding areas', () => {
    it('a full admin holds every area; a list only its own', () => {
        assert.ok(ADMIN_AREA_KEYS.every((area) => holdsAdminArea(FULL_ADMIN_AREAS, area)));
        assert.equal(holdsAdminArea(HR, 'users'), true);
        assert.equal(holdsAdminArea(HR, 'data'), false);
        assert.equal(holdsAdminArea(NO_ADMIN_AREAS, 'users'), false);
    });

    it('areasNotHeld: what the wanted access has that the actor lacks', () => {
        assert.deepEqual(areasNotHeld(FULL_ADMIN_AREAS, FULL_ADMIN_AREAS), []);
        assert.deepEqual(areasNotHeld(HR_DATA, HR), []);
        assert.deepEqual(areasNotHeld(HR, HR_DATA), ['data']);
        assert.deepEqual(areasNotHeld(HR, NO_ADMIN_AREAS), []);
        // A partial admin never holds full admin, even one whose list names every area.
        assert.equal(areasNotHeld({ fullAdmin: false, areas: ADMIN_AREA_KEYS }, FULL_ADMIN_AREAS), 'full');
    });

    it('treats seeing everyone in Pulse like an area: given and managed only by who holds it, or by a full admin', () => {
        const watching: AdminAreaGrant = { ...NO_ADMIN_AREAS, seesEveryone: true };
        assert.deepEqual(areasNotHeld(HR, watching), ['seesEveryone']);
        assert.deepEqual(areasNotHeld({ ...HR, seesEveryone: true }, watching), []);
        assert.deepEqual(areasNotHeld(FULL_ADMIN_AREAS, watching), []);
        assert.match(adminAreaNotHeldMessage(['data', 'seesEveryone']), /Data, Everyone’s activity in Pulse\.$/);
        // Giving it up takes no admin access from anybody.
        assert.equal(losesAdminAreas({ ...HR, seesEveryone: true }, HR), false);
    });

    it('losesAdminAreas: any area (or full admin) taken away', () => {
        assert.equal(losesAdminAreas(HR_DATA, HR), true);
        assert.equal(losesAdminAreas(HR, HR_DATA), false);
        assert.equal(losesAdminAreas(FULL_ADMIN_AREAS, { fullAdmin: false, areas: ADMIN_AREA_KEYS }), true);
        assert.equal(losesAdminAreas(NO_ADMIN_AREAS, NO_ADMIN_AREAS), false);
    });

    it('describes missing areas and full admin for the 403 and the audit log', () => {
        assert.match(adminAreaNotHeldMessage(['data', 'monitoring']), /Data, Monitoring\.$/);
        assert.match(adminAreaNotHeldMessage('full'), /full admin/);
        assert.equal(adminAreasAuditValue(FULL_ADMIN_AREAS), 'all');
        assert.deepEqual(adminAreasAuditValue(HR), ['users']);
        assert.ok(ADMIN_AREA_KEYS.every((key) => ADMIN_AREA_LABELS[key].length > 0));
    });
});

describe('adminRosterIssue (last full admin, self-lockout)', () => {
    const actorId = 1;

    it('allows a change that leaves another active full admin and keeps the actor’s areas', () => {
        assert.equal(
            adminRosterIssue(actorId, [
                { id: 1, before: FULL_ADMIN_AREAS, after: FULL_ADMIN_AREAS },
                { id: 2, before: FULL_ADMIN_AREAS, after: HR },
            ]),
            null,
        );
    });

    it('refuses taking any area from the actor', () => {
        assert.equal(adminRosterIssue(actorId, [{ id: 1, before: HR_DATA, after: HR }]), 'SELF_LOCKOUT');
        assert.equal(adminRosterIssue(actorId, [{ id: 1, before: FULL_ADMIN_AREAS, after: HR_DATA }, { id: 2, before: FULL_ADMIN_AREAS, after: FULL_ADMIN_AREAS }]), 'SELF_LOCKOUT');
        assert.equal(adminRosterIssue(actorId, [{ id: 1, before: HR, after: null }]), 'SELF_LOCKOUT');
    });

    it('refuses leaving no active full admin, even when partial admins remain', () => {
        assert.equal(
            adminRosterIssue(actorId, [
                { id: 1, before: HR, after: HR },
                { id: 2, before: FULL_ADMIN_AREAS, after: HR_DATA },
                { id: 3, before: HR_DATA, after: HR_DATA },
            ]),
            'LAST_ADMIN',
        );
        assert.equal(adminRosterIssue(actorId, [{ id: 1, before: HR, after: HR }, { id: 2, before: FULL_ADMIN_AREAS, after: null }]), 'LAST_ADMIN');
    });

    it('a change that doesn’t remove the last full admin is fine', () => {
        assert.equal(adminRosterIssue(actorId, [{ id: 1, before: HR, after: HR }, { id: 2, before: HR_DATA, after: NO_ADMIN_AREAS }]), null);
        assert.equal(adminRosterIssue(actorId, [{ id: 2, before: FULL_ADMIN_AREAS, after: FULL_ADMIN_AREAS }]), null);
    });
});
