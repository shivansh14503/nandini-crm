import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { secretBox } from '../../services/secretBox.js';
import { connectorSecretsAad, USAGE_KEEP_DAYS, type HubConnectorKey } from './connector.catalog.js';

/**
 * The hub connectors' saved set-up (Connector rows, INT-07) for code that calls the providers: a snapshot refreshed
 * every 30 s in each API and worker process (a save in this process drops it at once), and the calls / errors / last
 * run of each connector, counted in memory and written once a minute (never one write per provider call).
 */

const SNAPSHOT_TTL_MS = 30_000;
const FLUSH_MS = 60_000;

export interface ConnectorSnapshot {
    /** True when a Connector row exists (the page has taken over from the server environment). */
    saved: boolean;
    enabled: boolean;
    /** Opened secrets; empty when none are saved or they can't be opened (key missing / rotated away). */
    secrets: Record<string, string>;
    /** Why secrets couldn't be opened, for the All integrations health. */
    unreadable: boolean;
}

const EMPTY: ConnectorSnapshot = { saved: false, enabled: true, secrets: {}, unreadable: false };

let snapshot: { byKey: Map<string, ConnectorSnapshot>; at: number } | null = null;
let loading: Promise<void> | null = null;

/** A connector row's sealed secrets, opened. */
export function openSecrets(key: string, row: { secretsEnc: string | null; keyId: string | null }): { secrets: Record<string, string>; unreadable: boolean } {
    if (!row.secretsEnc) return { secrets: {}, unreadable: false };
    if (!secretBox.ready() || !secretBox.hasKey(row.keyId)) return { secrets: {}, unreadable: true };
    try {
        const parsed = JSON.parse(secretBox.open(row.secretsEnc, connectorSecretsAad(key))) as Record<string, unknown>;
        const secrets: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string' && v) secrets[k] = v;
        return { secrets, unreadable: false };
    } catch {
        return { secrets: {}, unreadable: true };
    }
}

export async function loadConnectors(): Promise<void> {
    loading ??= (async () => {
        try {
            const rows = await prisma.connector.findMany({ select: { key: true, enabled: true, secretsEnc: true, keyId: true } });
            const byKey = new Map<string, ConnectorSnapshot>();
            for (const row of rows) byKey.set(row.key, { saved: true, enabled: row.enabled, ...openSecrets(row.key, row) });
            snapshot = { byKey, at: Date.now() };
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Could not read the connector settings');
        } finally {
            loading = null;
        }
    })();
    return loading;
}

/** The connector's set-up as last loaded (synchronous: provider calls read it on every request). */
export function connectorSnapshot(key: HubConnectorKey): ConnectorSnapshot {
    if (!snapshot || Date.now() - snapshot.at >= SNAPSHOT_TTL_MS) void loadConnectors();
    return snapshot?.byKey.get(key) ?? EMPTY;
}

/** Drops the snapshot and reloads it (a save in this process). */
export async function reloadConnectors(): Promise<void> {
    snapshot = null;
    await loadConnectors();
}

/** Tests: use these rows. */
export function setConnectorsForTests(rows: Record<string, Partial<ConnectorSnapshot>> | null): void {
    snapshot = rows ? { byKey: new Map(Object.entries(rows).map(([k, v]) => [k, { ...EMPTY, saved: true, ...v }])), at: Number.MAX_SAFE_INTEGER / 2 } : null;
}

// ── Usage and last run ────────────────────────────────────────────────────────────────────────────────────────

interface Pending {
    calls: number;
    errors: number;
    lastRunAt: Date | null;
    lastOkAt: Date | null;
    lastErrorAt: Date | null;
    lastError: string | null;
}

const pending = new Map<string, Map<string, Pending>>();

const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/**
 * Counts one provider call. `error` is a fixed code plus short provider text, never a secret (the caller masks it).
 * Written by the next flush.
 */
