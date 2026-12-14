import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { canSeeImportRun, importBodySchema, statusFromRun } from './import.service.js';
import { createImportHistoryService } from './importHistory.service.js';
import {
    headersKeyOf,
    IMPORT_RUN_DETAILS_MAX,
    IMPORT_RUN_PROGRESS_MS,
    IMPORT_RUN_STALE_MS,
    importRunDetails,
    INTERRUPTED_MESSAGE,
    runFromJob,
    runProgressWriter,
} from './importRun.store.js';
import { sweepImportRuns, type SweepJob } from './importRun.sweep.js';
import { ASHA, DATA_ADMIN, HR_DATA, job, match, NOBODY, result, ROLES, setup } from './testing/importRuns.js';

/** DAT-04 PR A: the ImportRun lifecycle, the job-status fallback, Import history access and the interrupted sweep. */

before(() => setSnapshotForTests(ROLES));
after(() => setSnapshotForTests(null));

describe('ImportRun store (DAT-04 PR A)', () => {
    it('a queued run carries the job options, mapping snapshot and importer', async () => {
        const { store, row } = setup();
        await store.create(runFromJob(job({ origin: { ip: '10.0.0.1' } as never })));
        const run = row('imp-1');
        assert.equal(run.status, 'queued');
        assert.equal(run.entity, 'leads');
        assert.equal(run.onWarn, 'create');
        assert.equal(run.mode, 'add');
        assert.equal(run.total, 3);
        assert.equal(run.mappingJson, JSON.stringify({ name: 'Lead Name' }));
        assert.equal(run.requestedById, 7);
        assert.equal(run.requestedBy, 'asha');
        assert.equal(JSON.parse(run.originJson ?? '{}').ip, '10.0.0.1');
    });

    it('queued → running → progress → completed, with the counts and the listed rows', async () => {
        const { store, row, tick } = setup();
        await store.create(runFromJob(job()));
        await store.start('imp-1');
        assert.equal(row('imp-1').status, 'running');
        assert.ok(row('imp-1').startedAt);
        tick(1_000);
        await store.progress('imp-1', { processed: 2, total: 3, created: 1, failed: 0, skipped: 1, percent: 66 });
        assert.equal(row('imp-1').processed, 2);
        assert.equal(row('imp-1').skipped, 1);
        assert.equal(row('imp-1').heartbeatAt?.toISOString(), '2026-12-05T10:00:01.000Z');
        await store.finish('imp-1', result(), importRunDetails(result()));
        const run = row('imp-1');
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.created, run.failed, run.skipped, run.processed], [1, 1, 1, 3]);
        assert.ok(run.finishedAt);
        assert.deepEqual(
            JSON.parse(run.detailsJson ?? '[]').map((d: { rowNumber: number; outcome: string; reasons: string[] }) => [d.rowNumber, d.outcome, d.reasons]),
            [
                [3, 'skipped_duplicate', ['Possible duplicate of an existing record (Mobile)']],
                [4, 'failed', ['Name is required.']],
            ],
        );
        // A finished run takes no more progress, nor a late failure.
        await store.progress('imp-1', { processed: 0, total: 3, created: 0, failed: 0, skipped: 0, percent: 0 });
        await store.fail('imp-1', 'boom');
        assert.equal(row('imp-1').status, 'completed');
        assert.equal(row('imp-1').processed, 3);
    });

    it('a cancelled import is `cancelled`; a queued one removed by Cancel says so; a failure keeps its message (≤ 500)', async () => {
        const { store, row } = setup();
        await store.create(runFromJob(job()));
        await store.start('imp-1');
        await store.finish('imp-1', result({ processed: 1, cancelled: true }), []);
        assert.equal(row('imp-1').status, 'cancelled');

        await store.create(runFromJob(job({ importId: 'imp-2' })));
        await store.cancelQueued('imp-2');
        assert.equal(row('imp-2').status, 'cancelled');
        assert.equal(row('imp-2').startedAt, null);
        // Only a queued run can be cancelled that way.
        await store.cancelQueued('imp-1');
        assert.equal(row('imp-1').message, null);

        await store.create(runFromJob(job({ importId: 'imp-3' })));
        await store.start('imp-3');
        await store.fail('imp-3', 'x'.repeat(900));
        assert.equal(row('imp-3').status, 'failed');
        assert.equal(row('imp-3').message?.length, 500);
    });

    it('caps the listed rows at 500, in row order', () => {
        const failed = Array.from({ length: 600 }, (_, i) => ({ rowNumber: 700 - i, errors: ['bad'] }));
        const details = importRunDetails({ failed, skipped: [{ rowNumber: 1, matches: [] }] });
        assert.equal(details.length, IMPORT_RUN_DETAILS_MAX);
        assert.equal(details[0].rowNumber, 1);
        assert.equal(details[0].outcome, 'skipped_duplicate');
        assert.ok(details.every((d, i) => i === 0 || d.rowNumber > details[i - 1].rowNumber));
    });

    it('ensureRun makes the run of a job queued before the table existed, once; writes to a missing run do nothing', async () => {
        const { store, row, rows } = setup();
        assert.equal((await store.start('ghost')).count, 0);
        assert.equal(rows.size, 0);
        assert.equal(await store.ensureRun(runFromJob(job())), true);
        assert.equal(await store.ensureRun(runFromJob(job())), false);
        assert.equal(row('imp-1').status, 'queued');
    });

    it('the headers key ignores order, case, spacing and separators', () => {
        const key = headersKeyOf(['Lead Name', 'Mobile_No', 'email']);
        assert.match(key, /^[0-9a-f]{64}$/);
        assert.equal(headersKeyOf(['EMAIL', ' mobile no ', 'lead-name']), key);
        assert.notEqual(headersKeyOf(['Lead Name', 'Mobile']), key);
    });

    it('a run failed before any row started (enqueue timed out, the job landed anyway) is reopened by its worker', async () => {
        const { store, row } = setup();
        await store.create(runFromJob(job()));
        await store.fail('imp-1', 'Background imports are temporarily unavailable.');
        assert.equal(row('imp-1').status, 'failed');
        assert.equal((await store.start('imp-1')).count, 1);
        assert.deepEqual([row('imp-1').status, row('imp-1').message, row('imp-1').finishedAt], ['running', null, null]);
        await store.progress('imp-1', { processed: 2, total: 3, created: 1, failed: 0, skipped: 1, percent: 66 });
        assert.equal(row('imp-1').processed, 2);
        await store.finish('imp-1', result(), importRunDetails(result()));
        assert.equal(row('imp-1').status, 'completed');
        assert.deepEqual([row('imp-1').processed, row('imp-1').created, row('imp-1').failed, row('imp-1').skipped], [3, 1, 1, 1]);

        // A run that failed while running (it has startedAt) stays failed.
        await store.create(runFromJob(job({ importId: 'imp-2' })));
        await store.start('imp-2');
        await store.fail('imp-2', 'Database went away');
        assert.equal((await store.start('imp-2')).count, 0);
        assert.deepEqual([row('imp-2').status, row('imp-2').message], ['failed', 'Database went away']);
    });

    it('the listed rows name no record: neutral reasons, matches without number / name, a Block failure loses its wording', () => {
        const hidden = { ...match('LD-8'), visible: false, id: undefined, code: undefined, name: undefined, organizationName: undefined, ownerName: undefined };
        const details = importRunDetails(
            result({
                failed: [
                    { rowNumber: 5, errors: ['A lead with mobile +91 already exists (LD-7 · Ravi).', 'Duplicate of LD-7 (Mobile)'], matches: [match('LD-7', 'block')] },
                    { rowNumber: 4, errors: ['Name is required.'] },
                ],
                skipped: [{ rowNumber: 3, matches: [match('LD-9'), hidden] }],
            }),
        );
        assert.deepEqual(
            details.map((d) => [d.rowNumber, d.outcome, d.reasons]),
            [
                [3, 'skipped_duplicate', ['Possible duplicate of an existing record (Mobile)']],
                [4, 'failed', ['Name is required.']],
                [5, 'failed', ['Matches an existing record (Mobile)']],
            ],
        );
        const stored = JSON.stringify(details);
        for (const named of ['LD-7', 'LD-8', 'LD-9', 'Ravi', 'Acme', 'Asha Rao']) assert.ok(!stored.includes(named), `${named} is stored`);
        const [visible, notVisible] = details[0].matches ?? [];
        // The id of a record the importer could open is kept (never served); a hidden one keeps none.
        assert.deepEqual([visible.id, visible.visible, visible.redacted, visible.fieldLabel, visible.value], ['l1', false, true, 'Mobile', '+91']);
        assert.equal(notVisible.id, undefined);
        assert.equal(details[2].matches?.[0].action, 'block');
    });

    it('progress is written at most every 2 s, and always at the last row', async () => {
        let at = 0;
        const writes: number[] = [];
        const write = runProgressWriter(async (p) => writes.push(p.processed), () => at);
        const p = (processed: number) => ({ processed, total: 10, created: processed, failed: 0, skipped: 0, percent: processed * 10 });
        await write(p(1));
        at += IMPORT_RUN_PROGRESS_MS - 1;
        await write(p(2));
        at += 1;
        await write(p(3));
        await write(p(10));
        assert.deepEqual(writes, [1, 3, 10]);
    });

    it('user import batches (SEC-11b) add up on one completed run, and never touch another admin’s run', async () => {
        const { store, row } = setup();
        const admin = { id: 9, username: 'hr' };
        await store.recordUserBatch({ id: 'u-1', fileName: 'people.xlsx', user: admin, rows: 10, created: 9, failed: 1 });
        await store.recordUserBatch({ id: 'u-1', user: admin, rows: 4, created: 4, failed: 0 });
        const run = row('u-1');
        assert.equal(run.entity, 'users');
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.total, run.processed, run.created, run.failed], [14, 14, 13, 1]);
        assert.equal(run.fileName, 'people.xlsx');

        // Another admin sending the same id (or a wizard import's id) changes nothing.
        await store.recordUserBatch({ id: 'u-1', user: { id: 99, username: 'eve' }, rows: 5, created: 5, failed: 0 });
        await store.create(runFromJob(job()));
        await store.recordUserBatch({ id: 'imp-1', user: admin, rows: 5, created: 5, failed: 0 });
        assert.equal(row('u-1').created, 13);
        assert.equal(row('imp-1').entity, 'leads');
        assert.equal(row('imp-1').created, 0);
    });
});

