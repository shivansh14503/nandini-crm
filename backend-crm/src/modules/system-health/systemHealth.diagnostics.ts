import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { getMailConfig, invalidateMailConfig, readinessOf } from '../email/email.settings.js';
import { readWorkers } from '../jobs/jobs.heartbeat.js';
import { refreshJobSchedules } from '../jobs/jobSchedules.apply.js';
import { pushKeys } from '../push/push.keys.js';
import { jobSchedules } from '../jobs/jobSchedules.setting.js';
import { jobsService } from '../jobs/jobs.service.js';
import { getPdfRenderer } from '../pdf/renderer/puppeteerRenderer.js';
import {
    isMigrationName,
    migrationsOf,
    readinessChecks,
    redactConfig,
    type MigrationRow,
    type MigrationsDto,
    type ReadinessCheckDto,
    type ServiceCheckDto,
} from './systemHealth.diagnosticRules.js';
import { clamd } from '../../services/virusScanner.js';

/** Virus definitions older than this many days are flagged (freshclam normally updates them several times a day). */
const SCANNER_DEFINITIONS_MAX_AGE_DAYS = 3;
import { systemHealthReaders, systemHealthService } from './systemHealth.service.js';

/**
 * Admin › System Health › Diagnostics (admin plan SYS-03, Jira CRM-337): the status of each service the CRM runs on,
 * versions and database migrations, readiness checks, Clear caches and the diagnostic bundle. Every check has its own
 * timeout and never throws, so one dead service never hides the others.
 */

export interface DiagnosticsDto {
    checkedAt: string;
    services: ServiceCheckDto[];
    versions: { label: string; value: string }[];
    migrations: MigrationsDto;
    readiness: ReadinessCheckDto[];
}

/** Longest a single check may take (the first PDF check starts Chrome, which can take a few seconds). */
const CHECK_TIMEOUT_MS = 8_000;
const PDF_TIMEOUT_MS = 20_000;
/** Redis keys Clear caches drops: every read-through cache (lookups, form configs, search, dashboards, settings…). */
const CACHE_PATTERN = 'cache:*';
/** Emails failed in this window make the mail line a warning. */
const MAIL_FAILED_WINDOW_MS = 24 * 60 * 60 * 1000;

function timeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([
        promise,
        new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${what} did not answer within ${Math.round(ms / 1000)} s`)), ms);
        }),
    ]).finally(() => clearTimeout(timer));
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Runs a check, timing it; a thrown error becomes an `error` line. */
async function timed(key: ServiceCheckDto['key'], label: string, run: () => Promise<Omit<ServiceCheckDto, 'key' | 'label' | 'ms'>>, ms = CHECK_TIMEOUT_MS): Promise<ServiceCheckDto> {
    const started = Date.now();
    try {
        const result = await timeout(run(), ms, label);
        return { key, label, ...result, ms: Date.now() - started };
    } catch (err) {
        return { key, label, status: 'error', summary: 'Not working', detail: messageOf(err), ms: Date.now() - started };
    }
}

const formatUptime = (seconds: number) => {
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return days > 0 ? `${days} d ${hours} h` : hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
};

/** `redis_version:7.2.4` → `7.2.4` from an INFO reply. */
const infoValue = (info: string, field: string) => new RegExp(`^${field}:(.*)$`, 'm').exec(info)?.[1]?.trim() ?? null;

let appVersion: string | null = null;
async function readAppVersion(): Promise<string> {
    if (appVersion) return appVersion;
    try {
        const pkg = JSON.parse(await readFile(path.resolve('package.json'), 'utf8')) as { version?: string };
        appVersion = pkg.version ?? 'unknown';
    } catch {
        appVersion = 'unknown';
    }
    return appVersion;
}

async function readMigrations(): Promise<MigrationsDto> {
    const rows = await prisma.$queryRaw<{ name: string; finishedAt: Date | null; rolledBackAt: Date | null }[]>(
        Prisma.sql`SELECT [migration_name] AS [name], [finished_at] AS [finishedAt], [rolled_back_at] AS [rolledBackAt] FROM [_prisma_migrations]`,
    );
    let folder: string[] | null = null;
    try {
        folder = (await readdir(path.resolve('prisma', 'migrations'), { withFileTypes: true })).filter((e) => e.isDirectory() && isMigrationName(e.name)).map((e) => e.name);
    } catch {
        folder = null;
    }
    return migrationsOf(rows satisfies MigrationRow[], folder);
}

const NO_MIGRATIONS: MigrationsDto = { applied: 0, latest: null, pending: [], failed: [], folderRead: false };

export const diagnosticsService = {
    async diagnostics(): Promise<DiagnosticsDto> {
        const checkedAt = new Date();
        let serverVersion = '';
        let redisVersion = '';
        let pdfVersion = '';
        let liveWorkers = 0;
        let scannerOk = false;
        let mailState: { ready: boolean; reason: string | null } = { ready: false, reason: null };

        const services = await Promise.all([
            timed('api', 'API server', async () => {
                const rssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
                return {
                    status: 'ok',
                    summary: `Up ${formatUptime(process.uptime())}`,
                    detail: `${os.hostname()}, process ${process.pid}, ${rssMb} MB memory, workers ${ENV.RUN_WORKERS ? 'in this process' : 'in a separate process'}`,
                };
            }),
            timed('database', 'Database (SQL Server)', async () => {
                await prisma.$queryRaw`SELECT 1 AS [ok]`;
                const server = await systemHealthReaders.server();
                serverVersion = `${server.productVersion} (${server.edition})`;
                return { status: 'ok', summary: 'Connected', detail: `${server.databaseName} on SQL Server ${serverVersion}` };
            }),
            timed('redis', 'Redis', async () => {
                if (!isRedisReady()) return { status: 'error', summary: 'Not connected', detail: 'Background jobs run inline and caches are off until Redis is back.' };
                await redis.ping();
                const info = await redis.info();
                redisVersion = infoValue(info, 'redis_version') ?? '';
                return { status: 'ok', summary: 'Connected', detail: `Redis ${redisVersion}, ${infoValue(info, 'used_memory_human') ?? '?'} used` };
            }),
            timed(
                'pdf',
                'PDF browser (Chromium)',
                async () => {
                    const { browser } = await getPdfRenderer().check();
                    pdfVersion = browser;
                    return { status: 'ok', summary: 'Starts', detail: browser };
                },
                PDF_TIMEOUT_MS,
            ),
            timed('mail', 'Outgoing email', async () => {
                const readiness = readinessOf(await getMailConfig());
                mailState = readiness.ready ? { ready: true, reason: null } : { ready: false, reason: readiness.reason };
                if (!readiness.ready) return { status: 'warning', summary: 'Not set up', detail: readiness.reason };
                const failed = await prisma.emailLog.count({ where: { status: 'failed', lastAttemptAt: { gte: new Date(checkedAt.getTime() - MAIL_FAILED_WINDOW_MS) } } });
                const via = readiness.provider === 'gmail' ? 'Google Workspace' : 'SMTP';
                return failed > 0
                    ? { status: 'warning', summary: `${failed} email(s) failed in the last 24 hours`, detail: `Sends through ${via} as ${readiness.fromEmail}. See Admin › Email › Email Queue.` }
                    : { status: 'ok', summary: 'Sending', detail: `Through ${via} as ${readiness.fromEmail}` };
            }),
            timed('virusScanner', 'Virus scanner (ClamAV)', async () => {
                const { HOST, PORT, TIMEOUT_MS } = ENV.VIRUS_SCAN;
                if (!HOST) return { status: 'warning', summary: 'Off', detail: 'CLAMAV_HOST is not set: uploads are not scanned for viruses.' };
                const version = await clamd.version({ host: HOST, port: PORT, timeoutMs: Math.min(TIMEOUT_MS, CHECK_TIMEOUT_MS) });
                scannerOk = true;
                const ageDays = version.definitionsDate ? Math.floor((checkedAt.getTime() - version.definitionsDate.getTime()) / 86_400_000) : null;
                const detail = `${version.engine}${version.definitions ? `, definitions ${version.definitions}` : ''}${ageDays !== null ? ` (${ageDays === 0 ? 'today' : `${ageDays} day(s) old`})` : ''}`;
                return ageDays !== null && ageDays > SCANNER_DEFINITIONS_MAX_AGE_DAYS
                    ? { status: 'warning', summary: 'Definitions out of date', detail: `${detail}. Check that freshclam (the definitions updater) is running.` }
                    : { status: 'ok', summary: 'Scanning', detail };
            }),
            timed('workers', 'Background workers', async () => {
                if (!isRedisReady()) return { status: 'warning', summary: 'Unknown', detail: 'Workers check in through Redis, which is not connected.' };
                const workers = await readWorkers();
                liveWorkers = workers.filter((w) => w.live).length;
                return liveWorkers > 0
                    ? { status: 'ok', summary: `${liveWorkers} running`, detail: workers.filter((w) => w.live).map((w) => `${w.host} (process ${w.pid})`).join(', ') }
                    : { status: 'error', summary: 'None running', detail: 'Reminders, emails and imports wait in their queues. Run `npm run worker` or start the API with RUN_WORKERS=true.' };
            }),
        ]);

        const [migrations, backups] = await Promise.all([
            timeout(readMigrations(), CHECK_TIMEOUT_MS, 'Migrations').catch((err: unknown) => {
                logger.warn({ err: messageOf(err) }, 'Diagnostics could not read the applied migrations');
                return NO_MIGRATIONS;
            }),
            timeout(systemHealthService.backups(), CHECK_TIMEOUT_MS, 'Backups')
                .then((b) => b.level)
                .catch(() => 'unknown' as const),
        ]);

        const versions = [
            { label: 'Nandini CRM', value: await readAppVersion() },
            { label: 'Node.js', value: process.version },
            { label: 'Prisma', value: Prisma.prismaVersion.client },
            { label: 'SQL Server', value: serverVersion || 'Not reachable' },
            { label: 'Redis', value: redisVersion || 'Not reachable' },
            { label: 'PDF browser', value: pdfVersion || 'Not started' },
            { label: 'Environment', value: process.env.NODE_ENV ?? 'development' },
            { label: 'Business time zone', value: ENV.BUSINESS_TIMEZONE },
        ];

        const scanCount = (statuses: (string | null)[]) =>
            Promise.all([
                prisma.recordFile.count({ where: { scanStatus: { in: statuses.filter((s): s is string => s !== null) } } }),
                prisma.userPhoto.count({ where: { scanStatus: { in: statuses.filter((s): s is string => s !== null) } } }),
                prisma.pdfAsset.count({ where: { scanStatus: { in: statuses.filter((s): s is string => s !== null) } } }),
                ...(statuses.includes(null)
                    ? [prisma.recordFile.count({ where: { scanStatus: null } }), prisma.userPhoto.count({ where: { scanStatus: null } }), prisma.pdfAsset.count({ where: { scanStatus: null } })]
                    : []),
            ])
                .then((counts) => counts.reduce((a, b) => a + b, 0))
                .catch(() => null);
        const [push, unencryptedFiles, dbConnectionEncrypted, unscannedFiles, infectedFiles] = await Promise.all([
            pushKeys(),
            // Uploaded files, profile photos and PDF images still stored unencrypted (CRM-340 / CRM-342).
            Promise.all([
                prisma.recordFile.count({ where: { encKeyId: null } }),
                prisma.userPhoto.count({ where: { encKeyId: null } }),
                prisma.pdfAsset.count({ where: { encKeyId: null } }),
            ])
                .then((counts) => counts.reduce((a, b) => a + b, 0))
                .catch(() => null),
            prisma.$queryRaw<{ encrypted: string | null }[]>`SELECT CAST(CONNECTIONPROPERTY('encrypt_option') AS NVARCHAR(10)) AS [encrypted]`
                .then((rows) => (rows[0]?.encrypted == null ? null : rows[0].encrypted.toUpperCase() === 'TRUE'))
                .catch(() => null),
            scanCount([null, 'unscanned']),
            scanCount(['infected']),
        ]);
        const readiness = readinessChecks({
            production: process.env.NODE_ENV === 'production',
            mail: mailState,
            morningSummaryOn: jobSchedules().morningSummary.enabled,
            appPublicUrl: ENV.MAIL.APP_PUBLIC_URL,
            publicApiUrl: ENV.INTEGRATIONS.PUBLIC_API_URL,
            integrationsKey: ENV.INTEGRATIONS.KEY_CONFIGURED,
            filesKey: ENV.FILES.ENCRYPTION_KEY_CONFIGURED,
            unencryptedFiles,
            dbConnectionEncrypted,
            virusScan: { configured: Boolean(ENV.VIRUS_SCAN.HOST), scannerOk, whenDown: ENV.VIRUS_SCAN.WHEN_DOWN, unscannedFiles, infectedFiles },
            auditDigestDirSet: ENV.AUDIT.DIGEST_DIR_CONFIGURED,
            backup: backups,
            workersLive: liveWorkers,
            redisUp: isRedisReady(),
            pdfOk: services.find((s) => s.key === 'pdf')?.status === 'ok',
            push: push.keys ? 'ok' : (push.reason ?? 'no_keys'),
            usingDevJwtSecret: ENV.USING_DEV_JWT_SECRET,
            migrationsPending: migrations.pending.length,
        });

        return { checkedAt: checkedAt.toISOString(), services, versions, migrations, readiness };
    },

    /**
     * Clear caches: drops every Redis read-through cache key (`cache:*`; they fill again on the next read) and makes this
     * process re-read its in-memory settings snapshots. Audited. Nothing to do while Redis is down (nothing is cached then).
     */
    async clearCaches(user: AuthUser): Promise<{ keys: number }> {
        if (!isRedisReady()) return { keys: 0 };
        let keys = 0;
        for await (const batch of redis.scanStream({ match: CACHE_PATTERN, count: 500 })) keys += (batch as string[]).length;
        await cacheService.invalidatePattern(CACHE_PATTERN);
        invalidateMailConfig();
        await refreshJobSchedules();
        await auditService.write({
            entityType: 'SystemMaintenance',
            entityId: 'clear-caches',
            action: 'UPDATE',
            changedBy: user.username,
            changes: { _meta: { label: 'Clear caches' }, clearCaches: { keys } },
        });
        logger.info({ keys, by: user.username }, 'Caches cleared from Admin › System Health');
        return { keys };
    },

    /** The diagnostic bundle: diagnostics, queues and workers, and the server configuration with secrets removed. Audited. */
    async bundle(user: AuthUser): Promise<{ fileName: string; body: string }> {
        const generatedAt = new Date();
        const [diagnostics, jobs] = await Promise.all([this.diagnostics(), jobsService.overview().catch((err: unknown) => ({ error: messageOf(err) }))]);
        const fileName = `nandini-crm-diagnostics-${generatedAt.toISOString().slice(0, 19).replace(/[-:T]/g, '')}.json`;
        const body = JSON.stringify(
            {
                generatedAt: generatedAt.toISOString(),
                generatedBy: user.username,
                diagnostics,
                jobs,
                jobSchedules: jobSchedules(),
                config: redactConfig(ENV),
            },
            null,
            2,
        );
        await auditService.write({
            entityType: 'SystemMaintenance',
            entityId: 'diagnostic-bundle',
            action: 'EXPORT',
            changedBy: user.username,
            changes: { _meta: { label: 'Diagnostic bundle' }, fileName },
        });
        return { fileName, body };
    },
};
