import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { MERGE_ADAPTERS } from './adapters/index.js';
import type { MergeRow } from './adapters/types.js';
import {
    assertMergeable,
    assertMergeAccess,
    cachesFor,
    changedColumns,
    columnEqual,
    decodeValue,
    encodeValue,
    followUpAction,
    pairChange,
    parentCycleNode,
    recordMergeTick,
    sweepInTx,
} from './recordMerge.runner.js';
import { mergeStore, type RecordMergeRow } from './recordMerge.store.js';

/** DAT-02 PR 2: the merge runner's pure parts and checks (no live database in tests). */

const row = (over: Partial<MergeRow> = {}): MergeRow => ({
    id: 'A',
    isDeleted: false,
    mergedIntoId: null,
    assignedTo: 'palak',
    createdBy: 'palak',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    ...over,
});

describe('manifest values', () => {
    it('round-trips dates, nulls and scalars', () => {
        const at = new Date('2026-12-01T10:00:00.000Z');
        assert.deepEqual(decodeValue(encodeValue(at)), at);
        assert.equal(decodeValue(encodeValue(undefined)), null);
        assert.equal(decodeValue(encodeValue(true)), true);
        assert.equal(decodeValue(encodeValue('x')), 'x');
        assert.equal(decodeValue(null), null);
    });

    it('compares dates by instant and lists only changed columns', () => {
        assert.ok(columnEqual(new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00.000Z')));
        assert.ok(columnEqual(undefined, null));
        assert.deepEqual(changedColumns({ a: 1, b: 'x', c: new Date(0) }, { a: 1, b: 'y', c: new Date(0), d: null }), ['b']);
    });
});

describe('followUpAction (spec §4.6 step 5)', () => {
    const on = { switchOn: true, survivorOpen: false, loserOpen: true, survivorClosed: false };
    it('follows the table', () => {
        assert.equal(followUpAction({ ...on, loserOpen: false }), 'none');
        assert.equal(followUpAction({ ...on, survivorOpen: true }), 'cancel');
        assert.equal(followUpAction({ ...on, survivorClosed: true }), 'cancel');
        assert.equal(followUpAction(on), 'relink');
        assert.equal(followUpAction({ ...on, switchOn: false, survivorOpen: true }), 'keep');
        assert.equal(followUpAction({ ...on, switchOn: false }), 'copy');
    });
});

describe('cachesFor', () => {
    it('clears the module and every child module with moved rows', () => {
        assert.deepEqual(cachesFor('organizations', { 'Opportunity.organizationId': 3, 'Ticket.organizationId': 0, 'Activity.relatedId': 2 }).sort(), ['activities', 'opportunities', 'organizations']);
    });
});

describe('assertMergeable', () => {
    it('answers 404, 409 RECORD_MERGED and 409 MERGE_STALE', () => {
        assert.throws(() => assertMergeable(null, 'X'), (err: HttpError) => err.statusCode === 404);
        assert.throws(() => assertMergeable(row({ isDeleted: true }), 'X'), (err: HttpError) => err.statusCode === 404);
        assert.throws(() => assertMergeable(row({ isDeleted: true, mergedIntoId: 'B' }), 'X'), (err: HttpError) => err.statusCode === 409 && err.code === 'RECORD_MERGED');
        assert.throws(() => assertMergeable(row(), 'X', '2026-12-01T09:00:00.000Z'), (err: HttpError) => err.statusCode === 409 && err.code === 'MERGE_STALE');
        assert.doesNotThrow(() => assertMergeable(row(), 'X', '2026-12-01T10:00:00.000Z'));
    });
});

describe('assertMergeAccess (owner decision D4: module Edit + edit access to both, no admin bypass)', () => {
    afterEach(() => setSnapshotForTests(null));
    const user = (role: string) => ({ id: 1, username: 'palak', role });

    it('needs module Edit and edit access to both records', () => {
        setSnapshotForTests([
            { name: 'Own', adminPanel: false, adminAreas: ['data'], permissions: { leads: { view: 'all', create: 'all', edit: 'own', delete: 'none', import: 'none' } } },
            { name: 'ViewOnly', adminPanel: false, adminAreas: ['data'], permissions: { leads: { view: 'all', create: 'none', edit: 'none', delete: 'none', import: 'none' } } },
        ]);
        const adapter = MERGE_ADAPTERS.leads;
        assert.doesNotThrow(() => assertMergeAccess(user('Own'), adapter, row(), row({ id: 'B' })));
        assert.throws(() => assertMergeAccess(user('Own'), adapter, row(), row({ id: 'B', assignedTo: 'nupur', createdBy: 'nupur' })), (err: HttpError) => err.statusCode === 403);
        assert.throws(() => assertMergeAccess(user('ViewOnly'), adapter, row(), row({ id: 'B' })), (err: HttpError) => err.statusCode === 403);
    });

    it('applies the Inactive organization lock to both organizations', () => {
        setSnapshotForTests([{ name: 'Editor', adminPanel: false, adminAreas: [], permissions: { organizations: { view: 'all', create: 'all', edit: 'all', delete: 'none', import: 'none' } } }]);
        const adapter = MERGE_ADAPTERS.organizations;
        assert.throws(() => assertMergeAccess(user('Editor'), adapter, row({ accountStatus: 'Active' }), row({ id: 'B', accountStatus: 'Inactive' })), (err: HttpError) => err.statusCode === 403);
        assert.doesNotThrow(() => assertMergeAccess(user('Editor'), adapter, row({ accountStatus: 'Active' }), row({ id: 'B', accountStatus: 'Active' })));
    });
});

describe('parentCycleNode', () => {
    const db = (parents: Record<string, string | null>) =>
        ({
            organization: { findUnique: async ({ where }: { where: { id: string } }) => (where.id in parents ? { parentOrganizationId: parents[where.id] } : null) },
        }) as unknown as TransactionClient;

    it('finds the node under the loser: the survivor itself, or an organization in between', async () => {
        assert.equal(await parentCycleNode(db({ S: 'L', L: null }), 'S', 'L'), 'S');
        assert.equal(await parentCycleNode(db({ S: 'P', P: 'L', L: null }), 'S', 'L'), 'P');
        assert.equal(await parentCycleNode(db({ S: 'P', P: null }), 'S', 'L'), null);
        assert.equal(await parentCycleNode(db({ S: 'P', P: 'S' }), 'S', 'L'), null);
    });
});

describe('pairChange (a failed merge carries on only on the pair as it left it)', () => {
    it('needs the survivor live and unmerged and the loser still merged into it', () => {
        const live = { isDeleted: false, mergedIntoId: null };
        const merged = { isDeleted: true, mergedIntoId: 'S' };
        assert.equal(pairChange(live, merged, 'S'), null);
        assert.match(pairChange({ isDeleted: true, mergedIntoId: null }, merged, 'S') ?? '', /deleted or merged/);
        assert.match(pairChange({ isDeleted: true, mergedIntoId: 'T' }, merged, 'S') ?? '', /deleted or merged/);
        assert.match(pairChange(live, { isDeleted: false, mergedIntoId: null }, 'S') ?? '', /merged record changed/);
        assert.notEqual(pairChange(null, merged, 'S'), null);
    });
});

describe('sweepInTx (straggler sweep vs undo)', () => {
    const head = { id: 'M1', module: 'organizations', survivorId: 'S', loserId: 'L', status: 'done', picksJson: JSON.stringify({ survivorLabel: 'Acme', survivorCode: 'ACC-1', keepOpenFollowUp: false }) } as unknown as RecordMergeRow;

    function sweepTx(status: string, loser: { isDeleted: boolean; mergedIntoId: string | null }, moved = 0) {
        const calls: string[] = [];
        const tx = {
            $queryRaw: async () => {
                calls.push('lock');
                return [{ result: 0 }];
            },
            recordMerge: {
                findUnique: async () => {
                    calls.push('read');
                    return { ...head, status };
                },
                updateMany: async (args: { where: { status: string } }) => {
                    calls.push(`update:${args.where.status}`);
                    return { count: 1 };
                },
            },
            organization: { findUnique: async () => loser },
            $executeRawUnsafe: async () => {
                calls.push('move');
                return moved;
            },
            recordMergeMove: { groupBy: async () => [] },
        };
        return { tx: tx as unknown as TransactionClient, calls };
    }

    it('takes the record locks first, then moves nothing once an undo got there (status re-read under the locks)', async () => {
        for (const status of ['undoing', 'undone']) {
            const { tx, calls } = sweepTx(status, { isDeleted: false, mergedIntoId: null });
            assert.equal((await sweepInTx(tx, head)).n, 0);
            assert.deepEqual(calls, ['lock', 'read']);
        }
    });

    it('moves nothing when the loser is no longer merged into the survivor', async () => {
        const { tx, calls } = sweepTx('done', { isDeleted: false, mergedIntoId: null });
        assert.equal((await sweepInTx(tx, head)).n, 0);
        assert.ok(!calls.includes('move'));
    });

    it('sweeps a done merge and updates its counts only while it is still done', async () => {
        const { tx, calls } = sweepTx('done', { isDeleted: true, mergedIntoId: 'S' }, 1);
        assert.ok((await sweepInTx(tx, head)).n > 0);
        assert.equal(calls[0], 'lock');
        assert.ok(calls.includes('update:done'));
    });
});

describe('recordMergeTick (second sweeps)', () => {
    afterEach(() => mock.restoreAll());

    it('sweeps every due merge even when one sweep fails, and marks each one swept', async () => {
        mock.method(mergeStore, 'findStale', async () => []);
        mock.method(mergeStore, 'findUnswept', async () => [{ id: 'A' }, { id: 'B' }]);
        mock.method(mergeStore, 'get', async (id: string) => ({ id, originJson: null, requestId: `r-${id}` }));
        const marked: string[] = [];
        mock.method(mergeStore, 'markSwept', async (id: string) => {
            marked.push(id);
            return { count: 1 };
        });
        const swept: string[] = [];
        await recordMergeTick(new Date(), async (id) => {
            swept.push(id);
            if (id === 'A') throw new Error('UX_Activity_openFollowUp');
            return 0;
        });
        assert.deepEqual(swept, ['A', 'B']);
        assert.deepEqual(marked, ['A', 'B']);
    });

    it('still sweeps when resuming stale runs fails', async () => {
        mock.method(mergeStore, 'findStale', async () => {
            throw new Error('db down');
        });
        mock.method(mergeStore, 'findUnswept', async () => [{ id: 'A' }]);
        mock.method(mergeStore, 'get', async (id: string) => ({ id, originJson: null, requestId: 'r' }));
        mock.method(mergeStore, 'markSwept', async () => ({ count: 1 }));
        const swept: string[] = [];
        await recordMergeTick(new Date(), async (id) => {
            swept.push(id);
            return 0;
        });
        assert.deepEqual(swept, ['A']);
    });
});
