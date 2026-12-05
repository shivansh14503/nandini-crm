import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { runImportJob } from '../../jobs/workers/import.worker.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { ImportJobData } from './import.processor.js';
import { createImportService, importBodySchema, type ImportJobHandle, type ImportServiceDeps } from './import.service.js';
import { importRunDetails, runFromJob } from './importRun.store.js';
import { ASHA, DATA_ADMIN, HR_DATA, job, NOBODY, result, ROLES, setup } from './testing/importRuns.js';

/**
 * DAT-04 PR A: how the import service and the worker write the ImportRun (queued and inline paths, failures, the
 * enqueue that timed out) and answer status / cancel from it once the BullMQ job is gone.
 */

before(() => setSnapshotForTests(ROLES));
after(() => setSnapshotForTests(null));

const body = (rows = 3) => importBodySchema.parse({ rows: Array.from({ length: rows }, (_, i) => ({ rowNumber: i + 2, values: { name: `Lead ${i}` } })) });

type FakeJob = ImportJobHandle & { removed: boolean };

function fakeJob(data: ImportJobData, state: string, over: Partial<ImportJobHandle> = {}): FakeJob {
    const fake: FakeJob = {
        data,
        returnvalue: null,
        progress: { processed: 1, created: 1, failed: 0, skipped: 0, percent: 33 },
        removed: false,
        getState: async () => state,
        remove: async () => {
            fake.removed = true;
        },
        ...over,
    };
    return fake;
}

function harness() {
    const s = setup();
    const redis = { up: true };
    const jobs = new Map<string, ImportJobHandle>();
    const cancelKeys = new Set<string>();
    const calls = { enqueued: [] as ImportJobData[], processed: [] as ImportJobData[], cancelledQueued: [] as string[] };
    const deps: ImportServiceDeps = {
        store: {
            create: (...args) => s.store.create(...args),
            fail: (...args) => s.store.fail(...args),
            get: (id) => s.store.get(id),
            cancelQueued: (id) => {
                calls.cancelledQueued.push(id);
                return s.store.cancelQueued(id);
            },
        },
        enqueue: async (data) => {
            calls.enqueued.push(data);
            return redis.up ? data.importId : null;
        },
        queueAvailable: () => redis.up,
        getJob: async (id) => jobs.get(id) ?? null,
        cancelRequested: async (id) => cancelKeys.has(id),
        requestCancel: async (id) => {
            cancelKeys.add(id);
        },
        process: async (data) => {
            calls.processed.push(data);
            return result({ importId: data.importId, total: data.rows.length, processed: data.rows.length });
        },
    };
    return { ...s, redis, jobs, cancelKeys, calls, deps, service: createImportService(deps) };
}

const isStatus = (code: number, apiCode?: string) => (err: unknown) => err instanceof HttpError && err.statusCode === code && (!apiCode || err.code === apiCode);

describe('import service: the ImportRun on start (DAT-04 PR A)', () => {
    it('queued path: the run exists (queued) before the job is enqueued', async () => {
        const h = harness();
        h.deps.enqueue = async (data) => {
            assert.equal(h.row(data.importId)?.status, 'queued', 'run made before enqueue');
            return data.importId;
        };
        const started = await h.service.start('leads', body(), ASHA);
        assert.equal(started.status, 'queued');
        assert.equal(h.row(started.importId).requestedById, ASHA.id);
        assert.equal(h.row(started.importId).total, 3);
    });

    it('inline path (no Redis): the run exists before the rows run; the result comes back', async () => {
        const h = harness();
        h.redis.up = false;
        h.deps.process = async (data) => {
            assert.ok(h.row(data.importId), 'run made before process');
            return result({ importId: data.importId });
        };
        const started = await h.service.start('leads', body(), ASHA);
        assert.equal(started.status, 'completed');
    });

    it('inline throw: the run is failed with the error, and the error goes on', async () => {
        const h = harness();
        h.redis.up = false;
        h.deps.process = async () => {
            throw new Error('Database went away');
        };
        await assert.rejects(h.service.start('leads', body(), ASHA), /Database went away/);
        const [id] = [...h.rows.keys()];
        assert.deepEqual([h.row(id).status, h.row(id).message], ['failed', 'Database went away']);
    });

    it('no Redis and more than 500 rows: 503, the run is failed with the same message, nothing runs', async () => {
        const h = harness();
        h.redis.up = false;
        await assert.rejects(h.service.start('leads', body(501), ASHA), isStatus(503, 'IMPORT_QUEUE_UNAVAILABLE'));
        const [id] = [...h.rows.keys()];
        assert.equal(h.row(id).status, 'failed');
        assert.match(h.row(id).message ?? '', /Background imports are temporarily unavailable/);
        assert.equal(h.calls.processed.length, 0);
    });

    it('an enqueue that timed out but landed: the late job is removed before the 503', async () => {
        const h = harness();
        let landed: FakeJob | undefined;
        h.deps.enqueue = async (data) => {
            landed = fakeJob(data, 'waiting');
            h.jobs.set(data.importId, landed);
            return null; // the add timed out
        };
        await assert.rejects(h.service.start('leads', body(501), ASHA), isStatus(503, 'IMPORT_QUEUE_UNAVAILABLE'));
        assert.equal(landed?.removed, true);
    });

    it('a run write that throws never stops the import', async () => {
        const h = harness();
        h.redis.up = false;
        h.deps.store.create = async () => {
            throw new Error('ImportRun table missing');
        };
        const started = await h.service.start('leads', body(), ASHA);
        assert.equal(started.status, 'completed');
        assert.equal(h.calls.processed.length, 1);
    });
});

