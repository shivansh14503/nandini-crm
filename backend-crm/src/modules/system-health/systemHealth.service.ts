import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma, RestoreDrill, SystemHealthWarning } from '../../generated/prisma/client.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { businessToday } from '../../validators/notInPast.js';
import { runInTransaction } from '../shared/transactions.js';
import { createSystemHealthReaders, type AuditLogActivity, type AuditLogSize, type BackupHistory, type BackupRecord, type DbFile, type SectionRead, type ServerInfo, type SystemHealthReaders, type TableUsage } from './systemHealth.queries.js';
import {
    backupAgeHours,
    backupLevel,
    drillOverdue,
    effectiveStorageLimit,
    EXPRESS_ENGINE_EDITION,
    logBackupsExpected,
    normalizeSteps,
    projection,
    storageLevel,
    storagePercent,
    type BackupLevel,
    type RestoreDrillStepKey,
    type StorageLevel,
    type AutomaticStorageLimit,
    type StorageLimitSource,
    type SystemHealthWarningKind,
} from './systemHealth.rules.js';
import { loadHealthWarningSettings, type HealthWarningSettings } from './systemHealth.setting.js';
import { restoreDrillBodySchema } from './systemHealth.validator.js';

/**
 * Admin › Storage & Backups (admin plan DAT-07 / DAT-08, Jira CRM-255 / CRM-256; docs/system-design.md §3.6a):
 *   - `storage()`: how full the database is against its size limit (`effectiveStorageLimit`: an admin's own limit, else
 *     the SQL Server Express cap of 10 GB, 50 GB from SQL Server 2025, else none), files, biggest tables, the audit
 *     log's size and growth, the daily size history (DbSizeSnapshot) with a projection, recent storage warnings;
 *   - `backups()`: the last full / differential / log backup from msdb with the age of the full one against the
 *     `system.healthWarnings` max age, the 30 most recent backups and the 10 newest full ones, restore drills, recent backup warnings;
 *   - `recordDrill()`: logs a restore drill (audited CREATE RestoreDrill).
 * The SQL Server reads (live, not the snapshot) are cached in this process for 60 s so a refresh-happy screen can't
 * hammer the server; what this database stores (history, warnings, drills) is read on every call.
 */

/** In-process cache of the SQL Server reads. */
export const READ_CACHE_MS = 60_000;
const HISTORY_DAYS = 90;
const RECENT_WARNINGS = 10;
const RECENT_DRILLS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SystemHealthWarningDto {
    id: number;
    kind: string;
    level: string;
    title: string;
    details: Record<string, unknown>;
    recipients: number;
    createdAt: string;
}

export interface BackupDto {
    type: BackupRecord['type'];
    startedAt: string;
    finishedAt: string;
    sizeBytes: number;
    compressedBytes: number | null;
    copyOnly: boolean;
    device: string | null;
    damaged: boolean;
}

export interface RestoreDrillDto {
    id: number;
    performedOn: string;
    result: string;
    backupFinishedAt: string | null;
    restoreMinutes: number | null;
    stepsDone: RestoreDrillStepKey[];
    note: string | null;
    recordedBy: string;
    recordedByName: string;
    createdAt: string;
}

interface UnavailableSection {
    available: boolean;
    reason?: 'permission' | 'error';
    hint?: string;
}

export interface StorageStatusDto {
    checkedAt: string;
    database: { name: string; edition: string; productVersion: string; isExpress: boolean };
    /** The limit in force (null: none); the percentage, level, projection and warnings all use it. */
    limitBytes: number | null;
    /** Where `limitBytes` comes from (CRM-259). */
    limitSource: StorageLimitSource;
    /** The edition's own limit ("Automatic": Express 10 GB, 50 GB from SQL Server 2025, else none), also while an admin's limit is in force. */
    automaticLimit: AutomaticStorageLimit;
    percentUsed: number | null;
    level: StorageLevel;
    data: { allocatedBytes: number; usedBytes: number };
    log: { allocatedBytes: number; usedBytes: number };
    files: DbFile[];
    tables: UnavailableSection & { rows: TableUsage[] };
    auditLog: { rows: number; reservedBytes: number | null; last30DaysEntries: number; bytesPerMonth: number | null; monthly: AuditLogActivity['monthly'] };
    history: { day: string; dataUsedBytes: number; dataAllocatedBytes: number }[];
    projection: { bytesPerDay: number | null; daysUntilFull: number | null };
    warnings: SystemHealthWarningDto[];
}

