/**
 * Storage & Backups (DAT-07 storage watch, DAT-08 backup status): the contract of `/api/admin/system-health`
 * (backend-crm/src/modules/system-health, docs/api-plan.md) and of the `system.healthWarnings` company setting.
 * Admins of the Monitoring area only. Byte counts are plain numbers; instants are ISO UTC.
 */

/** Database size against the SQL Server Express cap on data files (`no_limit`: not Express). */
export type StorageLevel = 'ok' | 'warning' | 'critical' | 'no_limit';
/** Age of the last full backup (`unknown`: the backup history couldn't be read). */
export type BackupLevel = 'ok' | 'stale' | 'unknown';

/** Percent of the Express cap that raises a warning, and a critical warning (the API uses the same). */
export const STORAGE_WARNING_PERCENT = 70;
export const STORAGE_CRITICAL_PERCENT = 85;

/** Why a section (biggest tables, backup history) has nothing to show. */
export type SectionUnavailableReason = 'permission' | 'error';

/** One warning the hourly check raised (bell + email to the Monitoring admins). */
export interface SystemHealthWarningDto {
    id: number;
    kind: 'storage' | 'backup';
    /** storage: `warning` | `critical`; backup: `stale`. */
    level: 'warning' | 'critical' | 'stale' | (string & {});
    /** e.g. `Database is 72% full (7.2 GB of 10 GB)`, `No full backup for 31 hours`. */
    title: string;
    /** What the check measured (percent, bytes, hours…). */
    details?: Record<string, unknown>;
    /** Monitoring admins notified. */
    recipients: number;
    createdAt: string;
}

// ── GET /storage ────────────────────────────────────────────────────────────

export interface DatabaseFileDto {
    name: string;
    type: 'data' | 'log' | 'other';
    physicalName: string;
    allocatedBytes: number;
    /** null when SQL Server can't say. */
    usedBytes: number | null;
    /** null: may grow without limit. */
    maxSizeBytes: number | null;
    /** e.g. `64 MB`, `10%`, `None`. */
    growth: string;
}

export interface BiggestTableDto {
    name: string;
    rows: number;
    reservedBytes: number;
    usedBytes: number;
}

export interface StorageStatus {
    checkedAt: string;
    database: { name: string; edition: string; productVersion: string; isExpress: boolean };
    /** The Express cap on data files (10 GB); null when the edition has none. */
    limitBytes: number | null;
    percentUsed: number | null;
    level: StorageLevel;
    data: { allocatedBytes: number; usedBytes: number };
    log: { allocatedBytes: number; usedBytes: number };
    files: DatabaseFileDto[];
    /** Needs VIEW DATABASE STATE; `hint` is the GRANT that gives it. */
    tables: { available: boolean; reason?: SectionUnavailableReason; hint?: string; rows: BiggestTableDto[] };
    auditLog: {
        rows: number;
        reservedBytes: number | null;
        last30DaysEntries: number;
        bytesPerMonth: number | null;
        /** Oldest first, `YYYY-MM`. */
        monthly: { month: string; entries: number }[];
    };
    /** Daily snapshots of the last 90 days, oldest first. */
    history: { day: string; dataUsedBytes: number; dataAllocatedBytes: number }[];
    projection: { bytesPerDay: number | null; daysUntilFull: number | null };
    /** Last 10 storage warnings, newest first. */
    warnings: SystemHealthWarningDto[];
}

// ── GET /backups ────────────────────────────────────────────────────────────

export type BackupType = 'full' | 'differential' | 'log';

export const BACKUP_TYPE_LABELS: Record<BackupType, string> = { full: 'Full', differential: 'Differential', log: 'Log' };

export interface BackupDto {
    type: BackupType;
    startedAt: string;
    finishedAt: string;
    sizeBytes: number;
    compressedBytes: number | null;
    copyOnly: boolean;
    device: string | null;
    damaged: boolean;
}

export type RestoreDrillResult = 'passed' | 'failed';