describe('interrupted sweep (DAT-04 PR A)', () => {
    async function staleSetup() {
        const s = setup();
        await s.store.create(runFromJob(job({ importId: 'dead' })));
        await s.store.start('dead');
        await s.store.create(runFromJob(job({ importId: 'waiting' })));
        await s.store.create(runFromJob(job({ importId: 'done' })));
        await s.store.start('done');
        await s.store.create(runFromJob(job({ importId: 'broke' })));
        await s.store.start('broke');
        s.tick(IMPORT_RUN_STALE_MS + 1_000);
        await s.store.create(runFromJob(job({ importId: 'fresh' })));
        return s;
    }

    it('marks a silent run with no live job interrupted, leaves waiting jobs, copies a finished job’s outcome', async () => {
        const s = await staleSetup();
        const jobs: Record<string, SweepJob> = {
            dead: null,
            waiting: { state: 'waiting' },
            done: { state: 'completed', result: result({ importId: 'done' }) },
            broke: { state: 'failed', failedReason: 'Database went away' },
        };
        const outcomes = await sweepImportRuns({ store: s.store, job: async (id) => jobs[id] ?? null, now: () => s.clock.now });
        assert.deepEqual(Object.fromEntries(outcomes), { dead: 'interrupted', waiting: 'left', done: 'finished', broke: 'failed' });
        assert.equal(s.row('dead').status, 'interrupted');
        assert.equal(s.row('dead').message, INTERRUPTED_MESSAGE);
        assert.ok(s.row('dead').finishedAt);
        assert.equal(s.row('waiting').status, 'queued');
        assert.equal(s.row('done').status, 'completed');
        assert.equal(s.row('broke').status, 'failed');
        assert.equal(s.row('broke').message, 'Database went away');
        assert.equal(s.row('fresh').status, 'queued');
    });

    it('without Redis, only runs that started and went silent are marked; a queued one may still be in the queue', async () => {
        const s = await staleSetup();
        const outcomes = await sweepImportRuns({ store: s.store, job: async () => 'unknown', now: () => s.clock.now });
        assert.equal(outcomes.get('dead'), 'interrupted');
        assert.equal(outcomes.get('waiting'), 'left');
        assert.equal(s.row('waiting').status, 'queued');
    });

    it('pages past the runs it leaves, so a backlog of waiting jobs never hides a newer dead run', async () => {
        const s = setup();
        for (let i = 0; i < 25; i++) {
            await s.store.create(runFromJob(job({ importId: `q-${String(i).padStart(2, '0')}` })));
            s.tick(1_000);
        }
        await s.store.create(runFromJob(job({ importId: 'inline-dead' })));
        await s.store.start('inline-dead');
        s.tick(IMPORT_RUN_STALE_MS + 1_000);
        const outcomes = await sweepImportRuns({
            store: s.store,
            job: async (id) => (id.startsWith('q-') ? { state: 'waiting' } : null),
            now: () => s.clock.now,
        });
        assert.equal(outcomes.size, 26);
        assert.equal(outcomes.get('inline-dead'), 'interrupted');
        assert.equal(s.row('inline-dead').status, 'interrupted');
        assert.equal(s.row('q-24').status, 'queued');
    });

    it('a run that wrote progress since is not marked (another process heard from it)', async () => {
        const s = await staleSetup();
        await s.store.progress('dead', { processed: 1, total: 3, created: 1, failed: 0, skipped: 0, percent: 33 });
        const staleBefore = new Date(s.clock.now.getTime() - IMPORT_RUN_STALE_MS);
        assert.equal((await s.store.markInterrupted('dead', staleBefore)).count, 0);
        assert.equal(s.row('dead').status, 'running');
        // A late finish of an interrupted run still lands (the job ran after all).
        await s.store.markInterrupted('broke', staleBefore);
        await s.store.finish('broke', result({ importId: 'broke' }), []);
        assert.equal(s.row('broke').status, 'completed');
    });
});

