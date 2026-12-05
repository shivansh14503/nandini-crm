import { logger } from '../../config/logger.js';
import { importQueue, isQueueAvailable } from '../../jobs/queues.js';
import type { ImportResult } from './import.processor.js';
import { resumeStaleUndos } from './importUndo.runner.js';
import { IMPORT_RUN_STALE_MS, importRunDetails, importRunStore, type ImportRunRow, type ImportRunStore } from './importRun.store.js';

/**
 * The interrupted-import sweep (DAT-04, system-design §5): a queued or running ImportRun that has written nothing for
 * IMPORT_RUN_STALE_MS (a running import writes its progress at least every few seconds) and has no live BullMQ job is
 * marked `interrupted`. Imports are not resumed (a retry would create the rows already imported twice): the run stays
 * in Import history with what it got through, and PR D lets an admin undo it.
 *
 * Runs in the API and the standalone worker, now and every minute, Redis or not; the store's writes are conditional on
 * the run still being active and stale, so two processes sweeping at once mark a run once.
 *
 * The same timer resumes "Undo this import" runs nobody works on any more (DAT-04 PR D, `resumeStaleUndos`): unlike
 * imports, undos are resumable (every item is re-checked and idempotent).
 */

const SWEEP_MS = 60_000;
const LIVE_JOB_STATES = new Set(['active', 'waiting', 'delayed', 'prioritized', 'waiting-children', 'paused']);

/** What the sweep knows about a run's job: none (no job), the job's state, or unknown (Redis down or unreadable). */
export type SweepJob = { state: string; result?: ImportResult | null; failedReason?: string } | null | 'unknown';

export interface ImportRunSweepDeps {
    store: Pick<ImportRunStore, 'findStale' | 'markInterrupted' | 'finish' | 'fail'>;
    job(id: string): Promise<SweepJob>;
    now(): Date;
}

/** What the sweep did with each stale run (logged; returned for the tests). */
export type SweepOutcome = 'interrupted' | 'finished' | 'failed' | 'left';

async function readJob(id: string): Promise<SweepJob> {
    if (!isQueueAvailable()) return 'unknown';
    try {
        const job = await importQueue().getJob(id);
        if (!job) return null;
        return { state: await job.getState(), result: (job.returnvalue as ImportResult | null) ?? null, failedReason: job.failedReason || undefined };
    } catch {
        return 'unknown';
    }
}

const defaultDeps: ImportRunSweepDeps = { store: importRunStore, job: readJob, now: () => new Date() };

async function settle(run: ImportRunRow, deps: ImportRunSweepDeps, staleBefore: Date): Promise<SweepOutcome> {
    const job = await deps.job(run.id);
    if (job === 'unknown') {
        // Redis can't say: a run that started and then went silent is dead (a live one writes every few seconds); a
        // queued one may still be waiting in the queue, so it is left for a sweep that can see the queue.
        if (!run.startedAt) return 'left';
        return (await deps.store.markInterrupted(run.id, staleBefore)).count ? 'interrupted' : 'left';
    }
    if (job && LIVE_JOB_STATES.has(job.state)) return 'left';
    // The job ended but its run wasn't told (the write failed or the process stopped right after): copy its outcome.
    if (job?.state === 'completed' && job.result) {
        await deps.store.finish(run.id, job.result, importRunDetails(job.result));
        return 'finished';
    }
    if (job?.state === 'failed') {
        await deps.store.fail(run.id, job.failedReason || 'The import stopped with an error.');
        return 'failed';
    }
    return (await deps.store.markInterrupted(run.id, staleBefore)).count ? 'interrupted' : 'left';
}

/** Stale runs read per page, and most pages per pass (so one pass looks at no more than 200 runs). */
const SWEEP_PAGE = 20;
const SWEEP_MAX_PAGES = 10;

/**
 * One pass: settles the stale runs, oldest first, a page at a time. It pages past the runs it leaves (queued jobs still
 * waiting, queued runs while Redis can't say), so a backlog of those never hides a newer dead run.
 */
export async function sweepImportRuns(deps: ImportRunSweepDeps = defaultDeps): Promise<Map<string, SweepOutcome>> {
    const staleBefore = new Date(deps.now().getTime() - IMPORT_RUN_STALE_MS);
    const outcomes = new Map<string, SweepOutcome>();
    let after: { createdAt: Date; id: string } | undefined;
    for (let page = 0; page < SWEEP_MAX_PAGES; page++) {
        const rows = await deps.store.findStale(staleBefore, SWEEP_PAGE, after);
        for (const run of rows) {
            try {
                outcomes.set(run.id, await settle(run, deps, staleBefore));
            } catch (err) {
                logger.warn({ importId: run.id, err: (err as Error).message }, 'Import run sweep: could not settle a stale run');
            }
        }
        if (rows.length < SWEEP_PAGE) break;
        const last = rows[rows.length - 1];
        after = { createdAt: last.createdAt, id: last.id };
    }
    const settled = [...outcomes].filter(([, outcome]) => outcome !== 'left');
    if (settled.length) logger.info({ runs: Object.fromEntries(settled) }, 'Import run sweep settled stale imports');
    return outcomes;
}

let timer: NodeJS.Timeout | undefined;

const sweepQuietly = () => {
    void sweepImportRuns().catch((err: Error) => logger.warn({ err: err.message }, 'Import run sweep failed'));
    void resumeStaleUndos().catch((err: Error) => logger.warn({ err: err.message }, 'Import undo resume failed'));
};

/** In the API and the standalone worker, from start-up: now and every minute. */
export function startImportRunSweep(): void {
    if (timer) return;
    sweepQuietly();
    timer = setInterval(sweepQuietly, SWEEP_MS);
    timer.unref();
}

/** At shutdown, before the workers stop. */
export function stopImportRunSweep(): void {
    clearInterval(timer);
    timer = undefined;
}
