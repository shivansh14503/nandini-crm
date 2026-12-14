import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { currentAuditOrigin, runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { toImportRunDetailsDto } from './importHistory.service.js';
import type { ImportRunRow } from './importRun.store.js';
import { parseUndoCounts, parseUndoDetails, undoRefusal } from './importUndo.items.js';
import { PRIMARY_KEPT, UNDO_REASONS } from './importUndo.plan.js';
import { createImportUndoService, resumeStaleUndos, revertOutcome, runImportUndoWith } from './importUndo.runner.js';
import { entry, EX_ADMIN, finishedRun, IMPORTER, live, NO_DELETE_ADMIN, NO_EDIT_ADMIN, NOW, runnerDeps, UNDO_ADMIN, UNDO_ROLES, world } from './testing/importUndo.js';

/** DAT-04 PR D: the undo runner (re-checks at act time, resume, claim, cancel) and the start / cancel calls. */

before(() => setSnapshotForTests(UNDO_ROLES));
after(() => setSnapshotForTests(null));

/** A leads import: l1 ready, l2 changed since, l3 linked since, and an updated lead u1 (Status ready, City changed since). */
function scenario() {
    const w = world();
    w.audit.push(
        entry(1, 'CREATE', 'Lead', 'l1', { entityCode: 'LD-1', entityLabel: 'Asha' }),
        entry(2, 'CREATE', 'Lead', 'l2'),
        entry(3, 'CREATE', 'Lead', 'l3'),
        entry(4, 'UPDATE', 'Lead', 'u1', { changesJson: JSON.stringify({ status: { from: 'New', to: 'Hot' } }) }),
        entry(5, 'UPDATE', 'Lead', 'u1', { changesJson: JSON.stringify({ city: { from: 'Pune', to: 'Delhi' } }) }),
    );
    for (const id of ['l1', 'l2', 'l3']) w.states.set(id, live(id));
    w.changed.add('l2');
    w.links.set('l3', 'Has 1 activity added since');
    w.records.set('Lead:u1', { status: 'Hot', city: 'Mumbai' });
    return w;
}

async function started(w = scenario(), body: Record<string, unknown> = {}, run: Partial<ImportRunRow> = {}) {
    const env = await finishedRun(run);
    const dispatched: [string, boolean][] = [];
    const audits: unknown[] = [];
    const service = createImportUndoService({
        store: env.store,
        reader: w.reader,
        dispatch: async (id, resume) => {
            dispatched.push([id, resume]);
        },
        audit: async (e) => {
            audits.push(e);
        },
        now: () => NOW,
    });
    const response = await service.start({ id: 'imp-1' }, body, UNDO_ADMIN);
    return { ...env, w, service, dispatched, audits, response };
}

describe('POST /:id/undo', () => {
    it('freezes the items (reverts newest first, then deletes) and queues the undo once', async () => {
        const { row, response, dispatched, service } = await started();
        assert.deepEqual(response, { undoStatus: 'queued' });
        assert.deepEqual(dispatched, [['imp-1', false]]);
        const run = row('imp-1');
        assert.deepEqual(JSON.parse(run.undoItemsJson ?? '[]'), ['u:5', 'u:4', 'c:l1:1', 'c:l2:2', 'c:l3:3']);
        assert.equal(run.undoTotal, 5);
        assert.equal(run.undoRequestedBy, 'meera');
        assert.ok(run.undoRequestId);
        assert.deepEqual(JSON.parse(run.undoOptionsJson ?? '{}'), { deleteChanged: false });
        await assert.rejects(service.start({ id: 'imp-1' }, {}, UNDO_ADMIN), (err: HttpError) => err.code === 'IMPORT_UNDO_RUNNING');
        await assert.rejects(service.start({ id: 'imp-1' }, { force: true }, UNDO_ADMIN), (err: Error) => err.name === 'ZodError');
        await assert.rejects(service.start({ id: 'nope' }, {}, UNDO_ADMIN), (err: HttpError) => err.code === 'IMPORT_NOT_FOUND');
    });

    it('refuses when only changed-since records are left unless they are to be deleted too', async () => {
        const w = world();
        w.audit.push(entry(1, 'CREATE', 'Lead', 'l1'));
        w.states.set('l1', live('l1'));
        w.changed.add('l1');
        await assert.rejects(started(w), (err: HttpError) => err.code === 'IMPORT_UNDO_NOTHING' && /changed since/.test(err.message));
        const { response } = await started(w, { deleteChanged: true });
        assert.equal(response.undoStatus, 'queued');
    });

    it('resumes a stale undo instead of planning again', async () => {
        const { store, dispatched, clock } = await started();
        clock.now = new Date(NOW.getTime() + 10 * 60_000);
        const later = createImportUndoService({ store, reader: world().reader, dispatch: async (id, resume) => void dispatched.push([id, resume]), audit: async () => undefined, now: () => clock.now });
        assert.deepEqual(await later.start({ id: 'imp-1' }, {}, UNDO_ADMIN), { undoStatus: 'queued' });
        assert.deepEqual(dispatched.at(-1), ['imp-1', true]);
    });
});

describe('the runner', () => {
    it('reverts before it deletes, re-checks every record and ends partly undone with a summary entry', async () => {
        const { store, row, w } = await started();
        // Between the plan and the run, l1 is changed by someone else: it is kept now.
        w.changed.add('l1');
        const { deps, audits, invalidated } = runnerDeps(w, store);
        await runImportUndoWith('imp-1', deps);
        assert.deepEqual(w.calls, ['revert:5', 'revert:4']);
        const run = row('imp-1');
        assert.equal(run.undoStatus, 'partly_undone');
        assert.equal(run.undoItemsJson, null);
        assert.equal(run.undoClaimToken, null);
        assert.equal(run.undoProcessed, 5);
        assert.deepEqual(parseUndoCounts(run.undoCountsJson), { deleted: 0, reverted: 1, partial: 0, kept: 4, already: 0, failed: 0 });
        const details = parseUndoDetails(run.undoDetailsJson);
        assert.deepEqual(
            details.map((d) => [d.item, d.outcome]),
            [
                ['u:5', 'kept'],
                ['u:4', 'reverted'],
                ['c:l1', 'kept'],
                ['c:l2', 'kept'],
                ['c:l3', 'kept'],
            ],
        );
        assert.match(details[0].reason ?? '', /Kept City: changed since the import/);
        assert.equal(details[2].label, 'LD-1 · Asha');
        assert.match(details[3].reason ?? '', /not chosen for deleting/);
        assert.equal(details[4].reason, 'Has 1 activity added since');
        assert.equal(w.records.get('Lead:u1')?.status, 'New');
        assert.deepEqual(audits.map((a) => [a.action, (a.changes as { outcome: string }).outcome, a.changedBy]), [['IMPORT_UNDO', 'partly_undone', 'meera']]);
        assert.deepEqual(invalidated, ['leads']);
    });

    it('deletes changed records when asked, never linked ones, and a second undo finds the rest already done', async () => {
        const { store, row, w, service, clock } = await started(scenario(), { deleteChanged: true });
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        assert.deepEqual(w.calls.filter((c) => c.startsWith('delete')), ['delete:l1', 'delete:l2']);
        assert.equal(w.states.get('l3')?.isDeleted, false);
        assert.equal(row('imp-1').undoStatus, 'partly_undone');

        // The link goes away; undo again (a minute later): a fresh plan, already-done items come back `already`.
        w.links.delete('l3');
        w.records.get('Lead:u1')!.city = 'Delhi';
        clock.now = new Date(NOW.getTime() + 60_000);
        await service.start({ id: 'imp-1' }, {}, UNDO_ADMIN);
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        const run = row('imp-1');
        assert.equal(run.undoStatus, 'undone');
        assert.deepEqual(parseUndoCounts(run.undoCountsJson), { deleted: 1, reverted: 1, partial: 0, kept: 0, already: 3, failed: 0 });
        assert.equal(w.states.get('l3')?.isDeleted, true);
    });

    it('stops when its claim is lost, leaving the undo for whoever took it over', async () => {
        const w = world();
        for (let i = 1; i <= 30; i++) {
            w.audit.push(entry(i, 'CREATE', 'Lead', `l${i}`));
            w.states.set(`l${i}`, live(`l${i}`));
        }
        const { store, row } = await started(w);
        const { deps } = runnerDeps(w, { ...store, undoBeat: async () => ({ count: 0 }) });
        await runImportUndoWith('imp-1', deps);
        // Progress is saved after every item: the first save finds the claim gone.
        assert.equal(w.calls.length, 1);
        assert.equal(row('imp-1').undoStatus, 'running');
        // A runner that doesn't hold a fresh claim does nothing.
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        assert.equal(w.calls.length, 1);
    });

    it('asks a running undo to stop; it ends partly undone before its next chunk', async () => {
        const { store, row, w, service } = await started();
        // Another runner holds it (fresh heartbeat): Cancel only asks it to stop.
        await store.undoClaim('imp-1', 'other', new Date(0));
        assert.deepEqual(await service.cancel({ id: 'imp-1' }, UNDO_ADMIN), { undoStatus: 'running', cancelRequested: true });
        assert.equal(JSON.parse(row('imp-1').undoOptionsJson ?? '{}').cancel, true);
        // That runner died; ours takes the undo over and sees the cancel first.
        row('imp-1').undoClaimToken = null;
        const { deps, audits } = runnerDeps(w, store);
        await runImportUndoWith('imp-1', deps);
        assert.equal(row('imp-1').undoStatus, 'partly_undone');
        assert.deepEqual(w.calls, []);
        assert.equal((audits[0].changes as { cancelled?: boolean }).cancelled, true);
    });

    it('ends a queued undo nobody runs at once on Cancel, with its summary entry', async () => {
        const { row, service, audits } = await started();
        assert.deepEqual(await service.cancel({ id: 'imp-1' }, UNDO_ADMIN), { undoStatus: 'partly_undone' });
        assert.equal(row('imp-1').undoStatus, 'partly_undone');
        assert.equal((audits[0] as { action: string }).action, 'IMPORT_UNDO');
        await assert.rejects(service.cancel({ id: 'imp-1' }, UNDO_ADMIN), (err: HttpError) => err.code === 'IMPORT_UNDO_NOT_RUNNING');
    });

    it('stops when the admin lost the Data area', async () => {
        const { store, row, w } = await started();
        await runImportUndoWith('imp-1', runnerDeps(w, store, EX_ADMIN).deps);
        const run = row('imp-1');
        assert.equal(run.undoStatus, 'undo_failed');
        assert.match(parseUndoDetails(run.undoDetailsJson)[0].reason ?? '', /no longer has the Data admin area/);
        assert.deepEqual(w.calls, []);
    });

    it("lets the importer undo their own import without the Data area (CRM-475); others get 404", async () => {
        const env = await finishedRun();
        const w = scenario();
        const service = createImportUndoService({ store: env.store, reader: w.reader, dispatch: async () => undefined, audit: async () => undefined, now: () => NOW });
        await assert.rejects(service.start({ id: 'imp-1' }, {}, EX_ADMIN, { own: true }), (err: HttpError) => err.code === 'IMPORT_NOT_FOUND');
        assert.deepEqual(await service.start({ id: 'imp-1' }, {}, IMPORTER, { own: true }), { undoStatus: 'queued' });
        assert.equal(env.row('imp-1').undoRequestedBy, 'asha');
        await runImportUndoWith('imp-1', runnerDeps(w, env.store, IMPORTER).deps);
        // Runs to the end (l2 / l3 kept: changed and linked since), not stopped for a missing Data area.
        assert.equal(env.row('imp-1').undoStatus, 'partly_undone');
        assert.equal(parseUndoCounts(env.row('imp-1').undoCountsJson).deleted, 1);
        assert.ok(!parseUndoDetails(env.row('imp-1').undoDetailsJson).some((d) => /Data admin area/.test(d.reason ?? '')));
    });

    it('is picked up again by the sweep when stale', async () => {
        const { store } = await started();
        const resumed: string[] = [];
        assert.deepEqual(await resumeStaleUndos(store, async (id) => void resumed.push(id), new Date(NOW.getTime() + 60_000)), []);
        assert.deepEqual(await resumeStaleUndos(store, async (id) => void resumed.push(id), new Date(NOW.getTime() + 3 * 60_000)), ['imp-1']);
        assert.deepEqual(resumed, ['imp-1']);
    });
});

describe('the runner: what the admin may still do, and records gone or undone since', () => {
    it('keeps what the admin may no longer delete; the run ends partly undone', async () => {
        const { store, row, w } = await started();
        await runImportUndoWith('imp-1', runnerDeps(w, store, NO_DELETE_ADMIN).deps);
        const run = row('imp-1');
        assert.equal(run.undoStatus, 'partly_undone');
        const details = parseUndoDetails(run.undoDetailsJson);
        assert.equal(details.find((d) => d.item === 'c:l1')?.reason, UNDO_REASONS.noDelete);
        assert.equal(w.calls.filter((c) => c.startsWith('delete')).length, 0);
        // Edit is still there: the update goes back.
        assert.equal(details.find((d) => d.item === 'u:4')?.outcome, 'reverted');
    });

    it('keeps the updates of a module the admin may no longer edit, without trying them', async () => {
        const { store, row, w } = await started();
        await runImportUndoWith('imp-1', runnerDeps(w, store, NO_EDIT_ADMIN).deps);
        const run = row('imp-1');
        assert.equal(run.undoStatus, 'partly_undone');
        const details = parseUndoDetails(run.undoDetailsJson);
        for (const item of ['u:5', 'u:4']) assert.deepEqual(details.find((d) => d.item === item)?.reason, "You can't edit leads");
        assert.equal(w.calls.filter((c) => c.startsWith('revert')).length, 0);
        assert.equal(details.find((d) => d.item === 'c:l1')?.outcome, 'deleted');
    });

    it('keeps an update the module refuses (403)', async () => {
        const { store, row, w } = await started();
        let first = true;
        const { deps } = runnerDeps(w, store, UNDO_ADMIN, {
            revert: async (r) => {
                if (first) {
                    first = false;
                    throw HttpError.forbidden('no');
                }
                return w.revert(r);
            },
        });
        await runImportUndoWith('imp-1', deps);
        const details = parseUndoDetails(row('imp-1').undoDetailsJson);
        assert.deepEqual(details.find((d) => d.item === 'u:5'), { item: 'u:5', label: 'U1', outcome: 'kept', reason: UNDO_REASONS.noEdit });
    });

    it('keeps an update of a record deleted since, and counts a record already gone as already deleted', async () => {
        const { store, row, w } = await started();
        w.records.delete('Lead:u1');
        const { deps } = runnerDeps(w, store, UNDO_ADMIN, {
            remove: async (module, id) => {
                if (id === 'l1') throw HttpError.notFound('Lead not found');
                return w.remove(module, id);
            },
        });
        await runImportUndoWith('imp-1', deps);
        const run = row('imp-1');
        const details = parseUndoDetails(run.undoDetailsJson);
        for (const item of ['u:5', 'u:4']) assert.deepEqual(details.find((d) => d.item === item)?.reason, UNDO_REASONS.deletedSince);
        assert.deepEqual(details.find((d) => d.item === 'c:l1'), { item: 'c:l1', label: 'LD-1 · Asha', outcome: 'already', reason: UNDO_REASONS.deleted });
        assert.equal(parseUndoCounts(run.undoCountsJson).failed, 0);
    });

    it('counts a change undone before this run (findReversal / ALREADY_REVERSED) as already', async () => {
        const { store, row, w } = await started();
        w.reversals.add('4');
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        assert.deepEqual(parseUndoDetails(row('imp-1').undoDetailsJson).find((d) => d.item === 'u:4'), { item: 'u:4', label: 'U1', outcome: 'already', reason: 'Already undone' });
    });
});

describe('the runner: resume after a crash', () => {
    it('reads back the item it wrote before the crash instead of calling it already undone', async () => {
        const w = world();
        w.audit.push(
            entry(1, 'CREATE', 'Lead', 'l1'),
            entry(4, 'UPDATE', 'Lead', 'u1', { changesJson: JSON.stringify({ status: { from: 'New', to: 'Hot' }, city: { from: 'Pune', to: 'Delhi' } }) }),
        );
        w.states.set('l1', live('l1'));
        // Status still holds the imported value; City was changed since: the revert comes out partial.
        w.records.set('Lead:u1', { status: 'Hot', city: 'Mumbai' });
        const { store, row } = await started(w);
        // The worker dies right after u:4 was written, before its outcome was saved.
        const crashing = {
            ...store,
            undoBeat: async (id: string, token: string, data?: { undoProcessed?: number }) => {
                if (data?.undoProcessed === 1) throw new Error('worker killed');
                return store.undoBeat(id, token, data);
            },
            undoEnd: async () => ({ count: 0 }),
        };
        await runImportUndoWith('imp-1', runnerDeps(w, crashing).deps);
        assert.equal(row('imp-1').undoStatus, 'running');
        assert.equal(row('imp-1').undoProcessed, 0);
        assert.equal(w.records.get('Lead:u1')?.status, 'New');

        // The sweep resumes it: u:4 is run again, finds its own REVERT and reads back what it did.
        row('imp-1').undoClaimToken = null;
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        const run = row('imp-1');
        assert.deepEqual(parseUndoCounts(run.undoCountsJson), { deleted: 1, reverted: 0, partial: 1, kept: 0, already: 0, failed: 0 });
        assert.equal(run.undoStatus, 'partly_undone');
        assert.match(parseUndoDetails(run.undoDetailsJson).find((d) => d.item === 'u:4')?.reason ?? '', /Kept City: changed since the import/);
    });

    it('counts a record this run deleted before the crash as deleted', async () => {
        const w = world();
        w.audit.push(entry(1, 'CREATE', 'Lead', 'l1'), entry(2, 'CREATE', 'Lead', 'l2'));
        for (const id of ['l1', 'l2']) w.states.set(id, live(id));
        const { store, row } = await started(w);
        const crashing = {
            ...store,
            undoBeat: async (id: string, token: string, data?: { undoProcessed?: number }) => {
                if (data?.undoProcessed === 1) throw new Error('worker killed');
                return store.undoBeat(id, token, data);
            },
            undoEnd: async () => ({ count: 0 }),
        };
        await runImportUndoWith('imp-1', runnerDeps(w, crashing).deps);
        row('imp-1').undoClaimToken = null;
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        const run = row('imp-1');
        assert.deepEqual(parseUndoCounts(run.undoCountsJson), { deleted: 2, reverted: 0, partial: 0, kept: 0, already: 0, failed: 0 });
        assert.equal(run.undoStatus, 'undone');
    });
});

describe('the runner: primary contact demotions (contacts import)', () => {
    /** A contacts import that added b1 as o1's primary contact, which demoted c1. */
    function contacts() {
        const w = world();
        w.audit.push(
            entry(1, 'CREATE', 'Contact', 'b1'),
            entry(2, 'UPDATE', 'Contact', 'c1', { changesJson: JSON.stringify({ isPrimaryContact: { from: true, to: false }, reason: 'Primary contact changed to b1' }) }),
        );
        w.states.set('b1', live('b1'));
        for (const id of ['b1', 'c1', 'd1']) w.contactOrg.set(id, 'o1');
        w.primary.add('b1');
        w.records.set('Contact:c1', { isPrimaryContact: false });
        return w;
    }

    it('makes the demoted contact primary again while the added one is deleted', async () => {
        const w = contacts();
        const { store, row } = await started(w, {}, { entity: 'contacts' });
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        assert.equal(row('imp-1').undoStatus, 'undone');
        assert.deepEqual([...w.primary], ['c1']);
        assert.equal(w.states.get('b1')?.isDeleted, true);
    });

    it('keeps the demotion when another contact was made primary since', async () => {
        const w = contacts();
        const { store, row } = await started(w, {}, { entity: 'contacts' });
        w.primary.delete('b1');
        w.primary.add('d1');
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        assert.deepEqual(parseUndoDetails(row('imp-1').undoDetailsJson).find((d) => d.item === 'u:2'), { item: 'u:2', label: 'C1', outcome: 'kept', reason: PRIMARY_KEPT.changed });
        assert.deepEqual([...w.primary], ['d1']);
        assert.equal(w.calls.includes('revert:2'), false);
        assert.equal(row('imp-1').undoStatus, 'partly_undone');
    });

    it('keeps the demotion when the added primary contact is kept', async () => {
        const w = contacts();
        const { store, row } = await started(w, {}, { entity: 'contacts' });
        w.links.set('b1', 'Has 1 opportunity added since');
        await runImportUndoWith('imp-1', runnerDeps(w, store).deps);
        const details = parseUndoDetails(row('imp-1').undoDetailsJson);
        assert.deepEqual(details.find((d) => d.item === 'u:2')?.reason, PRIMARY_KEPT.kept('B1'));
        assert.equal(details.find((d) => d.item === 'c:b1')?.outcome, 'kept');
        assert.deepEqual([...w.primary], ['b1']);
    });
});

describe('the runner: cancel is recorded as the canceller’s', () => {
    const STARTER: AuditOrigin = { source: 'UI', requestId: 'req-a', actorId: 20, actorRole: 'Undo Admin', ipAddress: '10.0.0.1', sessionId: 'sess-a', impersonatorId: 1, impersonatedBy: 'root' };
    const CANCELLER: AuditOrigin = { source: 'UI', requestId: 'req-b', actorId: 21, actorRole: 'No Delete', ipAddress: '10.0.0.2', sessionId: 'sess-b' };

    async function startedAs() {
        const env = await finishedRun();
        const w = scenario();
        const audits: { changedBy: string; changes: unknown; origin: AuditOrigin | undefined }[] = [];
        const service = createImportUndoService({
            store: env.store,
            reader: w.reader,
            dispatch: async () => undefined,
            audit: async (e) => void audits.push({ changedBy: e.changedBy, changes: e.changes, origin: currentAuditOrigin() }),
            now: () => NOW,
        });
        await runWithAuditOrigin(STARTER, () => service.start({ id: 'imp-1' }, {}, UNDO_ADMIN));
        return { ...env, w, service, audits };
    }

    it('writes an idle cancel’s entry with the canceller’s request, joined to the undo by its request id', async () => {
        const { service, audits, row } = await startedAs();
        assert.equal(row('imp-1').undoRequestId, 'req-a');
        assert.deepEqual(await runWithAuditOrigin(CANCELLER, () => service.cancel({ id: 'imp-1' }, NO_DELETE_ADMIN)), { undoStatus: 'partly_undone' });
        assert.equal(audits.length, 1);
        const { changedBy, origin } = audits[0];
        assert.equal(changedBy, 'kiran');
        assert.equal(origin?.requestId, 'req-a');
        assert.equal(origin?.ipAddress, '10.0.0.2');
        assert.equal(origin?.sessionId, 'sess-b');
        assert.equal(origin?.actorId, 21);
        assert.equal(origin?.impersonatedBy, undefined);
        assert.equal(origin?.impersonatorId, undefined);
    });

    it('names who cancelled a running undo on its summary entry', async () => {
        const { service, store, row, w } = await startedAs();
        await store.undoClaim('imp-1', 'other', new Date(0));
        assert.deepEqual(await runWithAuditOrigin(CANCELLER, () => service.cancel({ id: 'imp-1' }, NO_DELETE_ADMIN)), { undoStatus: 'running', cancelRequested: true });
        const options = JSON.parse(row('imp-1').undoOptionsJson ?? '{}') as { cancelledBy?: string; cancelledById?: number };
        assert.equal(options.cancelledBy, 'kiran');
        assert.equal(options.cancelledById, 21);
        // Import history shows who cancelled, never their IP or session.
        assert.deepEqual(toImportRunDetailsDto(row('imp-1'), new Map()).undoOptions, { deleteChanged: false, cancel: true, cancelledBy: 'kiran' });
        // The runner holding it (here: ours, taking it over) stops and ends it in kiran's name.
        row('imp-1').undoClaimToken = null;
        const seen: { changedBy: string; origin: AuditOrigin | undefined }[] = [];
        const { deps } = runnerDeps(w, store, UNDO_ADMIN, { audit: async (e) => void seen.push({ changedBy: e.changedBy, origin: currentAuditOrigin() }) });
        await runImportUndoWith('imp-1', deps);
        assert.equal(row('imp-1').undoStatus, 'partly_undone');
        assert.equal(seen.length, 1);
        assert.equal(seen[0].changedBy, 'kiran');
        assert.equal(seen[0].origin?.actorId, 21);
        assert.equal(seen[0].origin?.ipAddress, '10.0.0.2');
        assert.equal(seen[0].origin?.impersonatedBy, undefined);
        assert.equal(seen[0].origin?.requestId, 'req-a');
    });
});

describe('a queued undo waiting behind a running one', () => {
    it('is not stale, not resumed and not offered again while the other undo is alive', async () => {
        const { store, rows, clock, w } = await started();
        // Another import's undo is running with a fresh heartbeat; ours has waited 3 minutes in the queue.
        const later = new Date(NOW.getTime() + 3 * 60_000);
        clock.now = later;
        await store.create({ id: 'imp-2', entity: 'leads', fileName: 'b.xlsx', total: 1, user: { id: 7, username: 'asha' } }, 'completed', {
            finishedAt: NOW,
            undoStatus: 'running',
            undoClaimToken: 'busy',
            undoHeartbeatAt: new Date(later.getTime() - 10_000),
            undoRequestedAt: NOW,
        });
        const ours = rows.get('imp-1') as unknown as ImportRunRow;
        assert.equal(undoRefusal(ours, later, true)?.code, 'IMPORT_UNDO_RUNNING');
        assert.equal(undoRefusal(ours, later, false), null);
        const resumed: string[] = [];
        assert.deepEqual(await resumeStaleUndos(store, async (id) => void resumed.push(id), later), []);
        const service = createImportUndoService({ store, reader: w.reader, dispatch: async (id) => void resumed.push(id), audit: async () => undefined, now: () => later });
        await assert.rejects(service.start({ id: 'imp-1' }, { deleteChanged: true }, UNDO_ADMIN), (err: HttpError) => err.statusCode === 409 && err.code === 'IMPORT_UNDO_RUNNING');
        assert.equal(resumed.length, 0);

        // The other undo's runner died too: both are picked up again.
        (rows.get('imp-2') as Record<string, unknown>).undoHeartbeatAt = NOW;
        assert.deepEqual(await resumeStaleUndos(store, async (id) => void resumed.push(id), later), ['imp-1', 'imp-2']);
    });
});

describe('POST /:id/undo: only work left counts', () => {
    it('refuses when only other-module changes already put back are left', async () => {
        const w = world();
        w.audit.push(
            entry(1, 'CREATE', 'Lead', 'l1'),
            entry(2, 'STATUS_CHANGE', 'Opportunity', 'o1', { changesJson: JSON.stringify({ salesStage: { from: 'Qualification', to: 'Proposal' } }) }),
        );
        w.states.set('l1', live('l1'));
        w.links.set('l1', 'Has 1 activity added since');
        w.records.set('Opportunity:o1', { salesStage: 'Qualification' });
        w.reversals.add('2');
        await assert.rejects(started(w), (err: HttpError) => err.statusCode === 409 && err.code === 'IMPORT_UNDO_NOTHING');
    });
});

describe('revertOutcome', () => {
    const plan = (key: string, status: 'ready' | 'conflict' | 'blocked', reason?: string) => ({ key, from: 1, to: 2, current: 2, status, ...(reason ? { reason } : {}) });
    const label = (key: string) => key.toUpperCase();
    it('reads reverted, partial, kept and already', () => {
        const ready = [plan('a', 'ready')];
        assert.deepEqual(revertOutcome({ chosen: ready, ready, conflicts: [], blocked: [], undone: ready, notReverted: [] }, label), { outcome: 'reverted', reason: null });
        const conflicts = [plan('b', 'conflict')];
        assert.deepEqual(revertOutcome({ chosen: [], ready, conflicts, blocked: [], undone: ready, notReverted: [] }, label), { outcome: 'partial', reason: 'Kept B: changed since the import' });
        assert.equal(revertOutcome({ chosen: [], ready: [], conflicts, blocked: [], undone: [], notReverted: [] }, label).outcome, 'kept');
        assert.equal(revertOutcome({ chosen: [], ready: [], conflicts: [], blocked: [], undone: [], notReverted: [] }, label).outcome, 'already');
        assert.match(revertOutcome({ chosen: [], ready, conflicts: [], blocked: [], undone: [], notReverted: ready }, label).reason ?? '', /not taken back/);
        assert.match(revertOutcome({ chosen: [], ready: [], conflicts: [], blocked: [plan('c', 'blocked', 'Locked')], undone: [], notReverted: [] }, label).reason ?? '', /C can't be put back \(Locked\)/);
    });
});
