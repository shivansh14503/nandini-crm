import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { HISTORY_DAYS, MAX_WINDOW_MS, MIN_CALL_GAP_MS, fetchEnquiries, parseQueryTime, type IndiamartCallResult, type IndiamartEnquiry } from './indiamart.client.js';
import { INDIAMART, MAX_ATTEMPTS, handleEnquiry, loadIntakeContext, writeItem, type IntakeContext } from './indiamart.intake.js';
import { mapEnquiry } from './indiamart.mapper.js';
import { readIndiamartSettings, type IndiamartSettings } from './indiamart.settings.js';
import { openSecrets, recordConnectorCall } from './connector.store.js';

/**
 * IndiaMART pulls (INT-01, Jira CRM-282). Every call to IndiaMART is a ConnectorRun row, claimed under one application
 * lock, so the API and worker processes together keep IndiaMART's limits: one call at a time and at least 5 minutes
 * (plus a margin) between calls with the key, key tests included.
 *
 * - Window: from the end of the last pull that worked, less a 5-minute overlap (enquiries IndiaMART files late), to now;
 *   at most 7 days a call, never past IndiaMART's 365 days. The first pull takes the last 24 hours. After downtime the
 *   pulls run every 5 minutes, 7 days at a time, until they reach now ("catching up"); then every `pullMinutes`.
 * - A failed call (wrong key, IndiaMART down) doesn't move the window: the next pull asks again.
 * - Enquiries are handled oldest first (indiamart.intake.ts). One that fails is kept with its payload and retried by the
 *   next pulls (MAX_ATTEMPTS in all); one already handled is passed over.
 * - A run a stopped server left `running` is marked `interrupted` after STALE_RUN_MS.
 */

/** How often each process checks whether a pull is due. */
export const TICK_MS = 60_000;
/** Margin on IndiaMART's 5-minute gap (clocks, the call's own time). */
export const CALL_GAP_MS = MIN_CALL_GAP_MS + 20_000;
export const OVERLAP_MS = 5 * 60_000;
export const FIRST_PULL_MS = 24 * 60 * 60_000;
export const STALE_RUN_MS = 15 * 60_000;
/** A window this far short of now means the pulls are catching up. */
const CAUGHT_UP_MS = 60_000;
/** One day short of IndiaMART's 365, so a window never starts outside it. */
const HISTORY_MS = (HISTORY_DAYS - 1) * 24 * 60 * 60_000;
/** Failed enquiries from older pulls retried per run. */
const RETRIES_PER_RUN = 50;
/** The run's counts are written every this many enquiries (the run log shows progress). */
const PROGRESS_EVERY = 20;
export const RUN_KEEP_DAYS = 90;
export const ITEM_KEEP_DAYS = 400;
const DAY_MS = 24 * 60 * 60_000;
const LOCK = `connector:${INDIAMART}:run`;

export type RunTrigger = 'schedule' | 'manual' | 'test';

// ── Planning (pure) ───────────────────────────────────────────────────────────────────────────────────────────

export interface PullWindow {
    start: Date;
    end: Date;
    /** The window stops short of now: the next pull follows after the 5-minute gap. */
    behind: boolean;
}

/** The window of the next pull, from the end of the last one that worked. */
export function planWindow(lastOkEnd: Date | null, now: Date): PullWindow {
    const floor = now.getTime() - HISTORY_MS;
    const from = lastOkEnd ? lastOkEnd.getTime() - OVERLAP_MS : now.getTime() - FIRST_PULL_MS;
    const start = Math.min(Math.max(from, floor), now.getTime());
    const end = Math.min(now.getTime(), start + MAX_WINDOW_MS - 60_000);
    return { start: new Date(start), end: new Date(end), behind: now.getTime() - end > CAUGHT_UP_MS };
}

export interface RunHistory {
    /** Start of the latest call of any kind (tests too). */
    lastCallAt: Date | null;
    /** The latest pull (schedule or manual): its start and window. */
    lastPull: { startedAt: Date; windowEnd: Date; status: string } | null;
    /** Window end of the latest pull that worked. */
    lastOkEnd: Date | null;
}

