import { randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { rateLimitHit, type WindowState } from '../../middlewares/rateLimiter.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { moduleTitle } from '../../services/auditCatalog.js';
import { normalizeIp } from '../../services/auditContext.js';
import type { AdminAreaGrant } from '../roles/adminAreas.js';
import { loadAlertRules, type AlertRules } from './alertRules.setting.js';
import {
    adminGrantedTitle,
    ALERT_SAMPLE_MAX,
    exportSubjectKey,
    failedSignInsTitle,
    gainedAdminAreas,
    gainedAreaLabels,
    gainsAny,
    largeExportTitle,
    virusFoundTitle,
    type GrantedUser,
} from './rules.js';
import { securityAlertService, type RaiseAlertInput } from './securityAlert.service.js';

/**
 * Where the CRM tells the security alerts that something happened (SEC-12), after the change committed. Every function
 * here is best effort: it never throws and never fails the caller's answer.
 *   - failed sign-ins: a Redis counter per IP (`secalert:login-failed:<ip>`) of every failure the sign-in limiter counts
 *     (unknown usernames too, which the audit log leaves out); at the threshold the alert is raised at once. Without
 *     Redis the sweep counts the audited failures instead.
 *   - list exports: audited (EXPORT on `ListExport`) and checked against the large export rule;
 *   - the Audit Log's own export: checked against the large export rule;
 *   - admin access granted: a role change, a new or re-activated user, a role edit or a deleted role whose people moved.
 */

export interface SignalDeps {
    loadRules(): Promise<AlertRules>;
    raise(input: RaiseAlertInput): Promise<unknown>;
    audit(entry: AuditEntry): Promise<void>;
    counter(key: string, windowSeconds: number): Promise<WindowState | null>;
    /** Remembers a known username tried from an IP (for the alert's details); returns those seen in the window. */
    rememberName(key: string, username: string, windowSeconds: number): Promise<string[]>;
    eventId(): string;
    now(): Date;
}

const LOGIN_COUNTER_PREFIX = 'secalert:login-failed:';
const LOGIN_NAMES_PREFIX = 'secalert:login-names:';

async function rememberNameInRedis(key: string, username: string, windowSeconds: number): Promise<string[]> {
    if (!isRedisReady()) return [];
    const results = await redis.multi().sadd(key, username).expire(key, windowSeconds).smembers(key).exec();
    const members = results?.[2]?.[1];
    return Array.isArray(members) ? (members as string[]).slice(0, ALERT_SAMPLE_MAX) : [];
}

const liveDeps: SignalDeps = {
    loadRules: loadAlertRules,
    raise: (input) => securityAlertService.raise(input),
    audit: (entry) => auditService.enqueue(entry),
    counter: rateLimitHit,
    rememberName: rememberNameInRedis,
    eventId: randomUUID,
    now: () => new Date(),
};

async function quietly(what: string, step: () => Promise<unknown>): Promise<void> {
    try {
        await step();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, `Security alerts: ${what} failed`);
    }
}

// ── Failed sign-ins ──────────────────────────────────────────────────────────

/**
 * A sign-in failed in a way the sign-in limiter counts (unknown username, locked account, wrong password). `username`:
 * the account tried when it exists (null for an unknown one: what an attacker types is never stored).
 */
export async function noteFailedSignIn(ipAddress: string | undefined, username: string | null, deps: SignalDeps = liveDeps): Promise<void> {
    await quietly('counting a failed sign-in', async () => {
        const ip = normalizeIp(ipAddress);
        if (!ip) return;
        const rules = await deps.loadRules();
        const { enabled, threshold, windowMinutes } = rules.failedSignIns;
        if (!enabled) return;
        const windowSeconds = windowMinutes * 60;
        const state = await deps.counter(`${LOGIN_COUNTER_PREFIX}${ip}`, windowSeconds);
        // Redis down: the sweep counts the audited failures.
        if (!state) return;
        const names = username ? await deps.rememberName(`${LOGIN_NAMES_PREFIX}${ip}`, username, windowSeconds).catch(() => [username]) : [];
        if (state.count < threshold) return;
        const now = deps.now();
        await deps.raise({
            rule: 'failed_sign_ins',
            subjectKey: ip,
            title: failedSignInsTitle(state.count, ip, windowMinutes),
            details: { ip, windowMinutes, threshold, usernames: names },
            eventCount: state.count,
            windowStart: new Date(now.getTime() - Math.max(0, windowSeconds - state.ttl) * 1000),
            windowEnd: now,
        });
    });
}

