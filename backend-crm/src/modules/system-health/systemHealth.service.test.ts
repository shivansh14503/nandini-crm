import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Prisma, RestoreDrill } from '../../generated/prisma/client.js';
import type { AuditEntry } from '../../services/audit.service.js';
import { defaultHealthWarningSettings, type HealthWarningSettings } from './systemHealth.setting.js';
import {
    createSystemHealthReaders,
    isPermissionError,
    serverLocalToUtc,
    toDbFile,
    type BackupHistory,
    type DbFile,
    type SectionRead,
    type ServerInfo,
    type SystemHealthReaders,
} from './systemHealth.queries.js';
import { createSystemHealthService, summarizeStorage, type SystemHealthServiceDeps } from './systemHealth.service.js';

const NOW = new Date('2026-12-04T10:00:00.000Z');
const GB = 1024 ** 3;

/** A SQL Server error as the driver adapter reports it (P2010 with the error number in the cause). */
const sqlError = (number: number, message: string) =>
    Object.assign(new Error(`Raw query failed. Code: \`${number}\`. Message: \`${message}\``), {
        code: 'P2010',
        meta: { driverAdapterError: { cause: { kind: 'mssql', code: number, message } } },
    });

/** A queryRaw double answering by what the SQL asks for. */
function fakeQueryRaw(answers: { match: RegExp; rows?: unknown[]; error?: Error }[]) {
    const seen: Prisma.Sql[] = [];
    const queryRaw = async <T>(query: Prisma.Sql): Promise<T[]> => {
        seen.push(query);
        const hit = answers.find((a) => a.match.test(query.sql));
        if (!hit) return [];
        if (hit.error) throw hit.error;
        return (hit.rows ?? []) as T[];
    };
    return { queryRaw, seen };
}

const SERVER: ServerInfo = {
    engineEdition: 4,
    edition: 'Express Edition (64-bit)',
    productVersion: '16.0.1000.6',
    databaseName: 'CRM_DB',
    recoveryModel: 'SIMPLE',
    login: 'crm_app',
    databaseUser: 'crm_app',
    utcOffsetMinutes: 330,
};

