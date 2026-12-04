import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import type { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { MERGE_ADAPTERS } from './adapters/index.js';
import { MOVE_CHUNK } from './recordMerge.relations.js';
import { encodeValue } from './recordMerge.runner.js';
import type { RecordMergeMoveRow, RecordMergeRow } from './recordMerge.store.js';
import { assertNameFree, columnsToRevert, companionSource, fieldsBack, planUndoFields, undoMovesInChunks, undoRefusal, undoStart, type UndoContext } from './recordMerge.undo.js';

/** DAT-02 PR 2: merge undo planning (pure), and the undo's checks and job chunks against fake transactions. */

const move = (columnName: string, before: unknown, after: unknown) => ({ columnName, oldValue: encodeValue(before), newValue: encodeValue(after) });

describe('planUndoFields', () => {
    it('marks each survivor field ready, conflict, already or blocked', () => {
        const plan = planUndoFields(
            [move('designation', 'CTO', 'CEO'), move('department', 'Ops', 'Sales'), move('website', '', 'x.com'), move('gone', 'a', 'b')],
            { designation: 'CEO', department: 'Finance', website: '' },
            { designation: 'Designation' },
        );
        assert.deepEqual(
            plan.map((f) => [f.key, f.status]),
            [
                ['designation', 'ready'],
                ['department', 'conflict'],
                ['website', 'already'],
                ['gone', 'blocked'],
            ],
        );
        assert.equal(plan[0].label, 'Designation');
    });

    it('puts companion columns back with their source and shows custom fields as one row', () => {
        const plan = planUndoFields(
            [move('organizationName', 'Acme', 'Acme Ltd'), move('nameKey', 'acme', 'acmeltd'), move('billingCity', 'Pune', 'Delhi'), move('billingCityId', 'c1', 'c2'), move('customDataJson', '{"a":1}', '{"a":2}')],
            { organizationName: 'Acme Ltd', nameKey: 'acmeltd', billingCity: 'Delhi', billingCityId: 'c2', customDataJson: '{"a":2}' },
            {},
        );
        assert.deepEqual(
            plan.map((f) => [f.key, f.columns]),
            [
                ['organizationName', ['organizationName', 'nameKey']],
                ['billingCity', ['billingCity', 'billingCityId']],
                ['customFields', ['customDataJson']],
            ],
        );
        assert.deepEqual(plan[2].after, { a: 2 });
        assert.equal(companionSource('shippingStreet'), 'shippingAddress');
    });

    it('reverts ticked ready fields, and ticked conflicts only when accepted', () => {
        const plan = planUndoFields([move('a', 1, 2), move('b', 1, 2)], { a: 2, b: 3 }, {});
        assert.deepEqual(columnsToRevert(plan, ['a', 'b'], false), ['a']);
        assert.deepEqual(columnsToRevert(plan, ['a', 'b'], true), ['a', 'b']);
        assert.deepEqual(columnsToRevert(plan, [], true), []);
    });
});

describe('undoRefusal', () => {
    const ok = {
        status: 'done',
        reversed: false,
        survivorId: 'S',
        survivor: { isDeleted: false, mergedIntoId: null as string | null },
        loser: { isDeleted: true, mergedIntoId: 'S' as string | null },
        survivorCode: 'LD-1',
        manifestRows: 10,
        movedRows: 10,
    };
    const code = (over: Partial<typeof ok> & { laterCode?: string }) => undoRefusal({ ...ok, ...over })?.code ?? null;

    it('allows a done or failed merge with an intact manifest', () => {
        assert.equal(code({}), null);
        assert.equal(code({ status: 'failed', manifestRows: 4 }), null);
    });

    it('refuses with the documented codes', () => {
        assert.equal(code({ status: 'undone' }), 'ALREADY_REVERSED');
        assert.equal(code({ reversed: true }), 'ALREADY_REVERSED');
        assert.equal(code({ status: 'running' }), 'MERGE_UNDO_STATUS');
        assert.equal(code({ survivor: { isDeleted: true, mergedIntoId: 'X' }, laterCode: 'LD-9' }), 'MERGE_UNDO_ORDER');
        assert.equal(code({ survivor: { isDeleted: true, mergedIntoId: null } }), 'MERGE_UNDO_SURVIVOR_DELETED');
        assert.equal(code({ loser: { isDeleted: false, mergedIntoId: null } }), 'MERGE_UNDO_LOSER_CHANGED');
        assert.equal(code({ loser: { isDeleted: true, mergedIntoId: 'OTHER' } }), 'MERGE_UNDO_LOSER_CHANGED');
        assert.equal(code({ manifestRows: 9 }), 'MERGE_UNDO_INCOMPLETE');
    });
});

// ── Undo against a fake transaction (no live database in tests) ─────────────

const PLAN = { survivorLabel: 'Asha', survivorCode: 'LD-1', loserLabel: 'Asha K', loserCode: 'LD-2', labels: {}, followUp: { action: 'none', activityId: null } };

const mergeRun = (over: Partial<RecordMergeRow> = {}): RecordMergeRow =>
    ({
        id: 'M1',
        module: 'leads',
        survivorId: 'S',
        loserId: 'L',
        status: 'done',
        phase: null,
        movedRows: 0,
        mergeAuditId: null,
        loserAuditId: null,
        claimToken: null,
        picksJson: JSON.stringify(PLAN),
        survivorBeforeJson: '{}',
        loserSnapshotJson: '{}',
        countsJson: '{}',
        requestedBy: 'palak',
        ...over,
    }) as unknown as RecordMergeRow;

const leadRow = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    name: id === 'S' ? 'Asha' : 'Asha K',
    leadCode: id === 'S' ? 'LD-1' : 'LD-2',
    status: 'New',
    isDeleted: id === 'L',
    mergedIntoId: id === 'L' ? 'S' : null,
    assignedTo: 'palak',
    createdBy: 'palak',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    emailAddress: [],
    ...over,
});