// ── Exports ──────────────────────────────────────────────────────────────────

export interface ListExportSignal {
    username: string;
    /** The list's module key (`leads`, `documents`), the same in Admin › Roles and the Audit Log. */
    module: string;
    rows: number;
    total: number;
    truncated: boolean;
    /** `ids`: the selected records; `view`: everything the list's filters keep. */
    selection: 'ids' | 'view';
    /** Which limit cut a truncated export (DAT-05): the role's export limit or the system's. */
    limitedBy?: 'role' | 'system' | null;
    /** The server-built file's format (DAT-05 PR B); absent for the browser-built CSV. */
    format?: 'csv' | 'xlsx' | 'pdf' | 'zip';
    /** The export field set the file used (Admin › Data › Export fields), when one was picked. */
    fieldSet?: string | null;
    /** The saved report the file came from (Reports, RPT-02), when it has a name. */
    report?: string | null;
}

/** A list screen's Export: audited (EXPORT on `ListExport:<module>`), then checked against the large export rule. */
export async function noteListExport(signal: ListExportSignal, deps: SignalDeps = liveDeps): Promise<void> {
    const { module } = signal;
    await quietly('auditing a list export', () =>
        deps.audit({
            entityType: 'ListExport',
            entityId: module,
            action: 'EXPORT',
            changedBy: signal.username,
            changes: { module, rows: signal.rows, total: signal.total, truncated: signal.truncated, selection: signal.selection, ...(signal.limitedBy ? { limitedBy: signal.limitedBy } : {}), ...(signal.format ? { format: signal.format } : {}), ...(signal.fieldSet ? { fieldSet: signal.fieldSet } : {}), ...(signal.report ? { report: signal.report } : {}) },
        }),
    );
    await checkLargeExport({ username: signal.username, module, moduleLabel: moduleTitle(module) ?? module, rows: signal.rows, total: signal.total, truncated: signal.truncated, source: 'list' }, deps);
}

/** The Audit Log's export finished (its EXPORT entry is written): checked against the large export rule. */
export async function noteAuditLogExport(signal: { username: string; exportId: string; rows: number; truncated: boolean }, deps: SignalDeps = liveDeps): Promise<void> {
    await checkLargeExport(
        { username: signal.username, module: 'audit-log', moduleLabel: 'Audit Log', rows: signal.rows, total: signal.rows, truncated: signal.truncated, source: 'audit-log', exportId: signal.exportId },
        deps,
    );
}

async function checkLargeExport(
    e: { username: string; module: string; moduleLabel: string; rows: number; total: number; truncated: boolean; source: 'list' | 'audit-log'; exportId?: string },
    deps: SignalDeps,
): Promise<void> {
    await quietly('checking a large export', async () => {
        const rules = await deps.loadRules();
        if (!rules.largeExport.enabled || e.rows < rules.largeExport.rows) return;
        const now = deps.now();
        await deps.raise({
            rule: 'large_export',
            subjectKey: exportSubjectKey(e.username, e.module),
            title: largeExportTitle(e.moduleLabel, e.rows, e.username),
            details: {
                username: e.username,
                module: e.module,
                moduleLabel: e.moduleLabel,
                rows: e.rows,
                total: e.total,
                truncated: e.truncated,
                threshold: rules.largeExport.rows,
                source: e.source,
                ...(e.exportId ? { exportId: e.exportId } : {}),
            },
            eventCount: e.rows,
            windowStart: now,
            windowEnd: now,
            actor: e.username,
        });
    });
}

// ── Admin access granted ─────────────────────────────────────────────────────

