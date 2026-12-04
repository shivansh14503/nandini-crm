/**
 * Storage watch and backup status (admin plan DAT-07 / DAT-08, Jira CRM-255 / CRM-256; Admin › Storage & Backups):
 * the pure rules. Levels, the growth projection, warning dedupe keys and quiet periods, titles, the restore drill
 * checklist and the GRANT hints shown when SQL Server refuses a read. No I/O, unit tested (systemHealth.rules.test.ts).
 * Frontend `types/systemHealth.types.ts` mirrors the constants (contractSync.test.ts checks).
 */

const GIB = 1024 ** 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * SQL Server Express caps each database at 10 GB of data (Q27). The cap counts the data (ROWS) files only: the log file
 * doesn't count. SQL Server's "10 GB" is 10 × 1024 MB.
 */
export const EXPRESS_DATA_LIMIT_BYTES = 10 * GIB;
/** `SERVERPROPERTY('EngineEdition')` of Express (the only edition with the cap). */
export const EXPRESS_ENGINE_EDITION = 4;
export const STORAGE_WARNING_PERCENT = 70;
export const STORAGE_CRITICAL_PERCENT = 85;

export const STORAGE_LEVELS = ['ok', 'warning', 'critical', 'no_limit'] as const;
export type StorageLevel = (typeof STORAGE_LEVELS)[number];
export const BACKUP_LEVELS = ['ok', 'stale', 'unknown'] as const;
export type BackupLevel = (typeof BACKUP_LEVELS)[number];

/** SystemHealthWarning.kind / level. */
export const SYSTEM_HEALTH_WARNING_KINDS = ['storage', 'backup'] as const;
export type SystemHealthWarningKind = (typeof SYSTEM_HEALTH_WARNING_KINDS)[number];
export type StorageWarningLevel = 'warning' | 'critical';
export type SystemHealthWarningLevel = StorageWarningLevel | 'stale';

/** Data in use as a percentage of the cap (one decimal); null when there is no cap. */
export function storagePercent(usedBytes: number, limitBytes: number | null): number | null {
    if (!limitBytes || limitBytes <= 0) return null;
    return Math.round((usedBytes / limitBytes) * 1000) / 10;
}

/**
 * How full the data files are against the cap: data USED (pages in use, not the allocated file size) over the limit.
 * `no_limit` when there is no cap (not Express).
 */
export function storageLevel(usedBytes: number, limitBytes: number | null): StorageLevel {
    if (!limitBytes || limitBytes <= 0) return 'no_limit';
    const percent = (usedBytes / limitBytes) * 100;
    if (percent >= STORAGE_CRITICAL_PERCENT) return 'critical';
    if (percent >= STORAGE_WARNING_PERCENT) return 'warning';
    return 'ok';
}

/** Hours since the last full backup (one decimal), or null when there is none. */
export function backupAgeHours(lastFullFinishedAt: Date | null, now: Date): number | null {
    if (!lastFullFinishedAt) return null;
    return Math.round(((now.getTime() - lastFullFinishedAt.getTime()) / HOUR_MS) * 10) / 10;
}

/**
 * `stale` when the last full backup finished more than `maxAgeHours` ago, or there is none on record. `unknown` (the
 * history can't be read) is the caller's to decide.
 */
export function backupLevel(lastFullFinishedAt: Date | null, now: Date, maxAgeHours: number): 'ok' | 'stale' {
    if (!lastFullFinishedAt) return 'stale';
    return now.getTime() - lastFullFinishedAt.getTime() > maxAgeHours * HOUR_MS ? 'stale' : 'ok';
}

/** Log backups only make sense (and are needed to keep the log small) in the FULL and BULK_LOGGED recovery models. */
export const logBackupsExpected = (recoveryModel: string | null | undefined): boolean => {
    const model = (recoveryModel ?? '').toUpperCase();
    return model === 'FULL' || model === 'BULK_LOGGED';
};

// ── Projection ────────────────────────────────────────────────────────────────────────────────────────────────

export interface SizePoint {
    /** `YYYY-MM-DD` (UTC day of the snapshot). */
    day: string;
    dataUsedBytes: number;
}

/** Days of history the projection looks at, and the span it needs before it says anything. */
export const PROJECTION_WINDOW_DAYS = 30;
export const PROJECTION_MIN_SPAN_DAYS = 7;

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);

/**
 * Growth of the data in use per day over the last 30 days of snapshots (first and last reading of that window), and
 * the days left until the cap at that rate. Both null with less than 7 days between the first and last reading;
 * `daysUntilFull` null when there is no cap or the data isn't growing (0 when already at or past the cap).
 */
