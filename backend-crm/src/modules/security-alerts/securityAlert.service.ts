import { StatusCodes } from 'http-status-codes';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma, SecurityAlert } from '../../generated/prisma/client.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { MailResult } from '../../services/mail.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { formatExpiry } from '../auth/inviteEmail.render.js';
import { personVars, sendTemplatedMail, type TemplatedMailInput } from '../email/email.templateStore.js';
import { crmUrl } from '../notifications/morningSummary.links.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { usernamesAbove, type RankedPerson } from '../roles/hierarchy.js';
import { adminRoleNames, ensureFresh } from '../roles/roleRegistry.js';
import { runInTransaction } from '../shared/transactions.js';
import { alertPath, AUDIT_LOG_ENTITY_MODULE } from './alertLinks.js';
import { loadAlertRules, type AlertRules } from './alertRules.setting.js';
import {
    eventDedupeKey,
    isPerEventRule,
    alertDedupeKey,
    alertDetailLines,
    alertQuietMinutes,
    alertSeverity,
    PERSONAL_RULES,
    SECURITY_ALERT_RULE_LABELS,
    SUBJECT_KEY_MAX,
    TITLE_MAX,
    type SecurityAlertRule,
    type SecurityAlertSeverity,
    type SecurityAlertStatus,
} from './rules.js';
import { alertIdParamSchema, alertListQuerySchema, resolveAlertBodySchema } from './securityAlert.validator.js';

/**
 * Security alerts (admin plan SEC-12, Jira CRM-223; docs/system-design.md §3.6 "Security alerts"): a rule fires (the
 * sweep, the sign-in counter, an export, an admin grant), `raise` stores one alert per rule and subject per cooldown
 * (sliding: skipped while the subject's last alert of the rule is younger than the cooldown, or than the rule's window
 * when that is longer; the unique dedupeKey absorbs concurrent raises), then, outside any transaction, audits it
 * (SECURITY_ALERT), rings the bell of every
 * Monitoring admin (`security_alert`, a system kind: no preference switch, never muted by quiet mode) and, when the
 * setting says so, emails them (`security_alert` template, essential: past the daily limit). Admins acknowledge and
 * resolve alerts on Admin › Audit Log › Alerts. An alert about what one person did (PERSONAL_RULES) neither reaches nor
 * shows to an admin that person is above.
 *
 * Never raise inside a transaction: `runInTransaction` retries a deadlocked transaction, which would raise twice (the
 * dedupe key would hide the second, but its bell / email would have gone with a rolled-back change).
 */

export interface RaiseAlertInput {
    rule: SecurityAlertRule;
    /** What the rule counted by: an IP, a username, `<username>:<module>`. Per-event rules dedupe by `eventId` instead. */
    subjectKey: string;
    /** admin_granted / virus_found / new_device: the event's own id (each event alerts once). */
    eventId?: string;
    /** A rule that counts a whole day: no second alert about the subject since then, in place of the cooldown. */
    onceSince?: Date;
    title: string;
    /** Counts, window, ip / user / module, sample audit ids (frontend SecurityAlertDetails). */
    details: Record<string, unknown>;
    eventCount: number;
    windowStart: Date;
    windowEnd: Date;
    /** The person whose action raised it (the AuditLog entry's changedBy); `system` when none. */
    actor?: string | null;
}

/** An active, non-group holder of the Monitoring admin area. */
export interface AlertRecipient extends RankedPerson {
    email: string | null;
    firstName: string | null;
    fullName: string;
}

type AlertDb = Pick<TransactionClient, 'securityAlert'>;

export interface SecurityAlertDeps {
    db: AlertDb;
    loadRules(): Promise<AlertRules>;
    recipients(): Promise<AlertRecipient[]>;
    /** The usernames of everybody above somebody. */
    above(person: RankedPerson): string[];
    notify(rows: NotificationInput[]): Promise<unknown>;
    sendMail(key: 'security_alert', input: TemplatedMailInput): Promise<MailResult>;
    /** Outside a transaction (the raise). */
    enqueueAudit(entry: AuditEntry): Promise<void>;
    /** Runs a status change and its audit entry together. */
    transaction<T>(fn: (tx: AlertDb) => Promise<T>): Promise<T>;
    recordAudit(tx: AlertDb, entry: AuditEntry): Promise<void>;
    appUrl(): string;
    now(): Date;
}