describe('SQL readers', () => {
    it('read the server facts, the edition and the UTC offset (sql_variant cast)', async () => {
        const { queryRaw, seen } = fakeQueryRaw([
            {
                match: /SERVERPROPERTY/,
                rows: [{ engineEdition: 4, edition: 'Express Edition (64-bit)', productVersion: '16.0.1000.6', databaseName: 'CRM_DB', recoveryModel: 'FULL', login: 'crm_app', databaseUser: 'dbo', utcOffsetMinutes: 330 }],
            },
        ]);
        const server = await createSystemHealthReaders(queryRaw).server();
        assert.equal(server.engineEdition, 4);
        assert.equal(server.recoveryModel, 'FULL');
        assert.equal(server.utcOffsetMinutes, 330);
        assert.match(seen[0].sql, /CAST\(SERVERPROPERTY\('EngineEdition'\) AS INT\)/);
        assert.match(seen[0].sql, /DATEPART\(TZOFFSET, SYSDATETIMEOFFSET\(\)\)/);
        assert.match(seen[0].sql, /database_id\] = DB_ID\(\)/);
    });

    it('turn BIGINT page counts into byte numbers and describe growth and max size', () => {
        const data = toDbFile({
            name: 'CRM_DB',
            typeDesc: 'ROWS',
            physicalName: 'D:\\Data\\CRM_DB.mdf',
            allocatedBytes: BigInt(8 * GB),
            usedBytes: BigInt(7 * GB),
            maxSizePages: BigInt(-1),
            growthValue: BigInt(8192),
            isPercentGrowth: false,
        });
        assert.deepEqual(data, { name: 'CRM_DB', type: 'data', physicalName: 'D:\\Data\\CRM_DB.mdf', allocatedBytes: 8 * GB, usedBytes: 7 * GB, maxSizeBytes: null, growth: '64 MB' });
        const log = toDbFile({ name: 'CRM_DB_log', typeDesc: 'LOG', physicalName: 'L.ldf', allocatedBytes: '1048576', usedBytes: null, maxSizePages: 268435456, growthValue: 10, isPercentGrowth: 1 });
        assert.equal(log.type, 'log');
        assert.equal(log.usedBytes, null);
        assert.equal(log.maxSizeBytes, 268435456 * 8192);
        assert.equal(log.growth, '10%');
        const fixed = toDbFile({ name: 'f', typeDesc: 'FILESTREAM', physicalName: 'x', allocatedBytes: 100, usedBytes: 10, maxSizePages: 0, growthValue: 0, isPercentGrowth: 0 });
        assert.deepEqual([fixed.type, fixed.maxSizeBytes, fixed.growth], ['other', 100, 'None']);
    });

    it('list the biggest tables, or say which GRANT is missing instead of failing', async () => {
        const ok = fakeQueryRaw([{ match: /dm_db_partition_stats/, rows: [{ schemaName: 'dbo', tableName: 'AuditLog', reservedBytes: BigInt(3 * GB), usedBytes: BigInt(2 * GB), rowCount: BigInt(4_200_000) }, { schemaName: 'hr', tableName: 'X', reservedBytes: 10, usedBytes: 5, rowCount: 1 }] }]);
        const tables = await createSystemHealthReaders(ok.queryRaw).tables(SERVER);
        assert.deepEqual(tables, {
            available: true,
            value: [
                { name: 'AuditLog', rows: 4_200_000, reservedBytes: 3 * GB, usedBytes: 2 * GB },
                { name: 'hr.X', rows: 1, reservedBytes: 10, usedBytes: 5 },
            ],
        });
        assert.match(ok.seen[0].sql, /is_ms_shipped\] = 0/);
        assert.deepEqual(ok.seen[0].values.slice(0, 1), [15]);

        const denied = fakeQueryRaw([{ match: /dm_db_partition_stats/, error: sqlError(297, 'The user does not have permission to perform this action.') }]);
        assert.deepEqual(await createSystemHealthReaders(denied.queryRaw).tables(SERVER), { available: false, reason: 'permission', hint: 'GRANT VIEW DATABASE STATE TO [crm_app];' });

        const broken = fakeQueryRaw([{ match: /dm_db_partition_stats/, error: sqlError(1205, 'deadlock') }]);
        assert.deepEqual(await createSystemHealthReaders(broken.queryRaw).tables(SERVER), { available: false, reason: 'error' });
    });

    it('count the audit log from partition stats, or with COUNT_BIG when they can’t be read', async () => {
        const stats = fakeQueryRaw([{ match: /dm_db_partition_stats/, rows: [{ reservedBytes: BigInt(512 * 1024 ** 2), rowCount: BigInt(1_000_000) }] }]);
        assert.deepEqual(await createSystemHealthReaders(stats.queryRaw).auditLogSize(), { rows: 1_000_000, reservedBytes: 512 * 1024 ** 2 });
        const denied = fakeQueryRaw([
            { match: /dm_db_partition_stats/, error: sqlError(297, 'VIEW DATABASE STATE permission denied') },
            { match: /COUNT_BIG\(\*\) AS \[rowCount\]/, rows: [{ rowCount: BigInt(12) }] },
        ]);
        assert.deepEqual(await createSystemHealthReaders(denied.queryRaw).auditLogSize(), { rows: 12, reservedBytes: null });
    });

    it('count audit entries per UTC month for 12 months (zero-filled) and in the last 30 days', async () => {
        const { queryRaw, seen } = fakeQueryRaw([
            { match: /GROUP BY YEAR/, rows: [{ year: 2026, month: 12, entries: BigInt(300) }, { year: 2026, month: 1, entries: 5 }] },
            { match: /COUNT_BIG\(\*\) AS \[entries\]/, rows: [{ entries: BigInt(900) }] },
        ]);
        const activity = await createSystemHealthReaders(queryRaw).auditLogActivity(NOW);
        assert.equal(activity.last30DaysEntries, 900);
        assert.equal(activity.monthly.length, 12);
        assert.deepEqual(activity.monthly[0], { month: '2026-01', entries: 5 });
        assert.deepEqual(activity.monthly[11], { month: '2026-12', entries: 300 });
        assert.deepEqual(activity.monthly[5], { month: '2026-06', entries: 0 });
        const monthly = seen.find((q) => /GROUP BY YEAR/.test(q.sql));
        assert.deepEqual(monthly?.values, [new Date('2026-01-01T00:00:00.000Z')]);
    });

    it('read backups from msdb with server-local times turned into UTC', async () => {
        // msdb says 10:00 (IST, server local); the driver reads it as 10:00Z.
        const local = (text: string) => new Date(`${text}Z`);
        const full = { type: 'D', startedAt: local('2026-12-04T09:50:00'), finishedAt: local('2026-12-04T10:00:00'), sizeBytes: BigInt(2 * GB), compressedBytes: BigInt(GB), copyOnly: 1, damaged: 0, device: 'D:\\Backup\\crm.bak' };
        const log = { type: 'L', startedAt: local('2026-12-04T11:00:00'), finishedAt: local('2026-12-04T11:01:00'), sizeBytes: 1024, compressedBytes: null, copyOnly: false, damaged: true, device: null };
        const olderFull = { ...full, startedAt: local('2026-12-03T09:50:00'), finishedAt: local('2026-12-03T10:00:00'), copyOnly: 0 };
        const { queryRaw, seen } = fakeQueryRaw([
            { match: /ROW_NUMBER\(\)/, rows: [full, log] },
            { match: /b\.\[type\] = 'D'/, rows: [full, olderFull] },
            { match: /TOP \(@P1\)|TOP \(\?\)/, rows: [log, full, { ...full, type: 'F' }] },
        ]);
        const history = await createSystemHealthReaders(queryRaw).backups(SERVER);
        assert.equal(history.available, true);
        const value = (history as { value: BackupHistory }).value;
        assert.equal(value.lastFull?.finishedAt.toISOString(), '2026-12-04T04:30:00.000Z');
        assert.equal(value.lastFull?.startedAt.toISOString(), '2026-12-04T04:20:00.000Z');
        assert.equal(value.lastFull?.copyOnly, true, 'copy-only fulls count');
        assert.equal(value.lastFull?.sizeBytes, 2 * GB);
        assert.equal(value.lastLog?.damaged, true);
        assert.equal(value.lastDifferential, null);
        assert.deepEqual(
            value.recent.map((r) => r.type),
            ['log', 'full'],
            'file / filegroup backups are left out',
        );
        assert.deepEqual(
            value.recentFull.map((r) => r.finishedAt.toISOString()),
            ['2026-12-04T04:30:00.000Z', '2026-12-03T04:30:00.000Z'],
            'full backups come from their own query, so frequent log backups cannot crowd them out',
        );
        assert.equal(seen.length, 3);
        assert.ok(seen.every((q) => /msdb\.dbo\.backupset b/.test(q.sql) && /b\.\[database_name\] = DB_NAME\(\)/.test(q.sql)));
        assert.ok(
            seen.every((q) => /NOT EXISTS \(SELECT 1 FROM msdb\.dbo\.restorehistory r WHERE r\.\[backup_set_id\] = b\.\[backup_set_id\]\)/.test(q.sql)),
            'rows a RESTORE wrote into backupset are not this server’s backups',
        );
        assert.equal(serverLocalToUtc(local('2026-12-04T10:00:00'), -300).toISOString(), '2026-12-04T15:00:00.000Z');
    });

    it('say which GRANT msdb needs when it refuses, and never throw for msdb', async () => {
        const denied = fakeQueryRaw([{ match: /backupset/, error: sqlError(916, 'The server principal "crm_app" is not able to access the database "msdb" under the current security context.') }]);
        const read = await createSystemHealthReaders(denied.queryRaw).backups(SERVER);
        assert.deepEqual(read, {
            available: false,
            reason: 'permission',
            hint: 'USE msdb; CREATE USER [crm_app] FOR LOGIN [crm_app]; GRANT SELECT ON dbo.backupset TO [crm_app]; GRANT SELECT ON dbo.backupmediafamily TO [crm_app]; GRANT SELECT ON dbo.restorehistory TO [crm_app];',
        });
        const selectDenied = fakeQueryRaw([{ match: /backupset/, error: sqlError(229, "The SELECT permission was denied on the object 'backupset'") }]);
        assert.equal(((await createSystemHealthReaders(selectDenied.queryRaw).backups(SERVER)) as { reason: string }).reason, 'permission');
        const broken = fakeQueryRaw([{ match: /backupset/, error: new Error('Connection lost') }]);
        assert.deepEqual(await createSystemHealthReaders(broken.queryRaw).backups(SERVER), { available: false, reason: 'error' });
        assert.equal(isPermissionError(new Error('Connection lost')), false);
    });
});