/** One person whose admin areas a change moved from `before` to `after`. */
export interface AdminGrantChange {
    username: string;
    name: string;
    /** Their role after the change. */
    role: string;
    before: AdminAreaGrant;
    after: AdminAreaGrant;
}

export type AdminGrantVia = 'user_role' | 'user_created' | 'user_import' | 'user_activated' | 'role_updated' | 'role_removed';

/** The people of `changes` who gained areas, with the labels of what they gained. Pure. */
export function grantedUsers(changes: readonly AdminGrantChange[]): GrantedUser[] {
    return changes.flatMap((c) => {
        const gained = gainedAdminAreas(c.before, c.after);
        return gainsAny(gained) ? [{ username: c.username, name: c.name || c.username, role: c.role, areas: gainedAreaLabels(gained) }] : [];
    });
}

/**
 * After a committed change: when anyone gained admin areas (or full admin) they didn't hold, one admin_granted alert
 * listing them (at most 20 in the details). `roleEdited`: the role whose areas grew (a role edit), for the title.
 */
export async function noteAdminGrants(
    actor: string,
    changes: readonly AdminGrantChange[],
    context: { via: AdminGrantVia; roleEdited?: string },
    deps: SignalDeps = liveDeps,
): Promise<void> {
    await quietly('checking admin access granted', async () => {
        const users = grantedUsers(changes);
        if (users.length === 0) return;
        const rules = await deps.loadRules();
        if (!rules.adminGranted.enabled) return;
        const eventId = deps.eventId();
        const now = deps.now();
        const listed = users.slice(0, ALERT_SAMPLE_MAX);
        await deps.raise({
            rule: 'admin_granted',
            subjectKey: users.length === 1 ? users[0].username : `${context.via}:${eventId}`,
            eventId,
            title: adminGrantedTitle(listed, { roleEdited: context.roleEdited, userCount: users.length }),
            details: { actor, role: context.roleEdited ?? (new Set(users.map((u) => u.role)).size === 1 ? users[0].role : null), users: listed, userCount: users.length, via: context.via },
            eventCount: users.length,
            windowStart: now,
            windowEnd: now,
            actor,
        });
    });
}

// ── Virus found (CRM-344) ────────────────────────────────────────────────────

export interface VirusFoundSignal {
    /** Where: an upload kind (`opportunities`, `profile-photo`…) or a stored table (`RecordFile`…). */
    kind: string;
    /** "Opportunity document", "Profile photo"… */
    whereLabel: string;
    fileName: string;
    signature: string;
    sizeBytes: number;
    /** Who uploaded it (null: a stored file whose uploader isn't known). */
    username: string | null;
    /** True when the rescan found it in a stored file (downloads now blocked); false for a refused upload. */
    stored: boolean;
    /** `<Table>:<id>` of a stored file. */
    fileRef?: string;
}

/** A virus was found: audited (VIRUS_FOUND on `VirusScan`, CRITICAL) and one virus_found alert per detection. */
export async function noteVirusFound(signal: VirusFoundSignal, deps: SignalDeps = liveDeps): Promise<void> {
    const changes = { kind: signal.kind, fileName: signal.fileName, signature: signal.signature, sizeBytes: signal.sizeBytes, stored: signal.stored };
    await quietly('auditing a virus found', () =>
        deps.audit({ entityType: 'VirusScan', entityId: signal.fileRef ?? signal.kind, action: 'VIRUS_FOUND', changedBy: signal.username ?? 'system', changes, severity: 'CRITICAL' }),
    );
    await quietly('raising a virus found alert', async () => {
        const now = deps.now();
        await deps.raise({
            rule: 'virus_found',
            subjectKey: signal.username ?? signal.fileRef ?? signal.kind,
            eventId: deps.eventId(),
            title: virusFoundTitle(signal.signature, signal.username),
            details: { ...changes, whereLabel: signal.whereLabel, username: signal.username, ...(signal.fileRef ? { fileRef: signal.fileRef } : {}) },
            eventCount: 1,
            windowStart: now,
            windowEnd: now,
            actor: signal.username ?? 'system',
        });
    });
}