export function projection(history: readonly SizePoint[], limitBytes: number | null): { bytesPerDay: number | null; daysUntilFull: number | null } {
    const sorted = [...history].filter((p) => Number.isFinite(dayNumber(p.day))).sort((a, b) => dayNumber(a.day) - dayNumber(b.day));
    if (sorted.length < 2) return { bytesPerDay: null, daysUntilFull: null };
    const last = sorted[sorted.length - 1];
    const lastDay = dayNumber(last.day);
    const window = sorted.filter((p) => lastDay - dayNumber(p.day) <= PROJECTION_WINDOW_DAYS);
    const first = window[0];
    const span = lastDay - dayNumber(first.day);
    if (span < PROJECTION_MIN_SPAN_DAYS) return { bytesPerDay: null, daysUntilFull: null };
    const bytesPerDay = Math.round((last.dataUsedBytes - first.dataUsedBytes) / span);
    if (!limitBytes || bytesPerDay <= 0) return { bytesPerDay, daysUntilFull: null };
    const left = limitBytes - last.dataUsedBytes;
    return { bytesPerDay, daysUntilFull: left <= 0 ? 0 : Math.floor(left / bytesPerDay) };
}

// ── Warnings: dedupe keys, quiet periods, titles ──────────────────────────────────────────────────────────────

/** A storage warning of a level is sent at most once a week; a backup warning at most once a day. */
export const STORAGE_QUIET_MS = 7 * DAY_MS;
export const BACKUP_QUIET_MS = DAY_MS;

export const quietMs = (kind: SystemHealthWarningKind): number => (kind === 'storage' ? STORAGE_QUIET_MS : BACKUP_QUIET_MS);

/**
 * The unique key of a warning: `storage:<level>:<7-day bucket>` / `backup:stale:<day bucket>`. The clock buckets only
 * absorb two processes raising at the same moment; the quiet period is the sliding check (`quietBlocks`).
 */
export function warningDedupeKey(kind: SystemHealthWarningKind, level: SystemHealthWarningLevel, now: Date): string {
    return `${kind}:${level}:${Math.floor(now.getTime() / quietMs(kind))}`;
}

const LEVEL_RANK: Readonly<Record<SystemHealthWarningLevel, number>> = { warning: 1, stale: 1, critical: 2 };

/**
 * True when a warning raised inside the quiet period already covers this one: one of the same kind at the same or a
 * higher level. A storage level that RISES (warning → critical) is announced at once, even inside the week of the
 * warning-level one; a level that drops back (critical → warning) inside that week says nothing new.
 */
export function quietBlocks(
    kind: SystemHealthWarningKind,
    level: SystemHealthWarningLevel,
    recent: readonly { level: string; createdAt: Date }[],
    now: Date,
): boolean {
    const since = now.getTime() - quietMs(kind);
    const rank = LEVEL_RANK[level];
    return recent.some((w) => w.createdAt.getTime() > since && (LEVEL_RANK[w.level as SystemHealthWarningLevel] ?? 0) >= rank);
}

/** `7.2 GB`, `640 MB`, `12 KB`, `0 B` (binary units, as SQL Server counts its 10 GB). */
export function formatBytes(bytes: number): string {
    const value = Math.max(0, bytes);
    const units: [number, string][] = [
        [GIB, 'GB'],
        [1024 ** 2, 'MB'],
        [1024, 'KB'],
    ];
    for (const [size, unit] of units) {
        if (value >= size) {
            const n = value / size;
            const text = n >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
            return `${text} ${unit}`;
        }
    }
    return `${Math.round(value)} B`;
}

/** "Database is 72% full (7.2 GB of 10 GB)" (the percentage rounded down, so it never shows a threshold not reached). */
export function storageTitle(usedBytes: number, limitBytes: number): string {
    const percent = Math.floor((usedBytes / limitBytes) * 100);
    return `Database is ${percent}% full (${formatBytes(usedBytes)} of ${formatBytes(limitBytes)})`;
}

/** "No full backup for 31 hours" (days from 3 days on) / "No full backup on record". */
export function backupTitle(ageHours: number | null): string {
    if (ageHours === null) return 'No full backup on record';
    const hours = Math.floor(ageHours);
    if (hours >= 72) return `No full backup for ${Math.floor(hours / 24)} days`;
    return `No full backup for ${hours} hour${hours === 1 ? '' : 's'}`;
}

