import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { FULL_PULSE, NO_PULSE } from '../roles/pulseRights.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { assertMayExport, assertSeesDayOf, assertSeesPeople, sees, sightOf } from './pulse.access.js';

const ROLES = [
    { name: 'Director', adminPanel: false, permissions: {}, pulse: FULL_PULSE },
    { name: 'Pulse Admin', adminPanel: true, adminAreas: ['pulse'], permissions: {}, pulse: NO_PULSE },
    { name: 'Sales', adminPanel: false, permissions: {} },
];
const user = (username: string, role = 'Sales') => ({ username, role });
const ACCESS = { ownDay: true };
const refused = { statusCode: 403 };

describe('who sees whose activity', () => {
    beforeEach(() => setSnapshotForTests(ROLES, [], [], [['meera', ['Asha', 'ravi']]]));
    afterEach(() => setSnapshotForTests(null));

    it('shows everyone to a role that sees everyone, admin or not', () => {
        assert.deepEqual(sightOf(user('root', 'Director')), { kind: 'everyone' });
        assert.deepEqual(sightOf(user('root', 'Super Admin')), { kind: 'everyone' });
    });

    it('shows nobody to an admin who only changes the settings, even their own people', () => {
        assert.deepEqual(sightOf(user('meera', 'Pulse Admin')), { kind: 'nobody' });
    });

    it('shows other roles the people who report to them', () => {
        const sight = sightOf(user('Meera'));
        assert.deepEqual(sight, { kind: 'people', usernames: ['Asha', 'ravi'] });
        assert.ok(sees(sight, 'asha') && sees(sight, 'Ravi') && !sees(sight, 'meera') && !sees(sight, 'karan'));
        assert.deepEqual(sightOf(user('karan')), { kind: 'nobody' });
    });

    it('shows nobody to a role that no longer exists', () => {
        assert.deepEqual(sightOf(user('meera', 'Gone')), { kind: 'nobody' });
    });

    it('refuses the screens about others to somebody who sees nobody', () => {
        assert.throws(() => assertSeesPeople(sightOf(user('asha'))), refused);
        assert.doesNotThrow(() => assertSeesPeople(sightOf(user('meera'))));
    });

    it('opens a day to its own person, their manager and who sees everyone only', () => {
        assert.doesNotThrow(() => assertSeesDayOf(user('asha'), 'Asha', ACCESS));
        assert.throws(() => assertSeesDayOf(user('asha'), 'asha', { ownDay: false }), refused);
        assert.throws(() => assertSeesDayOf(user('asha'), 'ravi', ACCESS), refused);
        assert.throws(() => assertSeesDayOf(user('asha'), 'meera', ACCESS), refused);
        assert.doesNotThrow(() => assertSeesDayOf(user('meera'), 'ravi', ACCESS));
        assert.doesNotThrow(() => assertSeesDayOf(user('root', 'Director'), 'ravi', ACCESS));
    });

    it('lets only a role with the right to export take it out as a file', () => {
        assert.throws(() => assertMayExport(user('meera')), refused);
        assert.doesNotThrow(() => assertMayExport(user('root', 'Director')));
    });
});