describe('import service: status and cancel once the job is gone (DAT-04 PR A)', () => {
    async function withRun(over: Partial<ImportJobData> = {}) {
        const h = harness();
        await h.store.create(runFromJob(job(over)));
        return h;
    }

    it('the owner and a Data admin get the run; anyone else 404; Redis down with nothing to show 503', async () => {
        const h = await withRun();
        await h.store.start('imp-1');
        assert.equal((await h.service.status('imp-1', ASHA)).state, 'active');
        assert.equal((await h.service.status('imp-1', DATA_ADMIN)).state, 'active');
        await assert.rejects(h.service.status('imp-1', NOBODY), isStatus(404));
        h.redis.up = false;
        assert.equal((await h.service.status('imp-1', ASHA)).state, 'active');
        await assert.rejects(h.service.status('imp-1', NOBODY), isStatus(503, 'IMPORT_QUEUE_UNAVAILABLE'));
        await assert.rejects(h.service.status('nope', ASHA), isStatus(503));
    });

    it('a finished run answers with exact counts; a user import is never answered, not even to its admin', async () => {
        const h = await withRun();
        await h.store.start('imp-1');
        await h.store.finish('imp-1', result(), importRunDetails(result()));
        const done = await h.service.status('imp-1', ASHA);
        assert.deepEqual([done.state, done.failedCount, done.skippedCount, done.result?.created], ['completed', 1, 1, 1]);

        await h.store.recordUserBatch({ id: 'u-1', user: { id: HR_DATA.id, username: HR_DATA.username }, rows: 2, created: 2, failed: 0 });
        await assert.rejects(h.service.status('u-1', HR_DATA), isStatus(404));
    });

    it('the owner’s live job answers from BullMQ; someone else’s job falls back to the run', async () => {
        const h = await withRun();
        h.jobs.set('imp-1', fakeJob(job(), 'active'));
        h.cancelKeys.add('imp-1');
        const own = await h.service.status('imp-1', ASHA);
        assert.deepEqual([own.state, own.processed, own.cancelRequested], ['active', 1, true]);
        // The Data admin is not the job's owner: answered from the run (still queued there).
        assert.equal((await h.service.status('imp-1', DATA_ADMIN)).state, 'waiting');
    });

    it('cancel: 503 without Redis; with no job only the owner gets the run back (a Data admin 404)', async () => {
        const h = await withRun();
        h.redis.up = false;
        await assert.rejects(h.service.cancel('imp-1', ASHA), isStatus(503, 'IMPORT_QUEUE_UNAVAILABLE'));
        h.redis.up = true;
        assert.equal((await h.service.cancel('imp-1', ASHA)).state, 'waiting');
        await assert.rejects(h.service.cancel('imp-1', DATA_ADMIN), isStatus(404));
    });

    it('cancel: a queued job is removed and its run cancelled; a running one gets the cancel key', async () => {
        const h = await withRun();
        const queued = fakeJob(job(), 'waiting');
        h.jobs.set('imp-1', queued);
        const cancelled = await h.service.cancel('imp-1', ASHA);
        assert.deepEqual([cancelled.state, queued.removed, h.calls.cancelledQueued, h.row('imp-1').status], ['cancelled', true, ['imp-1'], 'cancelled']);

        await h.store.create(runFromJob(job({ importId: 'imp-2' })));
        h.jobs.set('imp-2', fakeJob(job({ importId: 'imp-2' }), 'active'));
        const running = await h.service.cancel('imp-2', ASHA);
        assert.equal(h.cancelKeys.has('imp-2'), true);
        assert.equal(running.cancelRequested, true);
    });
});

describe('import worker: the ImportRun (DAT-04 PR A)', () => {
    it('makes a missing run from the job data, and marks it failed when the import throws', async () => {
        const s = setup();
        const deps = {
            store: s.store,
            process: async () => {
                assert.equal(s.row('imp-1')?.status, 'queued', 'ensureRun ran first');
                throw new Error('Deadlock');
            },
        };
        await assert.rejects(runImportJob(job(), {}, deps), /Deadlock/);
        assert.deepEqual([s.row('imp-1').status, s.row('imp-1').message], ['failed', 'Deadlock']);
    });

    it('an existing run is kept as is (no second row)', async () => {
        const s = setup();
        await s.store.create(runFromJob(job()));
        const out = await runImportJob(job(), {}, { store: s.store, process: async () => result() });
        assert.equal(out.created, 1);
        assert.equal(s.rows.size, 1);
    });
});
