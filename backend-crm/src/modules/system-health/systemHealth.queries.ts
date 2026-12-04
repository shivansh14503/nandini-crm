import { logger } from '../../config/logger.js';
import { Prisma } from '../../generated/prisma/client.js';
import { backupsPermissionHint, tablesPermissionHint } from './systemHealth.rules.js';

/**
 * SQL readers of Admin › Storage & Backups (DAT-07 / DAT-08): SQL Server's own views, always about the current
 * database. All parameterised `Prisma.sql`; injectable (`createSystemHealthReaders(queryRaw)`), so the service and the
 * check are tested without SQL Server.
 *
 * - Sizes: `sys.database_files` (any user may read it), in 8 KB pages, cast to BIGINT before multiplying. The data in
 *   use is `FILEPROPERTY(name, 'SpaceUsed')`.
 * - Biggest tables and the audit log's size: `sys.dm_db_partition_stats`, which needs VIEW DATABASE STATE. Without it
 *   the section comes back unavailable with the GRANT to run (never an error for the whole page); the audit log's row
 *   count then falls back to `COUNT_BIG(*)`.
 * - Backups: `msdb.dbo.backupset` (+ `backupmediafamily` for the file), which needs a user in msdb. Only backups this
 *   server took count: a RESTORE also writes the restored backup into backupset (with the source database's name and
 *   finish time, `restorehistory.backup_set_id` pointing at it), so rows that restorehistory names are left out (a
 *   staging copy restored from production's backup, or the restore drill's test copy, would otherwise look like a
 *   backup of this database). That needs SELECT on `restorehistory` too. msdb keeps
 *   SERVER LOCAL times (`datetime`): the driver hands them over as if they were UTC, so each is shifted by the server's
 *   current UTC offset (`DATEPART(TZOFFSET, SYSDATETIMEOFFSET())`, read with the server facts). A server in a zone with
 *   daylight saving shows backups from the other side of a clock change one hour off; India has none.
 * - SERVERPROPERTY returns sql_variant, which the driver adapter can't read: every value is CAST.
 */

export type QueryRaw = <T>(query: Prisma.Sql) => Promise<T[]>;

const PAGE_BYTES = 8192;
/** Rows of the Biggest tables section. */
export const TOP_TABLES = 15;
/** Rows of the Recent backups table. */
export const RECENT_BACKUPS = 30;
/** Full backups offered by the restore drill's "Which backup" picker (log backups can crowd them out of `recent`). */
export const RECENT_FULL_BACKUPS = 10;
/** Months of the Audit log by month section (this one included). */
export const AUDIT_MONTHS = 12;

export interface ServerInfo {
    /** SERVERPROPERTY('EngineEdition'): 4 = Express (the Express data cap applies: 10 GB, 50 GB from SQL Server 2025). */
    engineEdition: number | null;
    edition: string;
    /** SERVERPROPERTY('ProductVersion'), e.g. `17.0.1000.7` (major 17 = SQL Server 2025). */
    productVersion: string;
    databaseName: string;
    /** SIMPLE | FULL | BULK_LOGGED */
    recoveryModel: string | null;
    /** SUSER_SNAME(): the login (for the msdb GRANT hint). */
    login: string | null;
    /** USER_NAME(): the database user (for the VIEW DATABASE STATE hint). */
    databaseUser: string | null;
    /** Minutes the server's local time is ahead of UTC (330 in India). */
    utcOffsetMinutes: number;
}

export interface DbFile {
    name: string;
    type: 'data' | 'log' | 'other';
    physicalName: string;
    allocatedBytes: number;
    /** Pages in use, bytes; null when SQL Server can't say (FILEPROPERTY returns NULL). */
    usedBytes: number | null;
    /** null = grows without a limit. */
    maxSizeBytes: number | null;
    /** `64 MB`, `10%`, `None`. */
    growth: string;
}

export interface TableUsage {
    name: string;
    rows: number;
    reservedBytes: number;
    usedBytes: number;
}