export interface BackupStatusDto extends UnavailableSection {
    checkedAt: string;
    recoveryModel: string | null;
    maxAgeHours: number;
    level: BackupLevel;
    lastFull: BackupDto | null;
    lastDifferential: BackupDto | null;
    lastLog: BackupDto | null;
    fullAgeHours: number | null;
    logBackupsExpected: boolean;
    recent: BackupDto[];
    /** The newest full backups (up to 10), for the restore drill's backup picker. */
    recentFull: BackupDto[];
    drills: { last: RestoreDrillDto | null; recent: RestoreDrillDto[]; overdue: boolean };
    warnings: SystemHealthWarningDto[];
}

/**
 * The figures of one storage reading that the page, the snapshot and the warnings share, against the limit in force
 * (`limitGb`: the admin's own limit of the `system.healthWarnings` setting, null = automatic). Pure.
 */
export function summarizeStorage(server: Pick<ServerInfo, 'engineEdition' | 'productVersion'>, files: readonly DbFile[], limitGb: number | null = null) {
    const isExpress = server.engineEdition === EXPRESS_ENGINE_EDITION;
    const { limitBytes, source: limitSource, automatic: automaticLimit } = effectiveStorageLimit(server, limitGb);
    const sum = (type: DbFile['type'], pick: (f: DbFile) => number) => files.filter((f) => f.type === type).reduce((total, f) => total + pick(f), 0);
    const data = { allocatedBytes: sum('data', (f) => f.allocatedBytes), usedBytes: sum('data', (f) => f.usedBytes ?? f.allocatedBytes) };
    const log = { allocatedBytes: sum('log', (f) => f.allocatedBytes), usedBytes: sum('log', (f) => f.usedBytes ?? 0) };
    return {
        isExpress,
        limitBytes,
        limitSource,
        automaticLimit,
        data,
        log,
        percentUsed: storagePercent(data.usedBytes, limitBytes),
        level: storageLevel(data.usedBytes, limitBytes),
    };
}

export function toBackupDto(record: BackupRecord | null): BackupDto | null {
    if (!record) return null;
    return { ...record, startedAt: record.startedAt.toISOString(), finishedAt: record.finishedAt.toISOString() };
}

function parseJson<T>(json: string, fallback: T, valid: (value: unknown) => boolean): T {
    try {
        const value: unknown = JSON.parse(json);
        return valid(value) ? (value as T) : fallback;
    } catch {
        return fallback;
    }
}

const isRecord = (value: unknown) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function toWarningDto(row: SystemHealthWarning): SystemHealthWarningDto {
    return {
        id: row.id,
        kind: row.kind,
        level: row.level,
        title: row.title,
        details: parseJson<Record<string, unknown>>(row.detailsJson, {}, isRecord),
        recipients: row.recipients,
        createdAt: row.createdAt.toISOString(),
    };
}

export function toDrillDto(row: RestoreDrill, names: ReadonlyMap<string, string>): RestoreDrillDto {
    const steps = parseJson<unknown[]>(row.stepsJson, [], Array.isArray);
    return {
        id: row.id,
        performedOn: toDateOnly(row.performedOn),
        result: row.result,
        backupFinishedAt: row.backupFinishedAt ? row.backupFinishedAt.toISOString() : null,
        restoreMinutes: row.restoreMinutes,
        stepsDone: normalizeSteps(steps.filter((s): s is string => typeof s === 'string')),
        note: row.note,
        recordedBy: row.recordedBy,
        recordedByName: names.get(row.recordedBy.toLowerCase()) ?? row.recordedBy,
        createdAt: row.createdAt.toISOString(),
    };
}

/** A section's availability fields for the DTO. */
function sectionFields<T>(section: SectionRead<T>): UnavailableSection {
    return section.available ? { available: true } : { available: false, reason: section.reason, ...(section.hint ? { hint: section.hint } : {}) };
}

type DrillDb = Pick<TransactionClient, 'restoreDrill'>;
type SystemHealthDb = Pick<TransactionClient, 'dbSizeSnapshot' | 'systemHealthWarning' | 'restoreDrill' | 'user'>;

