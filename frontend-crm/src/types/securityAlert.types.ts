/**
 * Security alerts (SEC-12): the contract of `/api/admin/audit-logs/alerts` (backend-crm/src/modules/security-alerts,
 * docs/api-plan.md) and of the `security.alertRules` company setting. Admins of the Monitoring area only.
 */

/** Rules that raise an alert. */
export const SECURITY_ALERT_RULES = ['failed_sign_ins', 'mass_deletes', 'large_export', 'many_records', 'new_device', 'admin_granted', 'virus_found'] as const;
export type SecurityAlertRule = (typeof SECURITY_ALERT_RULES)[number];

export const SECURITY_ALERT_RULE_LABELS: Record<SecurityAlertRule, string> = {
    failed_sign_ins: 'Failed sign-ins',
    mass_deletes: 'Many deletes',
    large_export: 'Large export',
    many_records: 'Many records opened',
    new_device: 'Sign-in from a new device',
    admin_granted: 'Admin access granted',
    virus_found: 'Virus found',
};

/** A rule's label; a rule this build doesn't know yet shows its key. */
export const securityAlertRuleLabel = (rule: string): string => SECURITY_ALERT_RULE_LABELS[rule as SecurityAlertRule] ?? rule;

/** open → acknowledged (someone is looking at it) → resolved (closed, with an optional note). open → resolved too. */
export const SECURITY_ALERT_STATUSES = ['open', 'acknowledged', 'resolved'] as const;
export type SecurityAlertStatus = (typeof SECURITY_ALERT_STATUSES)[number];

export const SECURITY_ALERT_STATUS_LABELS: Record<SecurityAlertStatus, string> = {
    open: 'Open',
    acknowledged: 'Acknowledged',
    resolved: 'Resolved',
};

export type SecurityAlertSeverity = 'WARNING' | 'CRITICAL';

/** admin_granted: the change that granted admin access (backend security-alerts/securityAlert.signals.ts AdminGrantVia). */
export type AdminGrantVia = 'user_role' | 'user_created' | 'user_import' | 'user_activated' | 'role_updated' | 'role_removed';

export const ADMIN_GRANT_VIA_LABELS: Record<AdminGrantVia, string> = {
    user_role: 'Role changed',
    user_created: 'User added',
    user_import: 'Bulk add of users',
    user_activated: 'User reactivated',
    role_updated: 'Role edited',
    role_removed: 'Role deleted (its people moved to another role)',
};

/** One admin who gained admin areas (admin_granted). */
export interface SecurityAlertGrantedUser {
    username: string;
    name: string;
    /** Role name after the change. */
    role: string;
    /** Admin areas gained, as labels (`Users`, `Data`), or `Full admin`. */
    areas: string[];
}

/**
 * What the alert counted (the alert's `detailsJson`). Every field is optional: each rule fills its own.
 * - failed_sign_ins: `ip`, `windowMinutes`, `threshold`, `usernames` (existing accounts tried; an unknown username is
 *   never stored, people sometimes type their password into that box), `sampleAuditIds` (sweep only).
 * - mass_deletes: `username`, `windowMinutes`, `threshold`, `modules` (records deleted per module), `sampleAuditIds`.
 * - large_export: `username`, `module`, `moduleLabel`, `rows`, `total`, `truncated`, `threshold`, `source`, `exportId`
 *   (Audit Log exports).
 * - many_records (CRM-712): `username`, `day`, `threshold`, `timesUsual`, `usual` (records on their usual day, null when
 *   nothing is known of it), `modules`.
 * - new_device (CRM-712): `username`, `device`, `ip`.
 * - admin_granted: `actor`, `role`, `users` (at most 20), `userCount`, `via`.
 * - virus_found (CRM-344): `kind`, `whereLabel`, `fileName`, `signature`, `sizeBytes`, `username`, `stored`, `fileRef`.
 */