export type BackupType = 'full' | 'differential' | 'log';

export interface BackupRecord {
    type: BackupType;
    /** UTC. */
    startedAt: Date;
    finishedAt: Date;
    sizeBytes: number;
    compressedBytes: number | null;
    copyOnly: boolean;
    device: string | null;
    damaged: boolean;
}

export interface BackupHistory {
    lastFull: BackupRecord | null;
    lastDifferential: BackupRecord | null;
    lastLog: BackupRecord | null;
    /** The RECENT_BACKUPS newest backups of any type. */
    recent: BackupRecord[];
    /** The RECENT_FULL_BACKUPS newest full backups (copy-only included), newest first. */
    recentFull: BackupRecord[];
}

/** A section that can be refused on its own (missing permission) without failing the page. */
export type SectionRead<T> = { available: true; value: T } | { available: false; reason: 'permission' | 'error'; hint?: string };

export interface AuditLogSize {
    rows: number;
    /** null when partition stats can't be read (the row count is then COUNT_BIG). */
    reservedBytes: number | null;
}

export interface AuditLogActivity {
    last30DaysEntries: number;
    /** Oldest first, AUDIT_MONTHS months ending with the current (UTC) month, zero-filled. */
    monthly: { month: string; entries: number }[];
}

export interface SystemHealthReaders {
    server(): Promise<ServerInfo>;
    files(): Promise<DbFile[]>;
    tables(server: Pick<ServerInfo, 'databaseUser'>): Promise<SectionRead<TableUsage[]>>;
    auditLogSize(): Promise<AuditLogSize>;
    auditLogActivity(now: Date): Promise<AuditLogActivity>;
    backups(server: Pick<ServerInfo, 'login' | 'utcOffsetMinutes'>): Promise<SectionRead<BackupHistory>>;
}

// ── Value conversion (BigInt, numeric, bit) ───────────────────────────────────────────────────────────────────

/** BIGINT (bigint), numeric (Decimal), int, string → number; null / unreadable → 0. */
export function toNumber(value: unknown): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'string') {
        const n = Number(value);
        return Number.isFinite(n) ? n : 0;
    }
    if (typeof value === 'object' && typeof (value as { toNumber?: unknown }).toNumber === 'function') return (value as { toNumber(): number }).toNumber();
    return 0;
}

const toNullableNumber = (value: unknown): number | null => (value === null || value === undefined ? null : toNumber(value));

/** bit → boolean (the adapter hands bits over as 1 / 0 or booleans). */
export const toBool = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === BigInt(1);

const toText = (value: unknown): string => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value));
const toNullableText = (value: unknown): string | null => {
    const text = toText(value).trim();
    return text ? text : null;
};

function toDate(value: unknown): Date | null {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value === 'string' && value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    return null;
}

/**
 * A msdb `datetime` (server local time, read as if it were UTC) → the real UTC instant: minus the server's UTC offset
 * (IST 10:00 read as 10:00Z with an offset of +330 → 04:30Z).
 */
export function serverLocalToUtc(value: Date, utcOffsetMinutes: number): Date {
    return new Date(value.getTime() - utcOffsetMinutes * 60_000);
}

// ── SQL Server errors ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * SQL Server error numbers that mean "not allowed": 229 / 230 (SELECT / column permission denied), 262 (permission
 * denied in database), 297 / 300 (VIEW … STATE needed), 916 (the login has no user in that database, e.g. msdb).
 */
const PERMISSION_ERROR_NUMBERS = new Set([229, 230, 262, 297, 300, 916]);
const PERMISSION_MESSAGE = /permission|VIEW DATABASE STATE|VIEW SERVER STATE|security context/i;