// ── The service ────────────────────────────────────────────────────────────────────────────────────────────────

const dataFile = (used: number, allocated = 8 * GB): DbFile => ({ name: 'CRM_DB', type: 'data', physicalName: 'a.mdf', allocatedBytes: allocated, usedBytes: used, maxSizeBytes: null, growth: '64 MB' });
const logFile: DbFile = { name: 'CRM_DB_log', type: 'log', physicalName: 'a.ldf', allocatedBytes: 2 * GB, usedBytes: GB / 2, maxSizeBytes: null, growth: '10%' };

function setup(
    opts: {
        server?: Partial<ServerInfo>;
        used?: number;
        tables?: SectionRead<{ name: string; rows: number; reservedBytes: number; usedBytes: number }[]>;
        backups?: SectionRead<BackupHistory>;
        limitGb?: number | null;
    } = {},
) {
    let now = NOW;
    const calls = { server: 0, backups: 0 };
    const readers: SystemHealthReaders = {
        server: async () => {
            calls.server++;
            return { ...SERVER, ...opts.server };
        },
        files: async () => [dataFile(opts.used ?? 7.2 * GB), logFile],
        tables: async () => opts.tables ?? { available: true, value: [{ name: 'AuditLog', rows: 100, reservedBytes: GB, usedBytes: GB }] },
        auditLogSize: async () => ({ rows: 1000, reservedBytes: 1_000_000 }),
        auditLogActivity: async () => ({ last30DaysEntries: 300, monthly: [{ month: '2026-12', entries: 300 }] }),
        backups: async () => {
            calls.backups++;
            return opts.backups ?? { available: true, value: { lastFull: null, lastDifferential: null, lastLog: null, recent: [], recentFull: [] } };
        },
    };
    const snapshots = [
        { id: 1, day: new Date('2026-11-20T00:00:00.000Z'), dataUsedBytes: BigInt(6 * GB), dataAllocatedBytes: BigInt(8 * GB), logAllocatedBytes: BigInt(GB), auditRows: BigInt(1), createdAt: NOW, updatedAt: NOW },
        { id: 2, day: new Date('2026-12-04T00:00:00.000Z'), dataUsedBytes: BigInt(Math.round(7.2 * GB)), dataAllocatedBytes: BigInt(8 * GB), logAllocatedBytes: BigInt(GB), auditRows: BigInt(1), createdAt: NOW, updatedAt: NOW },
    ];
    const drills: RestoreDrill[] = [];
    const recorded: AuditEntry[] = [];
    const db = {
        dbSizeSnapshot: { findMany: async () => snapshots },
        systemHealthWarning: { findMany: async () => [{ id: 3, kind: 'storage', level: 'warning', dedupeKey: 'k', title: 'Database is 72% full (7.2 GB of 10 GB)', detailsJson: '{"percentUsed":72}', recipients: 2, createdAt: NOW }] },
        restoreDrill: {
            findMany: async () => [...drills].sort((a, b) => b.performedOn.getTime() - a.performedOn.getTime()),
            create: async ({ data }: { data: Omit<RestoreDrill, 'id'> }) => {
                const row = { ...data, id: drills.length + 1 } as RestoreDrill;
                drills.push(row);
                return row;
            },
        },
        user: { findMany: async () => [{ username: 'mona', fullName: 'Mona Iyer' }] },
    };
    const deps = {
        readers,
        db: db as unknown as SystemHealthServiceDeps['db'],
        loadSettings: async (): Promise<HealthWarningSettings> => {
            const settings = defaultHealthWarningSettings();
            return { ...settings, storage: { ...settings.storage, limitGb: opts.limitGb ?? null } };
        },
        transaction: async <T>(fn: (tx: never) => Promise<T>) => fn(db as never),
        recordAudit: async (_tx: unknown, entry: AuditEntry) => {
            recorded.push(entry);
        },
        now: () => now,
        today: () => '2026-12-04',
    } satisfies SystemHealthServiceDeps;
    return { service: createSystemHealthService(deps), calls, drills, recorded, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

describe('system health service', () => {
    it('reports the data in use against the Express cap, the files, tables, audit log and history', async () => {
        const { service } = setup();
        const storage = await service.storage();
        assert.equal(storage.limitBytes, 10 * GB, 'SQL Server 2022 (16.x) Express: 10 GB');
        assert.equal(storage.limitSource, 'express');
        assert.deepEqual(storage.automaticLimit, { limitBytes: 10 * GB, source: 'express' });
        assert.equal(storage.percentUsed, 72);
        assert.equal(storage.level, 'warning');
        assert.deepEqual(storage.data, { allocatedBytes: 8 * GB, usedBytes: 7.2 * GB });
        assert.deepEqual(storage.log, { allocatedBytes: 2 * GB, usedBytes: GB / 2 });
        assert.equal(storage.database.isExpress, true);
        assert.equal(storage.tables.available, true);
        assert.equal(storage.tables.rows.length, 1);
        assert.deepEqual(storage.auditLog, { rows: 1000, reservedBytes: 1_000_000, last30DaysEntries: 300, bytesPerMonth: 300_000, monthly: [{ month: '2026-12', entries: 300 }] });
        assert.deepEqual(storage.history[0], { day: '2026-11-20', dataUsedBytes: 6 * GB, dataAllocatedBytes: 8 * GB });
        assert.equal(typeof storage.history[1].dataUsedBytes, 'number', 'BigInt columns come back as numbers');
        assert.ok(storage.projection.bytesPerDay !== null && storage.projection.bytesPerDay > 0);
        assert.deepEqual(storage.warnings[0].details, { percentUsed: 72 });
    });

    it('has no limit off Express, and shows an unavailable section with its hint without failing the page', async () => {
        const { service } = setup({ server: { engineEdition: 3, edition: 'Standard Edition' }, tables: { available: false, reason: 'permission', hint: 'GRANT VIEW DATABASE STATE TO [crm_app];' } });
        const storage = await service.storage();
        assert.equal(storage.level, 'no_limit');
        assert.equal(storage.limitBytes, null);
        assert.equal(storage.limitSource, 'none');
        assert.deepEqual(storage.automaticLimit, { limitBytes: null, source: 'none' });
        assert.equal(storage.percentUsed, null);
        assert.equal(storage.projection.daysUntilFull, null);
        assert.deepEqual(storage.tables, { available: false, reason: 'permission', hint: 'GRANT VIEW DATABASE STATE TO [crm_app];', rows: [] });
    });

    it('caps SQL Server 2025 Express (17.x) at 50 GB, so the same data is far from full', async () => {
        const storage = await setup({ server: { productVersion: '17.0.1000.7' } }).service.storage();
        assert.equal(storage.limitBytes, 50 * GB);
        assert.equal(storage.limitSource, 'express_2025');
        assert.equal(storage.percentUsed, 14.4);
        assert.equal(storage.level, 'ok');
        assert.ok(storage.projection.daysUntilFull !== null && storage.projection.daysUntilFull > 0, 'projection runs against 50 GB');
    });

    it('lets an admin’s own limit beat the edition’s cap, and says so', async () => {
        const lower = await setup({ server: { productVersion: '17.0.1000.7' }, limitGb: 8 }).service.storage();
        assert.equal(lower.limitBytes, 8 * GB);
        assert.equal(lower.limitSource, 'override');
        assert.deepEqual(lower.automaticLimit, { limitBytes: 50 * GB, source: 'express_2025' }, 'the edition’s own limit is still reported');
        assert.equal(lower.percentUsed, 90);
        assert.equal(lower.level, 'critical');

        const standard = await setup({ server: { engineEdition: 3, edition: 'Standard Edition' }, limitGb: 9 }).service.storage();
        assert.equal(standard.limitBytes, 9 * GB, 'an admin’s limit works off Express too');
        assert.equal(standard.limitSource, 'override');
        assert.deepEqual(standard.automaticLimit, { limitBytes: null, source: 'none' });
        assert.equal(standard.percentUsed, 80);
        assert.equal(standard.level, 'warning');
        assert.equal(standard.database.isExpress, false);

        const automatic = await setup({ limitGb: null }).service.storage();
        assert.equal(automatic.limitSource, 'express');
    });

    it('caches the SQL Server reads for 60 seconds', async () => {
        const { service, calls, advance } = setup();
        await service.storage();
        await service.storage();
        assert.equal(calls.server, 1);
        advance(61_000);
        await service.storage();
        assert.equal(calls.server, 2);
        await service.backups();
        await service.backups();
        assert.equal(calls.backups, 1);
    });

    it('rates the last full backup against the max age; unknown when msdb can’t be read', async () => {
        const finishedAt = new Date(NOW.getTime() - 31 * 60 * 60 * 1000);
        const full = { type: 'full' as const, startedAt: finishedAt, finishedAt, sizeBytes: GB, compressedBytes: null, copyOnly: false, device: 'd.bak', damaged: false };
        const stale = await setup({ backups: { available: true, value: { lastFull: full, lastDifferential: null, lastLog: null, recent: [full], recentFull: [full] } } }).service.backups();
        assert.equal(stale.level, 'stale');
        assert.equal(stale.fullAgeHours, 31);
        assert.equal(stale.maxAgeHours, 26);
        assert.equal(stale.lastFull?.finishedAt, finishedAt.toISOString());
        assert.equal(stale.recent.length, 1);
        assert.deepEqual(
            stale.recentFull.map((r) => r.finishedAt),
            [finishedAt.toISOString()],
        );
        assert.equal(stale.logBackupsExpected, false, 'SIMPLE recovery model');
        assert.equal(stale.available, true);

        const never = await setup().service.backups();
        assert.equal(never.level, 'stale');
        assert.equal(never.fullAgeHours, null);

        const denied = await setup({ server: { recoveryModel: 'FULL' }, backups: { available: false, reason: 'permission', hint: 'USE msdb; …' } }).service.backups();
        assert.equal(denied.level, 'unknown');
        assert.equal(denied.available, false);
        assert.equal(denied.reason, 'permission');
        assert.equal(denied.hint, 'USE msdb; …');
        assert.equal(denied.logBackupsExpected, true);
        assert.deepEqual(denied.recent, []);
        assert.deepEqual(denied.recentFull, []);
        assert.equal(denied.drills.overdue, true, 'no drill yet');
    });

    it('logs a restore drill with its audit entry and the recorder’s name', async () => {
        const { service, recorded, drills } = setup();
        const dto = await service.recordDrill(
            { performedOn: '2026-12-02', result: 'passed', stepsDone: ['verify', 'pick_backup'], restoreMinutes: 18, backupFinishedAt: '2026-12-01T22:30:00Z', note: 'All counts matched.' },
            { username: 'mona' },
        );
        assert.equal(dto.performedOn, '2026-12-02');
        assert.deepEqual(dto.stepsDone, ['pick_backup', 'verify'], 'checklist order');
        assert.equal(dto.backupFinishedAt, '2026-12-01T22:30:00.000Z');
        assert.equal(dto.recordedByName, 'Mona Iyer');
        assert.equal(drills[0].stepsJson, '["pick_backup","verify"]');
        assert.equal(recorded.length, 1);
        assert.equal(recorded[0].entityType, 'RestoreDrill');
        assert.equal(recorded[0].action, 'CREATE');
        assert.equal((recorded[0].changes as { note: string }).note, 'All counts matched.');

        const backups = await service.backups();
        assert.equal(backups.drills.last?.id, dto.id);
        assert.equal(backups.drills.overdue, false);
        await assert.rejects(() => service.recordDrill({ performedOn: '2026-12-09', result: 'passed' }, { username: 'mona' }), { name: 'ZodError' });
    });

    it('sums data and log files separately; a data file whose usage is unknown counts as full', () => {
        const summary = summarizeStorage({ engineEdition: 4, productVersion: '16.0.1000.6' }, [dataFile(GB, 2 * GB), { ...dataFile(GB, 3 * GB), usedBytes: null }, logFile]);
        assert.deepEqual(summary.data, { allocatedBytes: 5 * GB, usedBytes: 4 * GB });
        assert.equal(summary.log.allocatedBytes, 2 * GB);
    });
});