export const RESTORE_DRILL_RESULT_LABELS: Record<RestoreDrillResult, string> = { passed: 'Passed', failed: 'Failed' };

/** The restore drill checklist (backend systemHealth.rules.ts RESTORE_DRILL_STEPS), in order. */
export const RESTORE_DRILL_STEPS = [
    { key: 'pick_backup', label: 'Pick the latest full backup (and the log backups after it)' },
    { key: 'verify', label: 'Run RESTORE VERIFYONLY on the backup file' },
    { key: 'restore_copy', label: 'Restore it to a separate test database (never over the live one)' },
    { key: 'check_data', label: 'Open the test copy: record counts of leads, opportunities and quotations match the live CRM' },
    { key: 'app_smoke', label: 'Point a test copy of the CRM at it and sign in' },
    { key: 'time_it', label: 'Note how long the restore took' },
    { key: 'drop_copy', label: 'Delete the test database afterwards' },
] as const;
export type RestoreDrillStep = (typeof RESTORE_DRILL_STEPS)[number]['key'];

/** A drill is overdue when there is none, or the last one is older than this. */
export const DRILL_OVERDUE_DAYS = 90;
/** Longest restore a drill can log, in minutes (7 days). */
export const RESTORE_MINUTES_MAX = 10_080;
/** Earliest drill date the API accepts. */
export const RESTORE_DRILL_MIN_DAY = '2020-01-01';

export interface RestoreDrillDto {
    id: number;
    /** `YYYY-MM-DD`. */
    performedOn: string;
    result: RestoreDrillResult;
    /** Finish time of the backup that was restored. */
    backupFinishedAt: string | null;
    restoreMinutes: number | null;
    stepsDone: RestoreDrillStep[];
    /** Long text, no limit. */
    note: string | null;
    recordedBy: string;
    recordedByName: string;
    createdAt: string;
}

export interface BackupStatus {
    checkedAt: string;
    /** `SIMPLE`, `FULL` or `BULK_LOGGED`; null when it couldn't be read. */
    recoveryModel: string | null;
    /** false: msdb's backup history couldn't be read (`hint`: the grants that allow it). */
    available: boolean;
    reason?: SectionUnavailableReason;
    hint?: string;
    maxAgeHours: number;
    level: BackupLevel;
    lastFull: BackupDto | null;
    lastDifferential: BackupDto | null;
    lastLog: BackupDto | null;
    fullAgeHours: number | null;
    /** FULL / BULK_LOGGED recovery: log backups are needed to keep the log from filling. */
    logBackupsExpected: boolean;
    /** The 30 most recent backups, newest first. */
    recent: BackupDto[];
    /** The 10 newest full backups, newest first (the restore drill's backup picker; log backups can crowd them out of `recent`). */
    recentFull: BackupDto[];
    drills: { last: RestoreDrillDto | null; recent: RestoreDrillDto[]; overdue: boolean };
    /** Last 10 backup warnings, newest first. */
    warnings: SystemHealthWarningDto[];
}

/** `POST /restore-drills`. */
export interface RestoreDrillInput {
    performedOn: string;
    result: RestoreDrillResult;
    backupFinishedAt?: string;
    restoreMinutes?: number;
    stepsDone: RestoreDrillStep[];
    note?: string;
}

// ── Setting `system.healthWarnings` ─────────────────────────────────────────

export const HEALTH_WARNINGS_SETTING_KEY = 'system.healthWarnings';

export interface HealthWarnings {
    storage: { enabled: boolean };
    backups: { enabled: boolean; maxAgeHours: number };
    /** Email the warning to every Monitoring admin too (the bell always gets it). */
    emailAdmins: boolean;
}

/** Allowed range of `backups.maxAgeHours` (the API checks the same). */
export const HEALTH_WARNING_LIMITS = { maxAgeHours: { min: 6, max: 168 } } as const;

export type SystemHealthTab = 'storage' | 'backups';
export const SYSTEM_HEALTH_TABS: readonly SystemHealthTab[] = ['storage', 'backups'];
