import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../../types/user.types.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { seesWorkOf } from './screen.context.js';

/** Whose figures a viewer is shown: only the people whose work they see in full. */

const user: AuthUser = { id: 1, username: 'neha', role: 'Support' };
/** Neha leads a helpdesk team Imran is in; Lata leads another. */
const teams: Parameters<typeof setSnapshotForTests>[4] = [
    ['neha', { member: [], lead: [1] }],
    ['imran', { member: [1], lead: [] }],
    ['lata', { member: [2], lead: [2] }],
];
const seenBy = (view: string) => {
    setSnapshotForTests([{ name: 'Support', adminPanel: false, permissions: { tickets: { view }, leads: { view } } }], [[1, 'Support']], [['neha', ['neha', 'asha']]], [], teams);
    return (module: 'tickets' | 'leads') => ['neha', 'asha', ' Imran ', 'lata'].filter(seesWorkOf(user, module));
};

describe('whose work a viewer sees in full', () => {
    afterEach(() => setSnapshotForTests(null));

    it('is everyone’s with View All, and their group’s with View Group', () => {
        assert.deepEqual(seenBy('all')('leads'), ['neha', 'asha', ' Imran ', 'lata']);
        assert.deepEqual(seenBy('group')('leads'), ['neha', 'asha']);
    });

    it('takes in the members of a helpdesk team they lead, for tickets only', () => {
        const seen = seenBy('own');
        assert.deepEqual(seen('tickets'), ['neha', ' Imran ']);
        assert.deepEqual(seen('leads'), ['neha']);
    });
});