describe('job status from the ImportRun (DAT-04 PR A)', () => {
    it('owner or Data admin; never a user import', () => {
        const run = { requestedById: 7, entity: 'leads' };
        assert.equal(canSeeImportRun(run, ASHA), true);
        assert.equal(canSeeImportRun(run, DATA_ADMIN), true);
        assert.equal(canSeeImportRun(run, NOBODY), false);
        // A user import (SEC-11b) is never answered here, not even to its own admin: it is only listed in Import history.
        assert.equal(canSeeImportRun({ requestedById: 9, entity: 'users' }, DATA_ADMIN), false);
        assert.equal(canSeeImportRun({ requestedById: 9, entity: 'users' }, HR_DATA), false);
    });

    it('reads like a BullMQ job: waiting, active, completed with its result, cancelled, failed', async () => {
        const { store, row } = setup();
        await store.create(runFromJob(job()));
        assert.equal(statusFromRun(row('imp-1')).state, 'waiting');
        await store.start('imp-1');
        await store.progress('imp-1', { processed: 1, total: 3, created: 1, failed: 0, skipped: 0, percent: 33 });
        const active = statusFromRun(row('imp-1'), true);
        assert.deepEqual([active.state, active.progress, active.created, active.cancelRequested], ['active', 33, 1, true]);

        await store.finish('imp-1', result(), importRunDetails(result()));
        const done = statusFromRun(row('imp-1'));
        assert.equal(done.state, 'completed');
        assert.equal(done.progress, 100);
        assert.deepEqual(done.result?.failed, [{ rowNumber: 4, errors: ['Name is required.'] }]);
        // The match keeps its rule, field and the row's value, never the record (D4: nobody re-checked access to it).
        const kept = done.result?.skipped[0].matches[0];
        assert.deepEqual([kept?.fieldLabel, kept?.value, kept?.visible, kept?.id, kept?.code, kept?.name], ['Mobile', '+91', false, undefined, undefined, undefined]);
        assert.equal(done.result?.listTruncated, undefined);
        assert.deepEqual([done.updatedCount, done.unchangedCount, done.result?.cancelled], [0, 0, false]);

        await store.create(runFromJob(job({ importId: 'q' })));
        await store.cancelQueued('q');
        assert.equal(statusFromRun(row('q')).state, 'cancelled');

        await store.create(runFromJob(job({ importId: 'c' })));
        await store.start('c');
        await store.finish('c', result({ importId: 'c', cancelled: true, processed: 1 }), []);
        const stopped = statusFromRun(row('c'));
        assert.deepEqual([stopped.state, stopped.result?.cancelled], ['completed', true]);

        await store.create(runFromJob(job({ importId: 'f' })));
        await store.start('f');
        await store.fail('f', 'Database went away');
        const failed = statusFromRun(row('f'));
        assert.deepEqual([failed.state, failed.failedReason], ['failed', 'Database went away']);
    });

    it('a run with more rows than it lists: exact counts at the top, the lists flagged as cut', async () => {
        const { store, row } = setup();
        await store.create(runFromJob(job()));
        await store.start('imp-1');
        const failed = Array.from({ length: 600 }, (_, i) => ({ rowNumber: i + 2, errors: ['bad'] }));
        const big = result({ total: 650, processed: 650, created: 0, failed, skipped: [{ rowNumber: 700, matches: [match('LD-9')] }] });
        await store.finish('imp-1', big, importRunDetails(big));
        const status = statusFromRun(row('imp-1'));
        assert.deepEqual([status.failedCount, status.skippedCount], [600, 1]);
        assert.deepEqual([status.result?.failed.length, status.result?.skipped.length, status.result?.listTruncated], [500, 0, true]);
    });

    it('the import body takes headers, mapping and mappingId, with limits', () => {
        const rows = [{ rowNumber: 2, values: { name: 'A' } }];
        const parsed = importBodySchema.parse({ rows, headers: ['Name'], mapping: { name: 'Name' }, mappingId: 'm-1' });
        assert.deepEqual([parsed.headers, parsed.mapping, parsed.mappingId], [['Name'], { name: 'Name' }, 'm-1']);
        assert.equal(importBodySchema.safeParse({ rows }).success, true);
        assert.equal(importBodySchema.safeParse({ rows, headers: Array.from({ length: 501 }, (_, i) => `h${i}`) }).success, false);
        assert.equal(importBodySchema.safeParse({ rows, headers: ['x'.repeat(256)] }).success, false);
        assert.equal(importBodySchema.safeParse({ rows, mapping: Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`f${i}`, 'h'])) }).success, false);
    });
});

