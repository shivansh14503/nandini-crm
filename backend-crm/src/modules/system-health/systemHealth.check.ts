import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { fromDateOnly } from '../../utils/mappers.js';
import type { SystemHealthReaders } from './systemHealth.queries.js';
import { backupAgeHours, backupLevel, backupTitle, storageTitle } from './systemHealth.rules.js';
import { systemHealthReaders, summarizeStorage } from './systemHealth.service.js';
import { loadHealthWarningSettings, type HealthWarningSettings } from './systemHealth.setting.js';
import { systemHealthWarnings, type RaiseWarningInput } from './systemHealth.warnings.js';

/**
 * The hourly storage and backup check (DAT-07 / DAT-08; docs/system-design.md §3.6a). Every CHECK_MS, first
 * FIRST_CHECK_DELAY_MS after start-up (not at boot, so a restart loop doesn't hammer msdb), one process (Redis lock
 * `syshealth:check`, 55 min; without Redis every process checks and the unique dedupe key absorbs the doubles):
 *   1. reads the database size and upserts today's DbSizeSnapshot (UTC day; the last reading of the day wins), deleting
 *      snapshots older than SNAPSHOT_KEEP_DAYS;
 *   2. with storage warnings on, raises a storage warning at 70% (warning) / 85% (critical) of the size limit in force
 *      (`summarizeStorage` with the setting's `limitGb`: the same limit the Storage tab shows);
 *   3. with backup warnings on, reads msdb and raises a backup warning when the last full backup is older than the
 *      setting's max age (or there is none). History that can't be read (no permission) raises nothing: the page says
 *      why instead.
 * Each part runs on its own (a failing storage read doesn't stop the backup check). Never throws (logs).
 */

export const CHECK_MS = 60 * 60 * 1000;
export const FIRST_CHECK_DELAY_MS = 2 * 60 * 1000;
export const CHECK_LOCK_KEY = 'syshealth:check';
const CHECK_LOCK_SECONDS = 55 * 60;
export const SNAPSHOT_KEEP_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CheckDeps {
    readers: Pick<SystemHealthReaders, 'server' | 'files' | 'auditLogSize' | 'backups'>;
    db: Pick<TransactionClient, 'dbSizeSnapshot'>;
    loadSettings(): Promise<HealthWarningSettings>;
    raise(input: RaiseWarningInput): Promise<unknown>;
    /** True when this process may check now (the Redis lock). */
    claim(): Promise<boolean>;
    now(): Date;
}

export interface CheckResult {
    claimed: boolean;
    snapshot: boolean;
    storageWarning: boolean;
    backupWarning: boolean;
}

const utcDay = (date: Date) => date.toISOString().slice(0, 10);

async function checkStorage(deps: CheckDeps, settings: HealthWarningSettings, now: Date, result: CheckResult): Promise<void> {
    const server = await deps.readers.server();
    const files = await deps.readers.files();
    const summary = summarizeStorage(server, files, settings.storage.limitGb);
    let auditRows = 0;
    try {
        auditRows = (await deps.readers.auditLogSize()).rows;
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Audit log size could not be read for the size snapshot');
    }
    const day = fromDateOnly(utcDay(now));
    const values = {
        dataAllocatedBytes: BigInt(Math.round(summary.data.allocatedBytes)),
        dataUsedBytes: BigInt(Math.round(summary.data.usedBytes)),
        logAllocatedBytes: BigInt(Math.round(summary.log.allocatedBytes)),
        auditRows: BigInt(Math.round(auditRows)),
    };
    await deps.db.dbSizeSnapshot.upsert({ where: { day }, create: { day, ...values }, update: values });
    await deps.db.dbSizeSnapshot.deleteMany({ where: { day: { lt: fromDateOnly(utcDay(new Date(now.getTime() - SNAPSHOT_KEEP_DAYS * DAY_MS))) } } });
    result.snapshot = true;

    if (!settings.storage.enabled || summary.limitBytes === null) return;
    if (summary.level !== 'warning' && summary.level !== 'critical') return;
    await deps.raise({
        kind: 'storage',
        level: summary.level,
        title: storageTitle(summary.data.usedBytes, summary.limitBytes),
        details: {
            percentUsed: summary.percentUsed,
            usedBytes: summary.data.usedBytes,
            allocatedBytes: summary.data.allocatedBytes,
            limitBytes: summary.limitBytes,
            limitSource: summary.limitSource,
            database: server.databaseName,
        },
        storageLimit: { limitBytes: summary.limitBytes, source: summary.limitSource },
    });
    result.storageWarning = true;
}

