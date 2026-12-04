import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { MAX_MERGE_HOPS, mergedOrNotFound, recordMergedError, resolveMergedTarget, type MergedRow, type MergedRowReader } from './mergedRedirect.js';

/** DAT-02 PR 2: the merged-record redirect of `getById` (404 RECORD_MERGED). */

const row = (id: string, over: Partial<MergedRow> = {}): MergedRow => ({ id, code: `LD-${id}`, isDeleted: false, mergedIntoId: null, assignedTo: 'meena', createdBy: 'meena', ...over });
const reader = (rows: MergedRow[]): MergedRowReader => async (id) => rows.find((r) => r.id === id) ?? null;
const merged = (id: string, into: string) => row(id, { isDeleted: true, mergedIntoId: into });

describe('resolveMergedTarget', () => {
    it('follows a merge chain to the live record', async () => {
        const found = await resolveMergedTarget(reader([merged('1', '2'), merged('2', '3'), row('3')]), '1');
        assert.equal(found?.from.id, '1');
        assert.equal(found?.target.id, '3');
    });

    it('is null for a live, plainly deleted or missing record, a loop, a deleted end and a chain too long', async () => {
        assert.equal(await resolveMergedTarget(reader([row('1')]), '1'), null);
        assert.equal(await resolveMergedTarget(reader([row('1', { isDeleted: true })]), '1'), null);
        assert.equal(await resolveMergedTarget(reader([]), '1'), null);
        assert.equal(await resolveMergedTarget(reader([merged('1', '2'), merged('2', '1')]), '1'), null);
        assert.equal(await resolveMergedTarget(reader([merged('1', '2'), row('2', { isDeleted: true })]), '1'), null);
        const chain = Array.from({ length: MAX_MERGE_HOPS + 1 }, (_, i) => merged(String(i), String(i + 1)));
        assert.equal(await resolveMergedTarget(reader([...chain, row(String(MAX_MERGE_HOPS + 1))]), '0'), null);
    });
});

describe('mergedOrNotFound', () => {
    afterEach(() => setSnapshotForTests(null));
    const notFound = HttpError.notFound('Lead not found');
    const user = { id: 1, username: 'meena', role: 'Own' };

    it('points at the survivor when the user may view it, else the plain 404', async () => {
        setSnapshotForTests([{ name: 'Own', adminPanel: false, permissions: { leads: { view: 'own', create: 'all', edit: 'own', delete: 'none', import: 'none' } } }]);
        const visible = await mergedOrNotFound(reader([merged('1', '2'), row('2')]), 'lead', '1', user, notFound);
        assert.equal(visible.statusCode, 404);
        assert.equal(visible.code, 'RECORD_MERGED');
        assert.deepEqual(visible.merged, { module: 'leads', id: '2', code: 'LD-2', fromCode: 'LD-1' });
        const hidden = await mergedOrNotFound(reader([merged('1', '2'), row('2', { assignedTo: 'nupur', createdBy: 'nupur' })]), 'lead', '1', user, notFound);
        assert.equal(hidden, notFound);
    });

    it('builds the error for each module', () => {
        assert.equal(recordMergedError('organization', { code: 'ACC-2' }, { id: 'o1', code: 'ACC-1' }).merged?.module, 'organizations');
        assert.equal(recordMergedError('contact', { code: 'CON-2' }, { id: 'c1', code: 'CON-1' }).message, 'CON-2 was merged into CON-1.');
    });
});