export interface SystemHealthServiceDeps {
    readers: SystemHealthReaders;
    db: SystemHealthDb;
    loadSettings(): Promise<HealthWarningSettings>;
    /** Runs the drill insert and its audit entry together. */
    transaction<T>(fn: (tx: DrillDb) => Promise<T>): Promise<T>;
    recordAudit(tx: DrillDb, entry: AuditEntry): Promise<void>;
    now(): Date;
    /** Today in the business timezone (`YYYY-MM-DD`). */
    today(): string;
    cacheMs?: number;
}

interface StorageReading {
    checkedAt: Date;
    server: ServerInfo;
    files: DbFile[];
    tables: SectionRead<TableUsage[]>;
    auditSize: AuditLogSize;
    auditActivity: AuditLogActivity;
}

interface BackupReading {
    checkedAt: Date;
    server: ServerInfo;
    history: SectionRead<BackupHistory>;
}

/** A value loaded at most once per `ttlMs` (concurrent callers share the load; a failed load isn't kept). */
function cached<T>(ttlMs: number, clock: () => number) {
    let entry: { at: number; value: Promise<T> } | undefined;
    return (load: () => Promise<T>): Promise<T> => {
        const now = clock();
        if (entry && now - entry.at < ttlMs) return entry.value;
        const value = load();
        const current = { at: now, value };
        entry = current;
        value.catch(() => {
            if (entry === current) entry = undefined;
        });
        return value;
    };
}