/** What a warning means and what to do, for the bell and the email. */
export function warningAdvice(kind: SystemHealthWarningKind, level: SystemHealthWarningLevel, neverBackedUp = false): { meaning: string; action: string } {
    if (kind === 'storage') {
        return {
            meaning:
                level === 'critical'
                    ? 'The database is close to the SQL Server Express limit of 10 GB of data. When it is full, saving records, attachments and audit entries fails.'
                    : 'The database is filling up towards the SQL Server Express limit of 10 GB of data. When it is full, saving records, attachments and audit entries fails.',
            action:
                'Open Storage & Backups to see the biggest tables. Remove attachments and files that are no longer needed, plan an archive of old audit log entries, or move the database to a paid SQL Server edition (Standard has no 10 GB limit).',
        };
    }
    return {
        meaning: neverBackedUp
            ? 'SQL Server has no full backup of the CRM database on record. A disk failure or a mistake could lose all CRM data.'
            : 'The last full backup of the CRM database is older than it should be. A disk failure or a mistake could lose the changes made since.',
        action: 'Check the backup job on the database server (SQL Server Agent or the scheduled task that runs it): did it run, and did it fail? Then take a full backup.',
    };
}

/** Bell / email title and short text of a warning cut to the column width. */
export const WARNING_TITLE_MAX = 300;

// ── Restore drills ────────────────────────────────────────────────────────────────────────────────────────────

/** The restore drill checklist, in order (frontend copy in types/systemHealth.types.ts). */
export const RESTORE_DRILL_STEPS = [
    { key: 'pick_backup', label: 'Pick the latest full backup (and the log backups after it)' },
    { key: 'verify', label: 'Run RESTORE VERIFYONLY on the backup file' },
    { key: 'restore_copy', label: 'Restore it to a separate test database (never over the live one)' },
    { key: 'check_data', label: 'Open the test copy: record counts of leads, opportunities and quotations match the live CRM' },
    { key: 'app_smoke', label: 'Point a test copy of the CRM at it and sign in' },
    { key: 'time_it', label: 'Note how long the restore took' },
    { key: 'drop_copy', label: 'Delete the test database afterwards' },
] as const;
export type RestoreDrillStepKey = (typeof RESTORE_DRILL_STEPS)[number]['key'];
export const RESTORE_DRILL_STEP_KEYS = RESTORE_DRILL_STEPS.map((s) => s.key) as [RestoreDrillStepKey, ...RestoreDrillStepKey[]];

export const RESTORE_DRILL_RESULTS = ['passed', 'failed'] as const;
export type RestoreDrillResult = (typeof RESTORE_DRILL_RESULTS)[number];

/** A drill is due again 90 days after the last one. */
export const DRILL_OVERDUE_DAYS = 90;
/** Bounds of a logged drill. */
export const RESTORE_DRILL_LIMITS = { earliestDate: '2020-01-01', restoreMinutes: { min: 0, max: 10_080 } } as const;

/** Overdue when no drill was ever logged or the last one (`YYYY-MM-DD`) is more than 90 days before `today`. */
export function drillOverdue(lastPerformedOn: string | null, today: string): boolean {
    if (!lastPerformedOn) return true;
    return dayNumber(today) - dayNumber(lastPerformedOn) > DRILL_OVERDUE_DAYS;
}

/** Only known step keys, once each, in checklist order. */
export function normalizeSteps(keys: readonly string[]): RestoreDrillStepKey[] {
    const wanted = new Set(keys);
    return RESTORE_DRILL_STEP_KEYS.filter((k) => wanted.has(k));
}

// ── Permission hints ──────────────────────────────────────────────────────────────────────────────────────────

/** A SQL Server identifier in brackets (`]` doubled). */
const bracket = (name: string) => `[${name.replace(/]/g, ']]')}]`;

/** Biggest tables (and the audit log's size) read sys.dm_db_partition_stats, which needs VIEW DATABASE STATE. */
export const tablesPermissionHint = (databaseUser: string | null | undefined): string => `GRANT VIEW DATABASE STATE TO ${bracket(databaseUser?.trim() || '<CRM database user>')};`;

/**
 * The backup history lives in msdb: the CRM's login needs a user there that may read three tables (restorehistory to
 * leave out the rows a RESTORE wrote into backupset).
 */
export function backupsPermissionHint(login: string | null | undefined): string {
    const name = bracket(login?.trim() || '<CRM login>');
    return `USE msdb; CREATE USER ${name} FOR LOGIN ${name}; GRANT SELECT ON dbo.backupset TO ${name}; GRANT SELECT ON dbo.backupmediafamily TO ${name}; GRANT SELECT ON dbo.restorehistory TO ${name};`;
}