export function recordConnectorCall(key: HubConnectorKey, outcome: { ok: true } | { ok: false; error: string }, at: Date = new Date()): void {
    const days = pending.get(key) ?? new Map<string, Pending>();
    pending.set(key, days);
    const day = dayOf(at);
    const p = days.get(day) ?? { calls: 0, errors: 0, lastRunAt: null, lastOkAt: null, lastErrorAt: null, lastError: null };
    p.calls += 1;
    p.lastRunAt = at;
    if (outcome.ok) p.lastOkAt = at;
    else {
        p.errors += 1;
        p.lastErrorAt = at;
        p.lastError = outcome.error.slice(0, 300);
    }
    days.set(day, p);
}

/** Pending counts (tests). */
export const pendingConnectorCalls = (): ReadonlyMap<string, ReadonlyMap<string, Pending>> => pending;

/** Writes the counted calls: one upsert per connector and day, then the connector's last run / ok / error. */
export async function flushConnectorCalls(): Promise<void> {
    if (pending.size === 0) return;
    const batch = [...pending.entries()];
    pending.clear();
    for (const [key, days] of batch) {
        try {
            let last: Omit<Pending, 'calls' | 'errors'> = { lastRunAt: null, lastOkAt: null, lastErrorAt: null, lastError: null };
            for (const [day, p] of days) {
                const date = new Date(`${day}T00:00:00Z`);
                await prisma.connectorUsage.upsert({
                    where: { connector_day: { connector: key, day: date } },
                    create: { connector: key, day: date, calls: p.calls, errors: p.errors },
                    update: { calls: { increment: p.calls }, errors: { increment: p.errors } },
                });
                const later = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b);
                last = {
                    lastRunAt: later(last.lastRunAt, p.lastRunAt),
                    lastOkAt: later(last.lastOkAt, p.lastOkAt),
                    lastErrorAt: later(last.lastErrorAt, p.lastErrorAt),
                    lastError: p.lastErrorAt && p.lastErrorAt === later(last.lastErrorAt, p.lastErrorAt) ? p.lastError : last.lastError,
                };
            }
            const data = {
                ...(last.lastRunAt ? { lastRunAt: last.lastRunAt } : {}),
                ...(last.lastOkAt ? { lastOkAt: last.lastOkAt } : {}),
                ...(last.lastErrorAt ? { lastErrorAt: last.lastErrorAt, lastError: last.lastError } : {}),
            };
            // A server-key connector has no row yet: the row only holds run facts then (no secrets, enabled as before).
            await prisma.connector.upsert({ where: { key }, create: { key, ...data }, update: data });
        } catch (err) {
            logger.warn({ err: (err as Error).message, connector: key }, 'Could not write connector usage');
        }
    }
}

/** Nightly: drops usage rows past USAGE_KEEP_DAYS. */
export async function purgeConnectorUsage(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(`${dayOf(new Date(now.getTime() - USAGE_KEEP_DAYS * 86_400_000))}T00:00:00Z`);
    const { count } = await prisma.connectorUsage.deleteMany({ where: { day: { lt: cutoff } } });
    return count;
}

let refreshTimer: NodeJS.Timeout | undefined;
let flushTimer: NodeJS.Timeout | undefined;

/** Loads the snapshot at start-up, keeps it fresh and flushes the call counts (API and worker processes). */
export function startConnectorRefresh(): void {
    void loadConnectors();
    refreshTimer ??= setInterval(() => void loadConnectors(), SNAPSHOT_TTL_MS);
    refreshTimer.unref();
    flushTimer ??= setInterval(() => void flushConnectorCalls(), FLUSH_MS);
    flushTimer.unref();
}

export async function stopConnectorRefresh(): Promise<void> {
    if (refreshTimer) clearInterval(refreshTimer);
    if (flushTimer) clearInterval(flushTimer);
    refreshTimer = flushTimer = undefined;
    await flushConnectorCalls();
}