export interface SecurityAlertDetails {
    ip?: string | null;
    username?: string | null;
    usernames?: string[];
    windowMinutes?: number;
    threshold?: number;
    modules?: { module: string; label: string; count: number }[];
    module?: string | null;
    moduleLabel?: string | null;
    rows?: number;
    total?: number;
    truncated?: boolean;
    /** many_records: the business day counted (`YYYY-MM-DD`). */
    day?: string;
    usual?: number | null;
    timesUsual?: number;
    /** new_device: `Chrome on Windows`. */
    device?: string;
    /** large_export: `list` (a list screen's Export) or `audit-log` (the Audit Log's export). */
    source?: 'list' | 'audit-log' | (string & {});
    /** large_export from the Audit Log: the export's id. */
    exportId?: string;
    /** admin_granted: who made the change. */
    actor?: string | null;
    role?: string | null;
    users?: SecurityAlertGrantedUser[];
    userCount?: number;
    /** admin_granted: the change that granted it. */
    via?: AdminGrantVia | (string & {});
    /** Ids of up to 20 audit entries the alert counted (newest first). */
    sampleAuditIds?: string[];
    /** virus_found: the virus's name as the scanner reported it. */
    signature?: string;
    fileName?: string;
    /** virus_found: where it was uploaded ("Opportunity document", "Profile photo"…). */
    whereLabel?: string;
    sizeBytes?: number;
    /** virus_found: true = found in a stored file (downloads blocked); false = an upload that was refused. */
    stored?: boolean;
}

/** One row of the Alerts list. Instants are ISO; `time` is `createdAt` in the business timezone. */
export interface SecurityAlertListItem {
    id: number;
    rule: SecurityAlertRule | (string & {});
    severity: SecurityAlertSeverity;
    /** e.g. `6 failed sign-ins from 203.0.113.5 in 10 minutes`. */
    title: string;
    /** `203.0.113.5`, `asha`, `ravi:leads`… what the rule counted by. */
    subjectKey: string;
    eventCount: number;
    windowStart: string;
    windowEnd: string;
    status: SecurityAlertStatus;
    acknowledgedBy: string | null;
    acknowledgedAt: string | null;
    resolvedBy: string | null;
    resolvedAt: string | null;
    createdAt: string;
}

/** `GET /alerts/:id`. */
export interface SecurityAlertDetail extends SecurityAlertListItem {
    details: SecurityAlertDetails;
    /** Resolution note (long text, no limit). */
    note: string | null;
}

/** `GET /alerts?status&page&pageSize`: newest first. */
export interface SecurityAlertPage {
    items: SecurityAlertListItem[];
    total: number;
    page: number;
    pageSize: number;
}

/** `GET /alerts/summary`. */
export interface SecurityAlertSummary {
    open: number;
    acknowledged: number;
}

/** Status pill of the Alerts tab (`all`: no status filter). */
export type SecurityAlertStatusFilter = SecurityAlertStatus | 'all';

// ── Setting `security.alertRules` ────────────────────────────────────────────

export const ALERT_RULES_SETTING_KEY = 'security.alertRules';

export interface AlertRules {
    failedSignIns: { enabled: boolean; threshold: number; windowMinutes: number };
    deletes: { enabled: boolean; threshold: number; windowMinutes: number };
    largeExport: { enabled: boolean; rows: number };
    /** One user opened so many records in a day, and so many times their usual (CRM-712). */
    recordsOpened: { enabled: boolean; records: number; timesUsual: number };
    /** Sign-in from a device and an address the user hasn't used before (CRM-712). */
    newDevice: { enabled: boolean };
    adminGranted: { enabled: boolean };
    /** Virus found in an upload or a stored file (CRM-344). */
    virusFound: { enabled: boolean };
    /** One alert per rule and subject (IP, user…) in this many minutes, or the rule's window when that is longer. */
    cooldownMinutes: number;
    /** Email the alert to every Monitoring admin too (the bell always gets it). */
    emailAdmins: boolean;
}

/**
 * Allowed ranges (the API checks the same). Failed sign-ins have no maximum here: the API refuses more attempts than
 * the sign-in limiter allows in its window (10 unless the server changed it).
 */
export const ALERT_RULE_LIMITS = {
    failedSignInsThreshold: { min: 2, max: null },
    deletesThreshold: { min: 5, max: 10_000 },
    windowMinutes: { min: 1, max: 1440 },
    exportRows: { min: 100, max: 1_000_000 },
    recordsOpened: { min: 20, max: 100_000 },
    timesUsual: { min: 2, max: 50 },
    cooldownMinutes: { min: 5, max: 1440 },
} as const satisfies Record<string, { min: number; max: number | null }>;