/** The SQL Server error number of a raw query error (the driver adapter puts it in `meta.driverAdapterError.cause.code`). */
export function sqlErrorNumber(err: unknown): number | null {
    if (!err || typeof err !== 'object') return null;
    const e = err as { number?: unknown; meta?: { driverAdapterError?: { cause?: { code?: unknown } } }; cause?: unknown };
    const candidates = [e.meta?.driverAdapterError?.cause?.code, e.number, (e.cause as { number?: unknown; code?: unknown } | undefined)?.number];
    for (const c of candidates) if (typeof c === 'number') return c;
    return null;
}

function errorText(err: unknown): string {
    if (!err || typeof err !== 'object') return String(err ?? '');
    const e = err as { message?: unknown; meta?: { driverAdapterError?: { cause?: { message?: unknown; originalMessage?: unknown } } } };
    const cause = e.meta?.driverAdapterError?.cause;
    return [e.message, cause?.message, cause?.originalMessage].filter((t) => typeof t === 'string').join(' ');
}

/** True when SQL Server refused a read for lack of a permission (not a broken query or a lost connection). */
export function isPermissionError(err: unknown): boolean {
    const number = sqlErrorNumber(err);
    if (number !== null && PERMISSION_ERROR_NUMBERS.has(number)) return true;
    return PERMISSION_MESSAGE.test(errorText(err));
}

// ── SQL ───────────────────────────────────────────────────────────────────────────────────────────────────────

export const serverInfoSql = (): Prisma.Sql => Prisma.sql`
    SELECT CAST(SERVERPROPERTY('EngineEdition') AS INT) AS [engineEdition],
           CAST(SERVERPROPERTY('Edition') AS NVARCHAR(128)) AS [edition],
           CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(128)) AS [productVersion],
           DB_NAME() AS [databaseName],
           (SELECT d.[recovery_model_desc] FROM sys.databases d WHERE d.[database_id] = DB_ID()) AS [recoveryModel],
           SUSER_SNAME() AS [login],
           USER_NAME() AS [databaseUser],
           DATEPART(TZOFFSET, SYSDATETIMEOFFSET()) AS [utcOffsetMinutes]`;

export const databaseFilesSql = (): Prisma.Sql => Prisma.sql`
    SELECT f.[name], f.[type_desc] AS [typeDesc], f.[physical_name] AS [physicalName],
           CAST(f.[size] AS BIGINT) * ${PAGE_BYTES} AS [allocatedBytes],
           CAST(FILEPROPERTY(f.[name], 'SpaceUsed') AS BIGINT) * ${PAGE_BYTES} AS [usedBytes],
           CAST(f.[max_size] AS BIGINT) AS [maxSizePages],
           CAST(f.[growth] AS BIGINT) AS [growthValue],
           f.[is_percent_growth] AS [isPercentGrowth]
    FROM sys.database_files f
    ORDER BY f.[type], f.[file_id]`;

/** The biggest user tables by reserved space (LOB pages included: attachments live in VARBINARY(MAX) columns). */
export const biggestTablesSql = (top: number = TOP_TABLES): Prisma.Sql => Prisma.sql`
    SELECT TOP (${top}) s.[name] AS [schemaName], t.[name] AS [tableName],
           SUM(CAST(p.[reserved_page_count] AS BIGINT)) * ${PAGE_BYTES} AS [reservedBytes],
           SUM(CAST(p.[used_page_count] AS BIGINT)) * ${PAGE_BYTES} AS [usedBytes],
           SUM(CASE WHEN p.[index_id] IN (0, 1) THEN p.[row_count] ELSE 0 END) AS [rowCount]
    FROM sys.dm_db_partition_stats p
    JOIN sys.tables t ON t.[object_id] = p.[object_id]
    JOIN sys.schemas s ON s.[schema_id] = t.[schema_id]
    WHERE t.[is_ms_shipped] = 0
    GROUP BY s.[name], t.[name]
    ORDER BY SUM(CAST(p.[reserved_page_count] AS BIGINT)) DESC`;