/** Earliest a call may start (IndiaMART's gap). */
export const callAllowedAt = (h: RunHistory): Date | null => (h.lastCallAt ? new Date(h.lastCallAt.getTime() + CALL_GAP_MS) : null);

/** When the schedule pulls next: after `pullMinutes`, or after the gap while catching up; never inside the gap. */
export function nextScheduledAt(h: RunHistory, settings: IndiamartSettings): Date | null {
    const allowed = callAllowedAt(h)?.getTime() ?? 0;
    if (!h.lastPull) return allowed ? new Date(allowed) : null;
    const catchingUp = h.lastPull.status === 'ok' && h.lastPull.startedAt.getTime() - h.lastPull.windowEnd.getTime() > CAUGHT_UP_MS;
    const wanted = h.lastPull.startedAt.getTime() + (catchingUp ? CALL_GAP_MS : settings.pullMinutes * 60_000);
    return new Date(Math.max(allowed, wanted));
}

/** True while the last pull that worked stopped short of when it ran. */
export const isBehind = (h: RunHistory): boolean => Boolean(h.lastPull && h.lastPull.status === 'ok' && h.lastPull.startedAt.getTime() - h.lastPull.windowEnd.getTime() > CAUGHT_UP_MS);

// ── State ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface IndiamartState {
    saved: boolean;
    enabled: boolean;
    apiKey: string | null;
    unreadable: boolean;
    settings: IndiamartSettings;
}

export async function loadIndiamartState(db: Pick<TransactionClient, 'connector'> = prisma): Promise<IndiamartState> {
    const row = await db.connector.findUnique({ where: { key: INDIAMART }, select: { enabled: true, secretsEnc: true, keyId: true, settingsJson: true } });
    const opened = row ? openSecrets(INDIAMART, row) : { secrets: {}, unreadable: false };
    return {
        saved: Boolean(row),
        enabled: row?.enabled ?? false,
        apiKey: opened.secrets.apiKey ?? null,
        unreadable: opened.unreadable,
        settings: readIndiamartSettings(row?.settingsJson),
    };
}