/** A transaction holding one merge run and two leads; `other` is what the running-merge lookup finds. */
function undoTx(opts: { other?: { id: string; status: string } | null; loser?: Record<string, unknown> } = {}) {
    const calls: { op: string; args?: unknown }[] = [];
    const tx = {
        $queryRaw: async () => {
            calls.push({ op: 'lock' });
            return [{ result: 0 }];
        },
        recordMerge: {
            findUnique: async () => mergeRun(),
            findFirst: async (args: unknown) => {
                calls.push({ op: 'activeFor', args });
                return opts.other ?? null;
            },
        },
        lead: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === 'L' ? leadRow('L', opts.loser) : leadRow('S')) },
        recordMergeMove: { count: async () => 0, findMany: async () => [] },
        auditLog: { findFirst: async () => null },
    };
    return { tx: tx as unknown as TransactionClient, calls };
}

describe('undoStart checks', () => {
    afterEach(() => setSnapshotForTests(null));
    const user = { id: 1, username: 'palak', role: 'Own' };

    it('refuses with 409 RECORD_MERGE_RUNNING while another merge on the same records runs (spec §4.7)', async () => {
        const { tx, calls } = undoTx({ other: { id: 'M2', status: 'running' } });
        await assert.rejects(undoStart(tx, 'M1', { fields: [] }, user, 'inline', undefined), (err: HttpError) => err.statusCode === 409 && err.code === 'RECORD_MERGE_RUNNING');
        // Checked under the record locks, leaving out the merge being undone.
        assert.equal(calls[0].op, 'lock');
        assert.deepEqual((calls.find((c) => c.op === 'activeFor')?.args as { where: { NOT: unknown } }).where.NOT, { id: 'M1' });
    });

    it('refuses with 409 RECORD_MERGE_UNFINISHED while another merge on them is left failed', async () => {
        const { tx } = undoTx({ other: { id: 'M2', status: 'failed' } });
        await assert.rejects(undoStart(tx, 'M1', { fields: [] }, user, 'inline', undefined), (err: HttpError) => err.code === 'RECORD_MERGE_UNFINISHED');
    });

    it('needs edit access to the merged-away record too (owner decision D4)', async () => {
        setSnapshotForTests([{ name: 'Own', adminPanel: false, adminAreas: ['data'], permissions: { leads: { view: 'all', create: 'all', edit: 'own', delete: 'none', import: 'none' } } }]);
        const { tx } = undoTx({ loser: { assignedTo: 'nupur', createdBy: 'nupur' } });
        await assert.rejects(undoStart(tx, 'M1', { fields: [] }, user, 'inline', undefined), (err: HttpError) => err.statusCode === 403);
    });
});