export interface SecurityAlertListItem {
    id: number;
    rule: string;
    severity: SecurityAlertSeverity;
    title: string;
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

export interface SecurityAlertDetail extends SecurityAlertListItem {
    details: Record<string, unknown>;
    note: string | null;
}

const iso = (value: Date | null) => (value ? value.toISOString() : null);

function parseDetails(json: string): Record<string, unknown> {
    try {
        const value: unknown = JSON.parse(json);
        return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

export function toAlertListItem(row: SecurityAlert): SecurityAlertListItem {
    return {
        id: row.id,
        rule: row.rule,
        severity: row.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
        title: row.title,
        subjectKey: row.subjectKey,
        eventCount: row.eventCount,
        windowStart: row.windowStart.toISOString(),
        windowEnd: row.windowEnd.toISOString(),
        status: row.status as SecurityAlertStatus,
        acknowledgedBy: row.acknowledgedBy,
        acknowledgedAt: iso(row.acknowledgedAt),
        resolvedBy: row.resolvedBy,
        resolvedAt: iso(row.resolvedAt),
        createdAt: row.createdAt.toISOString(),
    };
}

export const toAlertDetail = (row: SecurityAlert): SecurityAlertDetail => ({ ...toAlertListItem(row), details: parseDetails(row.detailsJson), note: row.note });

/** The counting window of a rule (minutes); 0 for a rule that counts one event (large export, admin grant). */
export function ruleWindowMinutes(rules: AlertRules, rule: SecurityAlertRule): number {
    switch (rule) {
        case 'failed_sign_ins':
            return rules.failedSignIns.windowMinutes;
        case 'mass_deletes':
            return rules.deletes.windowMinutes;
        default:
            return 0;
    }
}

/** Whether a rule is switched on in the setting. */
export function ruleEnabled(rules: AlertRules, rule: SecurityAlertRule): boolean {
    switch (rule) {
        case 'failed_sign_ins':
            return rules.failedSignIns.enabled;
        case 'mass_deletes':
            return rules.deletes.enabled;
        case 'large_export':
            return rules.largeExport.enabled;
        case 'many_records':
            return rules.recordsOpened.enabled;
        case 'new_device':
            return rules.newDevice.enabled;
        case 'admin_granted':
            return rules.adminGranted.enabled;
        case 'virus_found':
            return rules.virusFound.enabled;
    }
}

const lower = (name: string) => name.trim().toLowerCase();
const isAboutOneOf = ({ rule, subjectKey }: Pick<SecurityAlert, 'rule' | 'subjectKey'>, usernames: readonly string[]) => PERSONAL_RULES.some((one) => one === rule) && usernames.some((name) => lower(name) === lower(subjectKey));

const ALERT_NOT_FOUND = 'Security alert not found';
const stateChanged = (status: string) =>
    new HttpError(
        status === 'resolved' ? 'This alert was already resolved by someone else. Refresh to see it.' : 'This alert changed meanwhile. Refresh and try again.',
        StatusCodes.CONFLICT,
        { code: 'ALERT_STATE_CHANGED' },
    );

/** Notification rows of a new alert: one per recipient. Pure. */
export function alertNotifications(alert: Pick<SecurityAlert, 'id' | 'rule' | 'title' | 'eventCount'>, recipients: readonly AlertRecipient[], actor: string): NotificationInput[] {
    const label = SECURITY_ALERT_RULE_LABELS[alert.rule as SecurityAlertRule] ?? 'Security alert';
    return recipients.map((r) => ({
        username: r.username,
        kind: 'security_alert',
        title: `Security alert: ${alert.title}`,
        body: `${label}. Open the Audit Log's Alerts tab to acknowledge or resolve it.`,
        entityModule: AUDIT_LOG_ENTITY_MODULE,
        entityId: String(alert.id),
        actor,
        dedupeKey: `security_alert:${alert.id}:${r.username.toLowerCase()}`,
    }));
}

export function createSecurityAlertService(deps: SecurityAlertDeps) {
    /** Bell, email and audit entry of a stored alert. Each step on its own: one failing doesn't stop the others. */
    async function announce(row: SecurityAlert, input: RaiseAlertInput, rules: AlertRules): Promise<void> {
        const actor = input.actor?.trim() || 'system';
        await deps.enqueueAudit({
            entityType: 'SecurityAlert',
            entityId: String(row.id),
            action: 'SECURITY_ALERT',
            changedBy: actor,
            changes: { rule: row.rule, title: row.title, subjectKey: row.subjectKey, eventCount: row.eventCount },
            severity: row.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
        });
        let recipients: AlertRecipient[] = [];
        try {
            recipients = (await deps.recipients()).filter((recipient) => !isAboutOneOf(row, deps.above(recipient)));
        } catch (err) {
            logger.error({ alertId: row.id, err: (err as Error).message }, 'Security alert recipients could not be read');
            return;
        }
        try {
            await deps.notify(alertNotifications(row, recipients, actor));
        } catch (err) {
            logger.error({ alertId: row.id, err: (err as Error).message }, 'Security alert notifications could not be written');
        }
        if (!rules.emailAdmins) return;
        const lines = alertDetailLines(row.rule, parseDetails(row.detailsJson), row.eventCount);
        const time = formatExpiry(row.createdAt, ENV.BUSINESS_TIMEZONE);
        const alertUrl = crmUrl(deps.appUrl(), alertPath(row.id));
        for (const r of recipients) {
            if (!r.email) continue;
            try {
                await deps.sendMail('security_alert', {
                    to: r.email,
                    toUsername: r.username,
                    vars: { ...personVars(r), title: row.title, ruleLabel: SECURITY_ALERT_RULE_LABELS[row.rule as SecurityAlertRule] ?? row.rule, details: lines.join('\n'), time, alertUrl },
                    dedupeKey: `security_alert:${row.id}:${r.username.toLowerCase()}`,
                    essential: true,
                    deliver: 'queue',
                });
            } catch (err) {
                logger.error({ alertId: row.id, to: r.username, err: (err as Error).message }, 'Security alert email could not be queued');
            }
        }
    }

    /** The alerts that are for `viewer`. */
    const shownTo = (viewer: RankedPerson): Prisma.SecurityAlertWhereInput => {
        const above = deps.above(viewer);
        return above.length ? { NOT: { rule: { in: [...PERSONAL_RULES] }, subjectKey: { in: above } } } : {};
    };

    async function load(params: unknown, viewer: RankedPerson): Promise<SecurityAlert> {
        const { id } = alertIdParamSchema.parse(params);
        const row = await deps.db.securityAlert.findUnique({ where: { id } });
        if (!row || isAboutOneOf(row, deps.above(viewer))) throw HttpError.notFound(ALERT_NOT_FOUND);
        return row;
    }

    return {
        /**
         * Stores and announces an alert. Best effort: never throws (logs). Returns the new alert's id, or null when the
         * rule is off or this rule and subject already alerted within the cooldown (or the rule's window, when longer:
         * the same events still in the sliding window never alert twice).
         */
        async raise(input: RaiseAlertInput): Promise<number | null> {
            try {
                const rules = await deps.loadRules();
                if (!ruleEnabled(rules, input.rule)) return null;
                const now = deps.now();
                const subjectKey = input.subjectKey.slice(0, SUBJECT_KEY_MAX);
                if (!isPerEventRule(input.rule)) {
                    // A sliding cooldown: the bucketed dedupe key below only absorbs concurrent raises.
                    const quietMs = alertQuietMinutes(rules.cooldownMinutes, ruleWindowMinutes(rules, input.rule)) * 60_000;
                    const recent = await deps.db.securityAlert.findFirst({
                        where: { rule: input.rule, subjectKey, createdAt: input.onceSince ? { gte: input.onceSince } : { gt: new Date(now.getTime() - quietMs) } },
                        select: { id: true },
                    });
                    if (recent) return null;
                }
                const dedupeKey =
                    isPerEventRule(input.rule)
                        ? eventDedupeKey(input.rule, input.eventId ?? `${input.subjectKey}:${now.getTime()}`)
                        : alertDedupeKey(input.rule, input.subjectKey, now, rules.cooldownMinutes);
                let row: SecurityAlert;
                try {
                    row = await deps.db.securityAlert.create({
                        data: {
                            rule: input.rule,
                            subjectKey,
                            dedupeKey,
                            severity: alertSeverity(input.rule),
                            title: input.title.slice(0, TITLE_MAX),
                            detailsJson: JSON.stringify(input.details),
                            eventCount: Math.max(0, Math.round(input.eventCount)),
                            windowStart: input.windowStart,
                            windowEnd: input.windowEnd,
                            status: 'open',
                            createdAt: now,
                        },
                    });
                } catch (err) {
                    if (isUniqueViolation(err)) return null;
                    throw err;
                }
                await announce(row, input, rules);
                return row.id;
            } catch (err) {
                logger.error({ rule: input.rule, subjectKey: input.subjectKey, err: (err as Error).message }, 'Security alert could not be raised');
                return null;
            }
        },

        /** `GET /alerts`: newest first, paged. */
        async list(query: unknown, viewer: RankedPerson) {
            const { status, page, pageSize } = alertListQuerySchema.parse(query ?? {});
            const where = { ...(status ? { status } : {}), ...shownTo(viewer) };
            const [rows, total] = await Promise.all([
                deps.db.securityAlert.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
                deps.db.securityAlert.count({ where }),
            ]);
            return { items: rows.map(toAlertListItem), total, page, pageSize };
        },

        /** `GET /alerts/:id` (404 when there is none). */
        async get(params: unknown, viewer: RankedPerson): Promise<SecurityAlertDetail> {
            return toAlertDetail(await load(params, viewer));
        },

        /** `GET /alerts/summary`: the Open alerts tile on Admin › Audit Log. */
        async summary(viewer: RankedPerson): Promise<{ open: number; acknowledged: number }> {
            const shown = shownTo(viewer);
            const [open, acknowledged] = await Promise.all([
                deps.db.securityAlert.count({ where: { status: 'open', ...shown } }),
                deps.db.securityAlert.count({ where: { status: 'acknowledged', ...shown } }),
            ]);
            return { open, acknowledged };
        },

        /**
         * `POST /alerts/:id/acknowledge`: open → acknowledged (audited SECURITY_ALERT_ACK). Already acknowledged: no change.
         * 409 ALERT_STATE_CHANGED when it was resolved meanwhile; 404.
         */
        async acknowledge(params: unknown, actor: Pick<AuthUser, 'username' | 'role'>): Promise<SecurityAlertDetail> {
            const row = await load(params, actor);
            if (row.status === 'acknowledged') return toAlertDetail(row);
            if (row.status !== 'open') throw stateChanged(row.status);
            const now = deps.now();
            const changed = await deps.transaction(async (tx) => {
                const { count } = await tx.securityAlert.updateMany({
                    where: { id: row.id, status: 'open' },
                    data: { status: 'acknowledged', acknowledgedBy: actor.username, acknowledgedAt: now },
                });
                if (count === 0) return false;
                await deps.recordAudit(tx, {
                    entityType: 'SecurityAlert',
                    entityId: String(row.id),
                    action: 'SECURITY_ALERT_ACK',
                    changedBy: actor.username,
                    changes: { rule: row.rule, title: row.title, status: { from: 'open', to: 'acknowledged' } },
                });
                return true;
            });
            const after = await load({ id: row.id }, actor);
            if (!changed && after.status !== 'acknowledged') throw stateChanged(after.status);
            return toAlertDetail(after);
        },

        /**
         * `POST /alerts/:id/resolve { note? }`: open / acknowledged → resolved, with the note (audited
         * SECURITY_ALERT_RESOLVE). 409 ALERT_STATE_CHANGED when it is resolved already; 404.
         */
        async resolve(params: unknown, body: unknown, actor: Pick<AuthUser, 'username' | 'role'>): Promise<SecurityAlertDetail> {
            const { note } = resolveAlertBodySchema.parse(body ?? {});
            let row = await load(params, actor);
            // The update is conditional on the status just read, so the audit entry's `from` is the real one: when
            // another admin acknowledged it meanwhile, re-read and try again (open → acknowledged is the only move that
            // isn't final, so this runs at most twice in practice).
            for (let attempt = 0; attempt < 3; attempt++) {
                const from = row.status;
                if (from === 'resolved') throw stateChanged(from);
                const now = deps.now();
                const current = row;
                const changed = await deps.transaction(async (tx) => {
                    const { count } = await tx.securityAlert.updateMany({
                        where: { id: current.id, status: from },
                        data: { status: 'resolved', resolvedBy: actor.username, resolvedAt: now, note: note ?? null },
                    });
                    if (count === 0) return false;
                    await deps.recordAudit(tx, {
                        entityType: 'SecurityAlert',
                        entityId: String(current.id),
                        action: 'SECURITY_ALERT_RESOLVE',
                        changedBy: actor.username,
                        changes: { rule: current.rule, title: current.title, status: { from, to: 'resolved' }, ...(note ? { note } : {}) },
                    });
                    return true;
                });
                if (changed) return toAlertDetail(await load({ id: current.id }, actor));
                row = await load({ id: current.id }, actor);
            }
            throw stateChanged(row.status);
        },
    };
}

/** Active, non-group users whose role holds the Monitoring admin area (SEC-10), read after a fresh role snapshot. */
export async function monitoringAdmins(): Promise<AlertRecipient[]> {
    await ensureFresh();
    return prisma.user.findMany({
        where: { isActive: true, isGroupUser: false, role: { in: adminRoleNames('monitoring') } },
        select: { username: true, role: true, email: true, firstName: true, fullName: true },
    });
}

export const securityAlertService = createSecurityAlertService({
    db: prisma,
    loadRules: loadAlertRules,
    recipients: monitoringAdmins,
    above: usernamesAbove,
    notify: (rows) => notify(rows),
    sendMail: sendTemplatedMail,
    enqueueAudit: (entry) => auditService.enqueue(entry),
    transaction: (fn) => runInTransaction((tx) => fn(tx)),
    recordAudit: (tx, entry) => auditService.record(tx as TransactionClient, entry),
    appUrl: () => ENV.MAIL.APP_PUBLIC_URL,
    now: () => new Date(),
});

/** Fire-and-forget raise for call sites (never throws, never delays the caller's answer). */
export function raiseSecurityAlert(input: RaiseAlertInput): void {
    void securityAlertService.raise(input);
}