export async function runHistory(db: Pick<TransactionClient, 'connectorRun'> = prisma): Promise<RunHistory> {
    const [lastCall, lastPull, lastOk] = await Promise.all([
        db.connectorRun.findFirst({ where: { connector: INDIAMART }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
        db.connectorRun.findFirst({
            where: { connector: INDIAMART, trigger: { not: 'test' }, status: { not: 'running' } },
            orderBy: { startedAt: 'desc' },
            select: { startedAt: true, windowEnd: true, status: true },
        }),
        db.connectorRun.findFirst({ where: { connector: INDIAMART, trigger: { not: 'test' }, status: 'ok' }, orderBy: { windowEnd: 'desc' }, select: { windowEnd: true } }),
    ]);
    return { lastCallAt: lastCall?.startedAt ?? null, lastPull: lastPull ?? null, lastOkEnd: lastOk?.windowEnd ?? null };
}

// ── Claiming a call ───────────────────────────────────────────────────────────────────────────────────────────

export type Claim = { ok: true; runId: string; window: PullWindow } | { ok: false; reason: 'busy' | 'too_soon' | 'not_due'; retryAt: Date | null };

/**
 * Starts a run if IndiaMART may be called now: nothing running, the gap since the last call kept, and (schedule) the
 * pull due. Runs a stopped server left `running` are closed first.
 */
export async function claimRun(trigger: RunTrigger, triggeredBy: string | null, settings: IndiamartSettings, now: Date = new Date()): Promise<Claim> {
    return runInTransaction(async (tx) => {
        await acquireLocks(tx, [LOCK]);
        await tx.connectorRun.updateMany({
            where: { connector: INDIAMART, status: 'running', startedAt: { lt: new Date(now.getTime() - STALE_RUN_MS) } },
            data: { status: 'interrupted', finishedAt: now, error: 'interrupted: the server stopped during this pull. The next pull asks for the same enquiries again.' },
        });
        const running = await tx.connectorRun.findFirst({ where: { connector: INDIAMART, status: 'running' }, select: { startedAt: true } });
        if (running) return { ok: false, reason: 'busy', retryAt: null };
        const history = await runHistory(tx);
        const allowed = callAllowedAt(history);
        if (allowed && allowed > now) return { ok: false, reason: 'too_soon', retryAt: allowed };
        if (trigger === 'schedule') {
            const due = nextScheduledAt(history, settings);
            if (due && due > now) return { ok: false, reason: 'not_due', retryAt: due };
        }
        const window = trigger === 'test' ? { start: new Date(now.getTime() - 10 * 60_000), end: now, behind: false } : planWindow(history.lastOkEnd, now);
        const run = await tx.connectorRun.create({
            data: { connector: INDIAMART, trigger, triggeredBy, status: 'running', windowStart: window.start, windowEnd: window.end, startedAt: now },
            select: { id: true },
        });
        return { ok: true, runId: run.id, window };
    });
}

// ── A pull ────────────────────────────────────────────────────────────────────────────────────────────────────

interface Counts {
    fetched: number;
    created: number;
    linked: number;
    skipped: number;
    failed: number;
}

const shortError = (err: unknown): string => {
    const message = err instanceof Error ? err.message : String(err);
    return (/^[a-z_]+: /.test(message) ? message : `error: ${message}`).replace(/\s+/g, ' ').slice(0, 300);
};

const isUniqueViolation = (err: unknown): boolean => (err as { code?: string } | null)?.code === 'P2002';

async function finishRun(runId: string, data: Partial<Counts> & { status?: string; error?: string | null }): Promise<void> {
    // A run marked interrupted meanwhile (another process judged it stale) keeps that status.
    await prisma.connectorRun.updateMany({ where: { id: runId, status: 'running' }, data: { ...data, finishedAt: data.status ? new Date() : undefined } });
}

/** One enquiry, counted. A failure is kept with the enquiry for the next pulls (never thrown). */
async function takeEnquiry(enquiry: IndiamartEnquiry, ctx: IntakeContext, runId: string, counts: Counts): Promise<void> {
    const existing = await prisma.connectorItem.findUnique({
        where: { connector_externalId: { connector: INDIAMART, externalId: enquiry.UNIQUE_QUERY_ID } },
        select: { id: true, attempts: true, outcome: true },
    });
    if (existing && (existing.outcome !== 'failed' || existing.attempts >= MAX_ATTEMPTS)) return;
    try {
        const result = await handleEnquiry(enquiry, ctx, runId, existing);
        counts[result.outcome] += 1;
    } catch (err) {
        // Handled by an overlapping pull a moment ago.
        if (isUniqueViolation(err)) return;
        counts.failed += 1;
        const mapped = mapEnquiry(enquiry, ctx.settings.productMap, ctx.activeCategories);
        const outcome = { outcome: 'failed' as const, recordModule: null, recordId: null, error: shortError(err) };
        await writeItem(prisma, existing, { runId, mapped, outcome, payloadJson: JSON.stringify(enquiry) }).catch((writeErr: unknown) => {
            if (!isUniqueViolation(writeErr)) logger.warn({ err: (writeErr as Error).message }, 'IndiaMART: could not record a failed enquiry');
        });
    }
}

/** The owner leads fall back to must be an active user; without auto-assignment there must be one. */
async function ownerProblem(settings: IndiamartSettings, autoAssign: boolean): Promise<string | null> {
    if (!settings.owner) return autoAssign ? null : 'no_owner: pick who gets IndiaMART leads on the IndiaMART card (or switch auto-assignment on). The next pull asks again.';
    const user = await prisma.user.findFirst({ where: { username: settings.owner, isActive: true, isGroupUser: false }, select: { username: true } });
    return user ? null : `no_owner: ${settings.owner} is no longer an active user. Pick who gets IndiaMART leads on the IndiaMART card.`;
}

const byReceived = (a: IndiamartEnquiry, b: IndiamartEnquiry): number => (parseQueryTime(a.QUERY_TIME)?.getTime() ?? 0) - (parseQueryTime(b.QUERY_TIME)?.getTime() ?? 0);

export interface PullDeps {
    fetch(apiKey: string, start: Date, end: Date): Promise<IndiamartCallResult>;
    now(): Date;
}

const liveDeps: PullDeps = { fetch: (apiKey, start, end) => fetchEnquiries(apiKey, start, end), now: () => new Date() };

/** Runs a claimed pull to the end. Never throws (the run row carries the outcome). */
export async function executePull(runId: string, window: PullWindow, state: IndiamartState, deps: PullDeps = liveDeps): Promise<void> {
    const counts: Counts = { fetched: 0, created: 0, linked: 0, skipped: 0, failed: 0 };
    try {
        if (!state.apiKey) return await finishRun(runId, { status: 'failed', error: 'no_key: save the Pull API key on the IndiaMART card.' });
        const ctx = await loadIntakeContext(state.settings, deps.now());
        const problem = await ownerProblem(state.settings, ctx.autoAssign);
        if (problem) return await finishRun(runId, { status: 'failed', error: problem });

        const result = await deps.fetch(state.apiKey, window.start, window.end);
        recordConnectorCall(INDIAMART, result.ok ? { ok: true } : { ok: false, error: `${result.code}: ${result.message}` });
        if (!result.ok) return await finishRun(runId, { status: 'failed', error: `${result.code}: ${result.message}`.slice(0, 300) });

        const enquiries = [...result.enquiries].sort(byReceived);
        counts.fetched = enquiries.length;
        let done = 0;
        for (const enquiry of enquiries) {
            await takeEnquiry(enquiry, ctx, runId, counts);
            done += 1;
            if (done % PROGRESS_EVERY === 0) await finishRun(runId, counts);
        }
        // Enquiries that failed in earlier pulls (outside this window).
        const seen = new Set(enquiries.map((e) => e.UNIQUE_QUERY_ID));
        const retries = await prisma.connectorItem.findMany({
            where: { connector: INDIAMART, outcome: 'failed', attempts: { lt: MAX_ATTEMPTS }, payloadJson: { not: null }, runId: { not: runId } },
            orderBy: { receivedAt: 'asc' },
            take: RETRIES_PER_RUN,
            select: { externalId: true, payloadJson: true },
        });
        for (const item of retries) {
            if (seen.has(item.externalId) || !item.payloadJson) continue;
            try {
                await takeEnquiry(JSON.parse(item.payloadJson) as IndiamartEnquiry, ctx, runId, counts);
            } catch {
                // An unreadable payload stays failed.
            }
        }
        await finishRun(runId, { ...counts, status: 'ok', error: counts.failed ? `${counts.failed} ${counts.failed === 1 ? 'enquiry' : 'enquiries'} could not be added. The next pulls try again.` : null });
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'IndiaMART pull failed');
        await finishRun(runId, { ...counts, status: 'failed', error: shortError(err) }).catch(() => undefined);
    }
}

// ── Schedule, Pull now, key test ──────────────────────────────────────────────────────────────────────────────

let timer: NodeJS.Timeout | undefined;
let ticking = false;

/** One schedule check (each process, every TICK_MS). Never throws. */
export async function pullTick(deps: PullDeps = liveDeps): Promise<void> {
    if (ticking) return;
    ticking = true;
    try {
        const state = await loadIndiamartState();
        if (!state.enabled || !state.apiKey) return;
        const claim = await claimRun('schedule', null, state.settings, deps.now());
        if (claim.ok) await executePull(claim.runId, claim.window, state, deps);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'IndiaMART schedule check failed');
    } finally {
        ticking = false;
    }
}