async function checkBackups(deps: CheckDeps, settings: HealthWarningSettings, now: Date, result: CheckResult): Promise<void> {
    if (!settings.backups.enabled) return;
    const server = await deps.readers.server();
    const history = await deps.readers.backups(server);
    if (!history.available) return;
    const lastFull = history.value.lastFull;
    const { maxAgeHours } = settings.backups;
    if (backupLevel(lastFull?.finishedAt ?? null, now, maxAgeHours) !== 'stale') return;
    const ageHours = backupAgeHours(lastFull?.finishedAt ?? null, now);
    await deps.raise({
        kind: 'backup',
        level: 'stale',
        title: backupTitle(ageHours),
        details: { lastFullFinishedAt: lastFull ? lastFull.finishedAt.toISOString() : null, ageHours, maxAgeHours, database: server.databaseName },
        neverBackedUp: !lastFull,
    });
    result.backupWarning = true;
}

/** One check. Never throws (logs). */
export async function checkOnce(deps: CheckDeps): Promise<CheckResult> {
    const result: CheckResult = { claimed: false, snapshot: false, storageWarning: false, backupWarning: false };
    try {
        if (!(await deps.claim())) return result;
        result.claimed = true;
        const settings = await deps.loadSettings();
        const now = deps.now();
        try {
            await checkStorage(deps, settings, now, result);
        } catch (err) {
            logger.error({ err: (err as Error).message }, 'Storage check failed');
        }
        try {
            await checkBackups(deps, settings, now, result);
        } catch (err) {
            logger.error({ err: (err as Error).message }, 'Backup check failed');
        }
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'System health check failed');
    }
    return result;
}

/** The Redis lock: one process checks per hour. Without Redis every process checks (the dedupe key absorbs it). */
async function claimCheck(): Promise<boolean> {
    if (!isRedisReady()) return true;
    try {
        return (await redis.set(CHECK_LOCK_KEY, randomUUID(), 'EX', CHECK_LOCK_SECONDS, 'NX')) === 'OK';
    } catch {
        return true;
    }
}

const liveDeps: CheckDeps = {
    readers: systemHealthReaders,
    db: prisma,
    loadSettings: loadHealthWarningSettings,
    raise: (input) => systemHealthWarnings.raise(input),
    claim: claimCheck,
    now: () => new Date(),
};

let firstTimer: NodeJS.Timeout | undefined;
let checkTimer: NodeJS.Timeout | undefined;
let checking = false;

async function tick(): Promise<void> {
    if (checking) return;
    checking = true;
    try {
        await checkOnce(liveDeps);
    } finally {
        checking = false;
    }
}

/** In the API and the standalone worker, from start-up: a check after FIRST_CHECK_DELAY_MS, then every CHECK_MS. */
export function startSystemHealthCheck(): void {
    if (firstTimer || checkTimer) return;
    firstTimer = setTimeout(() => {
        firstTimer = undefined;
        void tick();
        checkTimer = setInterval(() => void tick(), CHECK_MS);
        checkTimer.unref();
    }, FIRST_CHECK_DELAY_MS);
    firstTimer.unref();
}

/** At shutdown, before the workers stop. */
export function stopSystemHealthCheck(): void {
    clearTimeout(firstTimer);
    clearInterval(checkTimer);
    firstTimer = undefined;
    checkTimer = undefined;
}