describe('assertNameFree: the survivor’s old organization name', () => {
    const holders: Record<string, { id: string; accountCode: string; assignedTo: string; createdBy: string } | null> = {
        'Acme Pvt Ltd': null,
        'Acme Ltd': { id: 'T', accountCode: 'ACC-9', assignedTo: 'nupur', createdBy: 'nupur' },
    };
    const db = { organization: { findFirst: async ({ where }: { where: { organizationName: string } }) => holders[where.organizationName] ?? null } } as unknown as TransactionClient;
    const ctx = (): UndoContext =>
        ({
            module: 'organizations',
            adapter: MERGE_ADAPTERS.organizations,
            survivor: { id: 'S', organizationName: 'Acme Pvt Ltd', accountCode: 'ACC-1' },
            loser: { id: 'L', organizationName: 'Acme Pvt Ltd' },
            fields: [{ key: 'organizationName', label: 'Organization Name', before: 'Acme Ltd', after: 'Acme Pvt Ltd', current: 'Acme Pvt Ltd', status: 'ready', columns: ['organizationName', 'nameKey'] }],
        }) as unknown as UndoContext;
    const user = { id: 1, username: 'palak', role: 'Nobody' };

    it('marks Organization Name blocked in the plan when a third organization holds the old name', async () => {
        const c = ctx();
        await assertNameFree(db, c, null, user);
        assert.equal(c.fields[0].status, 'blocked');
        assert.match(c.fields[0].reason ?? '', /now holds the name “Acme Ltd”/);
    });

    it('refuses a ticked name revert with MERGE_UNDO_NAME_TAKEN', async () => {
        await assert.rejects(assertNameFree(db, ctx(), ['organizationName', 'nameKey'], user), (err: HttpError) => err.code === 'MERGE_UNDO_NAME_TAKEN' && /Untick Organization Name/.test(err.message));
    });
});

describe('fieldsBack: demoted primary contacts', () => {
    const move = (oldName: string | null) =>
        ({ id: 1n, tableName: 'Contact', columnName: 'isPrimaryContact', rowId: 'C', oldValue: 'true', newValue: 'false', oldName }) as unknown as RecordMergeMoveRow;
    const tx = (taken: number) => {
        const updates: unknown[] = [];
        const fake = {
            contact: {
                count: async () => taken,
                updateMany: async (args: unknown) => {
                    updates.push(args);
                    return { count: 1 };
                },
            },
        };
        return { tx: fake as unknown as TransactionClient, updates };
    };

    it('restores the flag only in the organization it was demoted in', async () => {
        const t = tx(0);
        await fieldsBack(t.tx, mergeRun({ module: 'organizations' }), [move('L')]);
        assert.deepEqual(t.updates, [{ where: { id: 'C', organizationId: 'L', isDeleted: false, isPrimaryContact: false }, data: { isPrimaryContact: true } }]);
    });

    it('leaves it when that organization has another live primary', async () => {
        const t = tx(1);
        await fieldsBack(t.tx, mergeRun({ module: 'contacts' }), [move('O1')]);
        assert.deepEqual(t.updates, []);
    });
});