/** In the API and the standalone worker: checks every minute whether a pull is due. */
export function startIndiamartPulls(): void {
    timer ??= setInterval(() => void pullTick(), TICK_MS);
    timer.unref();
}

export function stopIndiamartPulls(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
}

const minutesUntil = (at: Date | null, now: Date): number => Math.max(1, Math.ceil(((at?.getTime() ?? now.getTime()) - now.getTime()) / 60_000));

function refusal(claim: Extract<Claim, { ok: false }>, now: Date): HttpError {
    if (claim.reason === 'busy') return new HttpError('A pull is running now. Its results show in the run log when it finishes.', 409, { code: 'INDIAMART_BUSY' });
    const minutes = minutesUntil(claim.retryAt, now);
    return new HttpError(`IndiaMART allows one call every 5 minutes. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`, 409, { code: 'INDIAMART_TOO_SOON' });
}

/** "Pull now": starts a pull in the background and returns its run id (the run log follows it). */
export async function pullNow(username: string, now: Date = new Date()): Promise<string> {
    const state = await loadIndiamartState();
    if (state.unreadable) throw new HttpError('The saved key can’t be opened (the encryption key changed). Save the key again.', 409, { code: 'CONNECTOR_NOT_CONFIGURED' });
    if (!state.apiKey) throw new HttpError('Save the Pull API key first.', 409, { code: 'CONNECTOR_NOT_CONFIGURED' });
    if (!state.enabled) throw new HttpError('IndiaMART is switched off. Switch it on to pull.', 409, { code: 'CONNECTOR_OFF' });
    const claim = await claimRun('manual', username, state.settings, now);
    if (!claim.ok) throw refusal(claim, now);
    void executePull(claim.runId, claim.window, state);
    return claim.runId;
}

