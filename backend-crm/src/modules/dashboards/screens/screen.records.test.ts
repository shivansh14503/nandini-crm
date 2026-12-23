import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../../types/user.types.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { loadRecords } from './screen.records.js';

/** The records behind a number: what is refused before anything is read. */

const user: AuthUser = { id: 1, username: 'asha', role: 'Support' };

describe('the records behind a number', () => {
    afterEach(() => setSnapshotForTests(null));

    const rejects = (body: unknown, error: object) => {
        setSnapshotForTests([{ name: 'Support', adminPanel: false, permissions: { tickets: { view: 'group' }, activities: { view: 'own' } } }]);
        return assert.rejects(loadRecords(body, user), error);
    };

    it('are closed to a role that lists none of their modules', () => rejects({ set: 'won' }, { statusCode: 403 }));

    it('can only be narrowed by what they have', async () => {
        await rejects({ set: 'open-tickets', where: [{ field: 'nature', value: 'Installation' }, { field: 'stage', value: 'PO' }] }, { statusCode: 400, message: 'These records can’t be narrowed by stage.' });
        await rejects({ set: 'activities-done', where: [{ field: 'nature', value: '' }] }, { statusCode: 400 });
    });
});
