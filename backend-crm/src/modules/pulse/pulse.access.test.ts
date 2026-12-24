import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { assertSeesDayOf, assertSeesPeople, sees, sightOf } from './pulse.access.js';

const ROLES = [
    { name: 'Watcher', adminPanel: true, adminAreas: ['monitoring'], permissions: {} },
    { name: 'User Admin', adminPanel: true, adminAreas: ['users'], permissions: {} },
    { name: 'Sales', adminPanel: false, permissions: {} },
];
const user = (username: string, role = 'Sales') => ({ username, role });
const ACCESS = { managers: true, ownDay: true };
const refused = { statusCode: 403 };

describe('who sees whose activity', () => {
    beforeEach(() => setSnapshotForTests(ROLES, [], [], [['meera', ['Asha', 'ravi']]]));
    afterEach(() => setSnapshotForTests(null));

    it('shows everyone to an admin with the Monitoring area, and not to other admins', () => {
        assert.deepEqual(sightOf(user('root', 'Watcher'), ACCESS), { kind: 'everyone' });
        assert.deepEqual(sightOf(user('root', 'User Admin'), ACCESS), { kind: 'nobody' });
    });

    it('shows a manager the people who report to them, while the setting says so', () => {
        const sight = sightOf(user('Meera'), ACCESS);
        assert.deepEqual(sight, { kind: 'people', usernames: ['Asha', 'ravi'] });
        assert.ok(sees(sight, 'asha') && sees(sight, 'Ravi') && !sees(sight, 'meera') && !sees(sight, 'karan'));
        assert.deepEqual(sightOf(user('meera'), { ...ACCESS, managers: false }), { kind: 'nobody' });
    });

    it('refuses the screens about others to somebody who sees nobody', () => {
        assert.throws(() => assertSeesPeople(sightOf(user('asha'), ACCESS)), refused);
        assert.doesNotThrow(() => assertSeesPeople(sightOf(user('meera'), ACCESS)));
    });

    it('opens a day to its own person, their manager and the Monitoring admins only', () => {
        assert.doesNotThrow(() => assertSeesDayOf(user('asha'), 'Asha', ACCESS));
        assert.throws(() => assertSeesDayOf(user('asha'), 'asha', { ...ACCESS, ownDay: false }), refused);
        assert.throws(() => assertSeesDayOf(user('asha'), 'ravi', ACCESS), refused);
        assert.throws(() => assertSeesDayOf(user('asha'), 'meera', ACCESS), refused);
        assert.doesNotThrow(() => assertSeesDayOf(user('meera'), 'ravi', ACCESS));
        assert.doesNotThrow(() => assertSeesDayOf(user('root', 'Watcher'), 'ravi', ACCESS));
    });
});
