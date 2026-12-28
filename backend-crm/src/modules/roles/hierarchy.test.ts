import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { isAbove, usernamesAbove } from './hierarchy.js';
import { setSnapshotForTests } from './roleRegistry.js';

const person = (username: string, role = 'Sales') => ({ username, role });
const [root, second, office, boss, meera, asha, karan] = [person('root', 'Super Admin'), person('second', 'Super Admin'), person('office', 'Admin'), person('boss'), person('meera'), person('Asha'), person('karan', 'HR')];

describe('who is above whom', () => {
    before(() =>
        setSnapshotForTests(
            [
                { name: 'Super Admin', adminPanel: true, permissions: {} },
                { name: 'Admin', adminPanel: true, permissions: {} },
                { name: 'HR', adminPanel: true, adminAreas: ['company'], permissions: {} },
                { name: 'Sales', adminPanel: false, permissions: {} },
            ],
            [],
            [],
            [
                ['boss', ['office', 'meera', 'asha', 'second']],
                ['meera', ['asha']],
            ],
            [],
            [root, second, office, boss, meera, asha, karan],
        ),
    );
    after(() => setSnapshotForTests(null));

    it('is a Super Admin before anybody else, also before their own manager', () => {
        for (const other of [office, boss, meera, karan]) assert.deepEqual([isAbove(second, other), isAbove(other, second)], [true, false]);
        assert.deepEqual([isAbove(root, second), isAbove(second, root)], [false, false]);
        assert.deepEqual(usernamesAbove(root), []);
    });

    it('is a manager at any depth, whatever the roles say', () => {
        assert.deepEqual([isAbove(boss, asha), isAbove(asha, boss)], [true, false]);
        assert.deepEqual([isAbove(boss, office), isAbove(office, boss)], [true, false]);
    });

    it('is a full admin for people of other teams, but not who holds some admin areas', () => {
        assert.deepEqual([isAbove(office, meera), isAbove(meera, office)], [true, false]);
        assert.deepEqual([isAbove(karan, meera), isAbove(meera, karan)], [false, false]);
    });

    it('is nobody for themselves', () => {
        assert.equal(isAbove(person('ASHA'), asha), false);
        assert.deepEqual(usernamesAbove(asha), ['root', 'second', 'office', 'boss', 'meera']);
    });
});
