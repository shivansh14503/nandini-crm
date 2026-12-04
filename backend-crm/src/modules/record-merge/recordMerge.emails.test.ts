import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { planEmailMerge, type MergeEmailRow } from './recordMerge.emails.js';

/** DAT-02 PR 2: the email part of a record merge (pure). */

const row = (id: string, email: string, over: Partial<MergeEmailRow> = {}): MergeEmailRow => ({
    id,
    email,
    isPrimary: false,
    isOptedOut: false,
    isInvalidBounce: false,
    sortOrder: 0,
    ...over,
});

describe('planEmailMerge', () => {
    it('moves new addresses after the survivor’s, not primary, and deletes colliding ones with OR’d flags', () => {
        const survivor = [row('s1', 'a@x.com', { isPrimary: true }), row('s2', 'b@x.com', { sortOrder: 1 })];
        const loser = [row('l1', 'A@X.com', { isPrimary: true, isOptedOut: true }), row('l2', 'c@x.com', { sortOrder: 1 })];
        const plan = planEmailMerge(survivor, loser);
        assert.deepEqual(plan.move, ['l2']);
        assert.deepEqual(
            plan.remove.map((r) => [r.row.id, r.into]),
            [['l1', 's1']],
        );
        assert.deepEqual(
            plan.changes.sort((a, b) => `${a.id}${a.column}`.localeCompare(`${b.id}${b.column}`)),
            [
                { id: 'l2', column: 'sortOrder', oldValue: 1, newValue: 2 },
                { id: 's1', column: 'isOptedOut', oldValue: false, newValue: true },
            ],
        );
        assert.deepEqual(
            plan.final.map((r) => [r.id, r.isPrimary, r.isOptedOut]),
            [
                ['s1', true, true],
                ['s2', false, false],
                ['l2', false, false],
            ],
        );
    });

    it('leaves rows on the loser and honours primaryId', () => {
        const survivor = [row('s1', 'a@x.com', { isPrimary: true })];
        const loser = [row('l1', 'b@x.com', { isPrimary: true }), row('l2', 'c@x.com', { sortOrder: 1 })];
        const plan = planEmailMerge(survivor, loser, { leaveOnLoser: ['l2'], primaryId: 'l1' });
        assert.deepEqual(plan.move, ['l1']);
        assert.deepEqual(plan.leave, ['l2']);
        assert.deepEqual(
            plan.final.map((r) => [r.id, r.isPrimary]),
            [
                ['s1', false],
                ['l1', true],
            ],
        );
        assert.ok(plan.changes.some((c) => c.id === 's1' && c.column === 'isPrimary' && c.newValue === false));
    });

    it('makes the first moved row primary when the survivor has none', () => {
        const plan = planEmailMerge([], [row('l1', 'a@x.com'), row('l2', 'b@x.com', { sortOrder: 1 })]);
        assert.deepEqual(
            plan.final.map((r) => r.isPrimary),
            [true, false],
        );
    });

    it('refuses unknown ids and more than 20 emails', () => {
        assert.throws(() => planEmailMerge([], [row('l1', 'a@x.com')], { leaveOnLoser: ['zz'] }), (err: HttpError) => err.statusCode === 400);
        assert.throws(() => planEmailMerge([row('s1', 'a@x.com')], [row('l1', 'b@x.com')], { primaryId: 'zz' }), (err: HttpError) => err.statusCode === 400);
        const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => row(`${prefix}${i}`, `${prefix}${i}@x.com`, { sortOrder: i }));
        assert.throws(
            () => planEmailMerge(many('s', 15), many('l', 6)),
            (err: HttpError) => err.statusCode === 409 && err.code === 'TOO_MANY_EMAILS',
        );
        assert.doesNotThrow(() => planEmailMerge(many('s', 15), many('l', 6), { leaveOnLoser: ['l0'] }));
    });
});