export const auditLogPartitionSql = (): Prisma.Sql => Prisma.sql`
    SELECT SUM(CAST(p.[reserved_page_count] AS BIGINT)) * ${PAGE_BYTES} AS [reservedBytes],
           SUM(CASE WHEN p.[index_id] IN (0, 1) THEN p.[row_count] ELSE 0 END) AS [rowCount]
    FROM sys.dm_db_partition_stats p
    WHERE p.[object_id] = OBJECT_ID(N'dbo.AuditLog')`;

export const auditLogCountSql = (): Prisma.Sql => Prisma.sql`SELECT COUNT_BIG(*) AS [rowCount] FROM [dbo].[AuditLog]`;

/** Entries per (UTC) month since `since`, through the `[createdAt]` index. */
export const auditLogMonthlySql = (since: Date): Prisma.Sql => Prisma.sql`
    SELECT YEAR(a.[createdAt]) AS [year], MONTH(a.[createdAt]) AS [month], COUNT_BIG(*) AS [entries]
    FROM [dbo].[AuditLog] a
    WHERE a.[createdAt] >= ${since}
    GROUP BY YEAR(a.[createdAt]), MONTH(a.[createdAt])`;

export const auditLogSinceSql = (since: Date): Prisma.Sql => Prisma.sql`SELECT COUNT_BIG(*) AS [entries] FROM [dbo].[AuditLog] a WHERE a.[createdAt] >= ${since}`;

/** One backup's columns; the device is the first file of its media set (a striped backup has several). */
const backupColumns = Prisma.sql`b.[type], b.[backup_start_date] AS [startedAt], b.[backup_finish_date] AS [finishedAt],
           CAST(b.[backup_size] AS BIGINT) AS [sizeBytes], CAST(b.[compressed_backup_size] AS BIGINT) AS [compressedBytes],
           b.[is_copy_only] AS [copyOnly], b.[is_damaged] AS [damaged],
           (SELECT TOP (1) m.[physical_device_name] FROM msdb.dbo.backupmediafamily m
            WHERE m.[media_set_id] = b.[media_set_id] ORDER BY m.[family_sequence_number]) AS [device]`;

/**
 * Backups of this database that this server took: full, differential and log, finished, and not a row that a RESTORE
 * wrote (restorehistory points at those; they carry the source server's database name and local times). A restored
 * row this server took itself still counts when it is the first row of its backup (`backup_set_uuid`): should a RESTORE
 * point restorehistory at the original row instead of writing a copy, a restore drill on this server must not hide the
 * live database's last full backup.
 */
const backupFilter = Prisma.sql`b.[database_name] = DB_NAME() AND b.[backup_finish_date] IS NOT NULL
      AND (NOT EXISTS (SELECT 1 FROM msdb.dbo.restorehistory r WHERE r.[backup_set_id] = b.[backup_set_id])
           OR (b.[server_name] = @@SERVERNAME AND NOT EXISTS (
               SELECT 1 FROM msdb.dbo.backupset d WHERE d.[backup_set_uuid] = b.[backup_set_uuid] AND d.[backup_set_id] < b.[backup_set_id])))`;

/** The newest full (copy-only included), differential and log backup of this database. */
export const lastBackupsSql = (): Prisma.Sql => Prisma.sql`
    SELECT x.[type], x.[startedAt], x.[finishedAt], x.[sizeBytes], x.[compressedBytes], x.[copyOnly], x.[damaged], x.[device]
    FROM (
        SELECT ${backupColumns},
               ROW_NUMBER() OVER (PARTITION BY b.[type] ORDER BY b.[backup_finish_date] DESC) AS [rn]
        FROM msdb.dbo.backupset b
        WHERE ${backupFilter} AND b.[type] IN ('D', 'I', 'L')
    ) x
    WHERE x.[rn] = 1`;

export const recentBackupsSql = (top: number = RECENT_BACKUPS): Prisma.Sql => Prisma.sql`
    SELECT TOP (${top}) ${backupColumns}
    FROM msdb.dbo.backupset b
    WHERE ${backupFilter} AND b.[type] IN ('D', 'I', 'L')
    ORDER BY b.[backup_finish_date] DESC`;