export function createSystemHealthService(deps: SystemHealthServiceDeps) {
    const ttl = deps.cacheMs ?? READ_CACHE_MS;
    const clock = () => deps.now().getTime();
    const storageCache = cached<StorageReading>(ttl, clock);
    const backupCache = cached<BackupReading>(ttl, clock);

    async function readStorage(): Promise<StorageReading> {
        const checkedAt = deps.now();
        const server = await deps.readers.server();
        const [files, tables, auditSize, auditActivity] = await Promise.all([
            deps.readers.files(),
            deps.readers.tables(server),
            deps.readers.auditLogSize(),
            deps.readers.auditLogActivity(checkedAt),
        ]);
        return { checkedAt, server, files, tables, auditSize, auditActivity };
    }

    async function readBackups(): Promise<BackupReading> {
        const checkedAt = deps.now();
        const server = await deps.readers.server();
        return { checkedAt, server, history: await deps.readers.backups(server) };
    }

    async function recentWarnings(kind: SystemHealthWarningKind): Promise<SystemHealthWarningDto[]> {
        const rows = await deps.db.systemHealthWarning.findMany({ where: { kind }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: RECENT_WARNINGS });
        return rows.map(toWarningDto);
    }

    async function namesOf(usernames: string[]): Promise<Map<string, string>> {
        const unique = [...new Set(usernames)];
        if (unique.length === 0) return new Map();
        const users = await deps.db.user.findMany({ where: { username: { in: unique } }, select: { username: true, fullName: true } });
        return new Map(users.map((u) => [u.username.toLowerCase(), u.fullName?.trim() || u.username]));
    }

    return {
        /** `GET /storage`. */
        async storage(): Promise<StorageStatusDto> {
            const [reading, settings] = await Promise.all([storageCache(readStorage), deps.loadSettings()]);
            const summary = summarizeStorage(reading.server, reading.files, settings.storage.limitGb);
            const since = new Date(reading.checkedAt.getTime() - HISTORY_DAYS * DAY_MS);
            const [snapshots, warnings] = await Promise.all([
                deps.db.dbSizeSnapshot.findMany({ where: { day: { gte: fromDateOnly(since.toISOString().slice(0, 10)) } }, orderBy: { day: 'asc' } }),
                recentWarnings('storage'),
            ]);
            const history = snapshots.map((s) => ({ day: toDateOnly(s.day), dataUsedBytes: Number(s.dataUsedBytes), dataAllocatedBytes: Number(s.dataAllocatedBytes) }));
            const { auditSize, auditActivity } = reading;
            const bytesPerEntry = auditSize.reservedBytes !== null && auditSize.rows > 0 ? auditSize.reservedBytes / auditSize.rows : null;
            return {
                checkedAt: reading.checkedAt.toISOString(),
                database: {
                    name: reading.server.databaseName,
                    edition: reading.server.edition,
                    productVersion: reading.server.productVersion,
                    isExpress: summary.isExpress,
                },
                limitBytes: summary.limitBytes,
                limitSource: summary.limitSource,
                automaticLimit: summary.automaticLimit,
                percentUsed: summary.percentUsed,
                level: summary.level,
                data: summary.data,
                log: summary.log,
                files: reading.files,
                tables: { ...sectionFields(reading.tables), rows: reading.tables.available ? reading.tables.value : [] },
                auditLog: {
                    rows: auditSize.rows,
                    reservedBytes: auditSize.reservedBytes,
                    last30DaysEntries: auditActivity.last30DaysEntries,
                    bytesPerMonth: bytesPerEntry === null ? null : Math.round(bytesPerEntry * auditActivity.last30DaysEntries),
                    monthly: auditActivity.monthly,
                },
                history,
                projection: projection(history, summary.limitBytes),
                warnings,
            };
        },

        /** `GET /backups`. */
        async backups(): Promise<BackupStatusDto> {
            const [reading, settings, warnings, drillRows] = await Promise.all([
                backupCache(readBackups),
                deps.loadSettings(),
                recentWarnings('backup'),
                deps.db.restoreDrill.findMany({ orderBy: [{ performedOn: 'desc' }, { id: 'desc' }], take: RECENT_DRILLS }),
            ]);
            const names = await namesOf(drillRows.map((d) => d.recordedBy));
            const drills = drillRows.map((d) => toDrillDto(d, names));
            const last = drills[0] ?? null;
            const { history } = reading;
            const maxAgeHours = settings.backups.maxAgeHours;
            const now = deps.now();
            const lastFull = history.available ? history.value.lastFull : null;
            return {
                checkedAt: reading.checkedAt.toISOString(),
                recoveryModel: reading.server.recoveryModel,
                ...sectionFields(history),
                maxAgeHours,
                level: history.available ? backupLevel(lastFull?.finishedAt ?? null, now, maxAgeHours) : 'unknown',
                lastFull: toBackupDto(lastFull),
                lastDifferential: toBackupDto(history.available ? history.value.lastDifferential : null),
                lastLog: toBackupDto(history.available ? history.value.lastLog : null),
                fullAgeHours: backupAgeHours(lastFull?.finishedAt ?? null, now),
                logBackupsExpected: logBackupsExpected(reading.server.recoveryModel),
                recent: history.available ? history.value.recent.map((r) => toBackupDto(r) as BackupDto) : [],
                recentFull: history.available ? history.value.recentFull.map((r) => toBackupDto(r) as BackupDto) : [],
                drills: { last, recent: drills, overdue: drillOverdue(last?.performedOn ?? null, deps.today()) },
                warnings,
            };
        },

        /** `POST /restore-drills` (400 VALIDATION_ERROR on a bad body): stores and audits a restore drill. */
        async recordDrill(body: unknown, actor: Pick<AuthUser, 'username'>): Promise<RestoreDrillDto> {
            const input = restoreDrillBodySchema(deps.today()).parse(body ?? {});
            const stepsDone = normalizeSteps(input.stepsDone);
            const row = await deps.transaction(async (tx) => {
                const created = await tx.restoreDrill.create({
                    data: {
                        performedOn: fromDateOnly(input.performedOn),
                        result: input.result,
                        backupFinishedAt: input.backupFinishedAt ? new Date(input.backupFinishedAt) : null,
                        restoreMinutes: input.restoreMinutes ?? null,
                        stepsJson: JSON.stringify(stepsDone),
                        note: input.note ?? null,
                        recordedBy: actor.username,
                        createdAt: deps.now(),
                    },
                });
                await deps.recordAudit(tx, {
                    entityType: 'RestoreDrill',
                    entityId: String(created.id),
                    action: 'CREATE',
                    changedBy: actor.username,
                    changes: {
                        performedOn: input.performedOn,
                        result: input.result,
                        backupFinishedAt: input.backupFinishedAt ?? null,
                        restoreMinutes: input.restoreMinutes ?? null,
                        stepsDone,
                        ...(input.note ? { note: input.note } : {}),
                    },
                });
                return created;
            });
            return toDrillDto(row, await namesOf([row.recordedBy]));
        },
    };
}

export const systemHealthReaders = createSystemHealthReaders(<T>(query: Prisma.Sql) => prisma.$queryRaw<T[]>(query));

export const systemHealthService = createSystemHealthService({
    readers: systemHealthReaders,
    db: prisma,
    loadSettings: loadHealthWarningSettings,
    transaction: (fn) => runInTransaction((tx) => fn(tx)),
    recordAudit: (tx, entry) => auditService.record(tx as TransactionClient, entry),
    now: () => new Date(),
    today: businessToday,
});