describe('undoMovesInChunks (job undo_move)', () => {
    const TOTAL = 1200;
    /** A fake database: `remaining` Activity rows still on the survivor; transactions that throw are rolled back. */
    function jobDb() {
        const state = { remaining: TOTAL, run: mergeRun({ status: 'undoing', phase: 'undo_move', claimToken: 'T1', movedRows: TOTAL, picksJson: JSON.stringify({ ...PLAN, undo: { by: 'palak', revert: [], before: {}, acknowledged: [] } }) }) };
        const statements: string[] = [];
        let transactions = 0;
        let crashAt = -1;
        const runTx = async <T>(fn: (tx: TransactionClient) => Promise<T>): Promise<T> => {
            transactions++;
            if (transactions === crashAt) throw new Error('worker crashed');
            let run = state.run;
            let remaining = state.remaining;
            const tx = {
                $queryRaw: async () => [{ result: 0 }],
                $executeRawUnsafe: async (sql: string) => {
                    statements.push(sql);
                    if (/^UPDATE TOP \(500\) t SET t\.\[relatedId\]/.test(sql) && sql.includes('[dbo].[Activity] t')) {
                        const n = Math.min(MOVE_CHUNK, remaining);
                        remaining -= n;
                        return n;
                    }
                    return 0;
                },
                recordMerge: {
                    findUnique: async () => run,
                    update: async ({ data }: { data: Record<string, unknown> }) => (run = { ...run, ...data } as RecordMergeRow),
                },
                recordMergeMove: { count: async () => TOTAL, findMany: async () => [] },
                entityEmail: { findMany: async () => [] },
            } as unknown as TransactionClient;
            const value = await fn(tx);
            state.run = run;
            state.remaining = remaining;
            return value;
        };
        return { state, statements, runTx, crashOn: (n: number) => (crashAt = transactions + n), transactions: () => transactions };
    }

    it('moves rows back in TOP chunks, one transaction each, and saves the counts', async () => {
        const db = jobDb();
        const counts = await undoMovesInChunks(db.state.run, 'T1', db.runTx);
        assert.deepEqual(counts, { back: TOTAL, drifted: 0, recreated: 0 });
        assert.ok(db.statements.length > 1 && db.statements.every((sql) => sql.startsWith('UPDATE TOP (500) ')), 'every move-back statement is chunked');
        assert.equal(db.statements.filter((sql) => sql.includes('[dbo].[Activity] t') && sql.includes("N'repoint'")).length, 3);
        assert.equal(db.state.run.phase, 'undo_finish');
        // A second run finds nothing left to move and keeps the counts.
        const again = await undoMovesInChunks(db.state.run, 'T1', db.runTx);
        assert.deepEqual(again, counts);
        assert.equal(db.state.remaining, 0);
    });

    it('resumes after a crash from the last committed chunk with the right counts', async () => {
        const db = jobDb();
        db.crashOn(4); // the count, series, the first text link: then the crash
        await assert.rejects(undoMovesInChunks(db.state.run, 'T1', db.runTx), /worker crashed/);
        const counts = await undoMovesInChunks(db.state.run, 'T1', db.runTx);
        assert.deepEqual(counts, { back: TOTAL, drifted: 0, recreated: 0 });
    });

    it('resumes after a crash between two chunks of one relation', async () => {
        const db = jobDb();
        // 1 count + 1 series + 4 text links + 1 BookingLink + 1 LoggedEmailLink, then Activity chunk 1 commits and chunk 2 crashes.
        db.crashOn(10);
        await assert.rejects(undoMovesInChunks(db.state.run, 'T1', db.runTx), /worker crashed/);
        assert.equal(db.state.remaining, TOTAL - MOVE_CHUNK);
        const counts = await undoMovesInChunks(db.state.run, 'T1', db.runTx);
        assert.deepEqual(counts, { back: TOTAL, drifted: 0, recreated: 0 });
    });

    it('stops when another runner took the run over', async () => {
        const db = jobDb();
        await assert.rejects(undoMovesInChunks(db.state.run, 'OTHER', db.runTx), /taken over/);
    });
});