/** The newest full backups (copy-only included), for the restore drill's backup picker. */
export const recentFullBackupsSql = (top: number = RECENT_FULL_BACKUPS): Prisma.Sql => Prisma.sql`
    SELECT TOP (${top}) ${backupColumns}
    FROM msdb.dbo.backupset b
    WHERE ${backupFilter} AND b.[type] = 'D'
    ORDER BY b.[backup_finish_date] DESC`;

// ── Row mapping ───────────────────────────────────────────────────────────────────────────────────────────────

interface FileRow {
    name: unknown;
    typeDesc: unknown;
    physicalName: unknown;
    allocatedBytes: unknown;
    usedBytes: unknown;
    maxSizePages: unknown;
    growthValue: unknown;
    isPercentGrowth: unknown;
}

const formatGrowthBytes = (bytes: number) => (bytes >= 1024 ** 3 ? `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);

export function toDbFile(row: FileRow): DbFile {
    const typeDesc = toText(row.typeDesc).toUpperCase();
    const maxPages = toNumber(row.maxSizePages);
    const allocatedBytes = toNumber(row.allocatedBytes);
    const growth = toNumber(row.growthValue);
    return {
        name: toText(row.name),
        type: typeDesc === 'ROWS' ? 'data' : typeDesc === 'LOG' ? 'log' : 'other',
        physicalName: toText(row.physicalName),
        allocatedBytes,
        usedBytes: toNullableNumber(row.usedBytes),
        // -1 = unlimited; 0 = no growth (the file stays at its size).
        maxSizeBytes: maxPages === -1 ? null : maxPages === 0 ? allocatedBytes : maxPages * PAGE_BYTES,
        growth: growth === 0 ? 'None' : toBool(row.isPercentGrowth) ? `${growth}%` : formatGrowthBytes(growth * PAGE_BYTES),
    };
}

interface BackupRow {
    type: unknown;
    startedAt: unknown;
    finishedAt: unknown;
    sizeBytes: unknown;
    compressedBytes: unknown;
    copyOnly: unknown;
    damaged: unknown;
    device: unknown;
}

const BACKUP_TYPES: Readonly<Record<string, BackupType>> = { D: 'full', I: 'differential', L: 'log' };

/** A backupset row with its server-local times turned into UTC; null for a type the page doesn't show. */
export function toBackupRecord(row: BackupRow, utcOffsetMinutes: number): BackupRecord | null {
    const type = BACKUP_TYPES[toText(row.type).trim().toUpperCase()];
    const finished = toDate(row.finishedAt);
    if (!type || !finished) return null;
    const started = toDate(row.startedAt) ?? finished;
    return {
        type,
        startedAt: serverLocalToUtc(started, utcOffsetMinutes),
        finishedAt: serverLocalToUtc(finished, utcOffsetMinutes),
        sizeBytes: toNumber(row.sizeBytes),
        compressedBytes: toNullableNumber(row.compressedBytes),
        copyOnly: toBool(row.copyOnly),
        device: toNullableText(row.device),
        damaged: toBool(row.damaged),
    };
}

const monthKey = (year: number, monthIndex: number) => `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

/** First day (UTC) of the month `monthsBack` months before `now`'s. */
export function firstOfMonthUtc(now: Date, monthsBack: number): Date {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
}

// ── Readers ───────────────────────────────────────────────────────────────────────────────────────────────────

export function createSystemHealthReaders(queryRaw: QueryRaw): SystemHealthReaders {
    return {
        async server() {
            const [row] = await queryRaw<Record<string, unknown>>(serverInfoSql());
            return {
                engineEdition: row ? toNullableNumber(row.engineEdition) : null,
                edition: toText(row?.edition),
                productVersion: toText(row?.productVersion),
                databaseName: toText(row?.databaseName),
                recoveryModel: toNullableText(row?.recoveryModel),
                login: toNullableText(row?.login),
                databaseUser: toNullableText(row?.databaseUser),
                utcOffsetMinutes: toNumber(row?.utcOffsetMinutes),
            };
        },

        async files() {
            return (await queryRaw<FileRow>(databaseFilesSql())).map(toDbFile);
        },

        async tables(server) {
            try {
                const rows = await queryRaw<Record<string, unknown>>(biggestTablesSql());
                return {
                    available: true,
                    value: rows.map((r) => {
                        const schema = toText(r.schemaName);
                        const table = toText(r.tableName);
                        return {
                            name: schema && schema !== 'dbo' ? `${schema}.${table}` : table,
                            rows: toNumber(r.rowCount),
                            reservedBytes: toNumber(r.reservedBytes),
                            usedBytes: toNumber(r.usedBytes),
                        };
                    }),
                };
            } catch (err) {
                if (isPermissionError(err)) return { available: false, reason: 'permission', hint: tablesPermissionHint(server.databaseUser) };
                logger.error({ err: (err as Error).message }, 'Biggest tables could not be read');
                return { available: false, reason: 'error' };
            }
        },

        async auditLogSize() {
            try {
                const [row] = await queryRaw<Record<string, unknown>>(auditLogPartitionSql());
                if (row && row.reservedBytes !== null && row.reservedBytes !== undefined) {
                    return { rows: toNumber(row.rowCount), reservedBytes: toNumber(row.reservedBytes) };
                }
            } catch (err) {
                if (!isPermissionError(err)) logger.warn({ err: (err as Error).message }, 'Audit log size could not be read from partition stats');
            }
            const [count] = await queryRaw<Record<string, unknown>>(auditLogCountSql());
            return { rows: toNumber(count?.rowCount), reservedBytes: null };
        },

        async auditLogActivity(now) {
            const since = firstOfMonthUtc(now, AUDIT_MONTHS - 1);
            const [monthlyRows, [last30]] = await Promise.all([
                queryRaw<Record<string, unknown>>(auditLogMonthlySql(since)),
                queryRaw<Record<string, unknown>>(auditLogSinceSql(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000))),
            ]);
            const counts = new Map(monthlyRows.map((r) => [monthKey(toNumber(r.year), toNumber(r.month) - 1), toNumber(r.entries)]));
            const monthly = Array.from({ length: AUDIT_MONTHS }, (_, i) => {
                const first = firstOfMonthUtc(now, AUDIT_MONTHS - 1 - i);
                const month = monthKey(first.getUTCFullYear(), first.getUTCMonth());
                return { month, entries: counts.get(month) ?? 0 };
            });
            return { last30DaysEntries: toNumber(last30?.entries), monthly };
        },

        async backups(server) {
            try {
                const [lastRows, recentRows, recentFullRows] = await Promise.all([
                    queryRaw<BackupRow>(lastBackupsSql()),
                    queryRaw<BackupRow>(recentBackupsSql()),
                    queryRaw<BackupRow>(recentFullBackupsSql()),
                ]);
                const toRecords = (rows: BackupRow[]) => rows.map((r) => toBackupRecord(r, server.utcOffsetMinutes)).filter((r): r is BackupRecord => r !== null);
                const last = toRecords(lastRows);
                const of = (type: BackupType) => last.find((r) => r.type === type) ?? null;
                return {
                    available: true,
                    value: {
                        lastFull: of('full'),
                        lastDifferential: of('differential'),
                        lastLog: of('log'),
                        recent: toRecords(recentRows),
                        recentFull: toRecords(recentFullRows).filter((r) => r.type === 'full'),
                    },
                };
            } catch (err) {
                if (isPermissionError(err)) return { available: false, reason: 'permission', hint: backupsPermissionHint(server.login) };
                logger.error({ err: (err as Error).message }, 'Backup history could not be read from msdb');
                return { available: false, reason: 'error' };
            }
        },
    };
}