export interface KeyTestResult {
    ok: boolean;
    code: string;
    message: string;
    testedAt: string;
}

/** Tests a typed key, or the saved one: one call for the last 10 minutes; nothing is added. Recorded as a test run. */
export async function testIndiamartKey(typedKey: string | undefined, username: string, deps: PullDeps = liveDeps): Promise<KeyTestResult> {
    const state = await loadIndiamartState();
    const apiKey = typedKey ?? state.apiKey;
    if (!apiKey) throw new HttpError('There is no key to test. Type one in first.', 409, { code: 'CONNECTOR_NOT_CONFIGURED' });
    const now = deps.now();
    const claim = await claimRun('test', username, state.settings, now);
    if (!claim.ok) throw refusal(claim, now);
    const result = await deps.fetch(apiKey, claim.window.start, claim.window.end);
    if (!typedKey) recordConnectorCall(INDIAMART, result.ok ? { ok: true } : { ok: false, error: `${result.code}: ${result.message}` });
    await finishRun(claim.runId, result.ok ? { status: 'ok', fetched: result.enquiries.length } : { status: 'failed', error: `${result.code}: ${result.message}`.slice(0, 300) });
    const message = result.ok ? `The key works. IndiaMART sent ${result.enquiries.length} ${result.enquiries.length === 1 ? 'enquiry' : 'enquiries'} from the last 10 minutes (not added by a test).` : result.message;
    return { ok: result.ok, code: result.ok ? 'ok' : result.code, message, testedAt: now.toISOString() };
}

/** Nightly: runs past RUN_KEEP_DAYS (and their items' links) and items past ITEM_KEEP_DAYS. */
export async function purgeIndiamartHistory(now: Date = new Date()): Promise<number> {
    const itemCutoff = new Date(now.getTime() - ITEM_KEEP_DAYS * DAY_MS);
    const runCutoff = new Date(now.getTime() - RUN_KEEP_DAYS * DAY_MS);
    const items = await prisma.connectorItem.deleteMany({ where: { connector: INDIAMART, updatedAt: { lt: itemCutoff } } });
    // A run still holding items (an enquiry kept for its query id) stays until they go.
    const runs = await prisma.connectorRun.deleteMany({ where: { connector: INDIAMART, startedAt: { lt: runCutoff }, status: { not: 'running' }, items: { none: {} } } });
    return items.count + runs.count;
}