describe('Import history (DAT-04 PR A)', () => {
    async function historySetup() {
        const s = setup();
        await s.store.create(runFromJob(job({ importId: 'a' })));
        s.tick(1_000);
        await s.store.create(runFromJob(job({ importId: 'b', entity: 'contacts' })));
        s.tick(1_000);
        await s.store.recordUserBatch({ id: 'u', user: { id: 9, username: 'hr' }, rows: 2, created: 2, failed: 0 });
        s.tick(1_000);
        await s.store.create(runFromJob(job({ importId: 'c' })));
        const service = createImportHistoryService({ store: s.store, names: async () => new Map([['asha', 'Asha Rao']]) });
        return { ...s, service };
    }

    it('lists newest first with cursor paging and names the importer', async () => {
        const { service } = await historySetup();
        const first = await service.list({ limit: '2' }, HR_DATA);
        assert.deepEqual(first.items.map((r) => r.id), ['c', 'u']);
        assert.equal(first.items[0].requestedByName, 'Asha Rao');
        assert.ok(first.nextCursor);
        const second = await service.list({ limit: '2', cursor: first.nextCursor }, HR_DATA);
        assert.deepEqual(second.items.map((r) => r.id), ['b', 'a']);
        assert.equal(second.nextCursor, null);
        assert.deepEqual((await service.list({ entity: 'contacts' }, HR_DATA)).items.map((r) => r.id), ['b']);
    });

    it('user imports need the Users area: hidden from the list, 403 by name, 404 by id', async () => {
        const { service } = await historySetup();
        assert.deepEqual((await service.list({}, DATA_ADMIN)).items.map((r) => r.id), ['c', 'b', 'a']);
        await assert.rejects(service.list({ entity: 'users' }, DATA_ADMIN), (err: HttpError) => err.statusCode === 403);
        await assert.rejects(service.get({ id: 'u' }, DATA_ADMIN), (err: HttpError) => err.code === 'IMPORT_NOT_FOUND');
        assert.equal((await service.get({ id: 'u' }, HR_DATA)).entity, 'users');
    });

    it('details carry the options, the mapping snapshot and the listed rows; an unknown id is IMPORT_NOT_FOUND', async () => {
        const { service, store } = await historySetup();
        await store.start('a');
        await store.finish('a', result({ importId: 'a' }), importRunDetails(result()));
        const details = await service.get({ id: 'a' }, DATA_ADMIN);
        assert.deepEqual(details.options, { mode: 'add', onWarn: 'create', matchBy: null, addUnmatched: false });
        assert.deepEqual(details.mapping, { name: 'Lead Name' });
        assert.deepEqual(details.details.map((d) => d.rowNumber), [3, 4]);
        assert.deepEqual([details.undoStatus, details.undoCounts, details.undoDetails], [null, null, []]);
        await assert.rejects(service.get({ id: 'nope' }, DATA_ADMIN), (err: HttpError) => err.code === 'IMPORT_NOT_FOUND' && err.statusCode === 404);
        await assert.rejects(service.list({ status: 'exploded' }, DATA_ADMIN));
    });

    it("the importer's own list and details (CRM-475): only their wizard imports, never user imports, 404 for anyone else's", async () => {
        const { service, store } = await historySetup();
        await store.create(runFromJob(job({ importId: 'n', user: NOBODY })));
        assert.deepEqual((await service.listOwn({}, ASHA)).items.map((r) => r.id), ['c', 'b', 'a']);
        assert.deepEqual((await service.listOwn({ entity: 'contacts' }, ASHA)).items.map((r) => r.id), ['b']);
        assert.deepEqual((await service.listOwn({}, NOBODY)).items.map((r) => r.id), ['n']);
        assert.deepEqual((await service.listOwn({}, HR_DATA)).items, []);
        await assert.rejects(service.listOwn({ entity: 'users' }, HR_DATA));
        assert.equal((await service.getOwn({ id: 'a' }, ASHA)).id, 'a');
        await assert.rejects(service.getOwn({ id: 'a' }, NOBODY), (err: HttpError) => err.code === 'IMPORT_NOT_FOUND');
        await assert.rejects(service.getOwn({ id: 'u' }, HR_DATA), (err: HttpError) => err.code === 'IMPORT_NOT_FOUND');
    });

    it('a Data admin without access to the leads gets no id, number or name of the records matched (history and status)', async () => {
        const { service, store, row } = await historySetup();
        await store.start('a');
        const withBlock = result({
            importId: 'a',
            failed: [{ rowNumber: 4, errors: ['A lead with mobile +91 already exists (LD-7 · Ravi).'], matches: [match('LD-7', 'block')] }],
        });
        await store.finish('a', withBlock, importRunDetails(withBlock));
        for (const viewer of [DATA_ADMIN, ASHA]) {
            const served = [JSON.stringify((await service.get({ id: 'a' }, viewer)).details), JSON.stringify(statusFromRun(row('a')).result)];
            for (const text of served) {
                for (const named of ['l1', 'LD-7', 'LD-9', 'Ravi', 'Acme', 'Asha Rao']) assert.ok(!text.includes(named), `${named} served to ${viewer.username}`);
            }
        }
        const details = await service.get({ id: 'a' }, DATA_ADMIN);
        assert.deepEqual(
            details.details.map((d) => [d.rowNumber, d.reasons, d.matches?.[0].redacted]),
            [
                [3, ['Possible duplicate of an existing record (Mobile)'], true],
                [4, ['Matches an existing record (Mobile)'], true],
            ],
        );
    });
});
