import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { SystemHealthWarning } from '../../generated/prisma/client.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { MailResult } from '../../services/mail.service.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { formatExpiry } from '../auth/inviteEmail.render.js';
import { personVars, sendTemplatedMail, type TemplatedMailInput } from '../email/email.templateStore.js';
import { crmUrl } from '../notifications/morningSummary.links.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { monitoringAdmins, type AlertRecipient } from '../security-alerts/securityAlert.service.js';
import {
    quietBlocks,
    quietMs,
    WARNING_TITLE_MAX,
    warningAdvice,
    warningDedupeKey,
    type StorageLimitContext,
    type SystemHealthWarningKind,
    type SystemHealthWarningLevel,
} from './systemHealth.rules.js';
import { loadHealthWarningSettings, type HealthWarningSettings } from './systemHealth.setting.js';
import { SYSTEM_HEALTH_ENTITY_MODULE, systemHealthPath } from './systemHealthLinks.js';

/**
 * Storage and backup warnings (DAT-07 / DAT-08): the hourly check (systemHealth.check.ts) calls `raise`, which stores
 * one SystemHealthWarning per kind and level per quiet period (storage a week, backup a day; sliding check on
 * `[kind, createdAt]`, a rise from warning to critical goes out at once; the unique dedupe key only absorbs two
 * processes raising at the same moment), then audits it (CREATE SystemHealthWarning, `system`), rings the bell of every
 * Monitoring admin (`system_health`, a system kind: no preference switch) and, when the `system.healthWarnings` setting
 * says so, emails them (`system_health` template, essential: past the daily limit). Never throws.
 */

export interface RaiseWarningInput {
    kind: SystemHealthWarningKind;
    level: SystemHealthWarningLevel;
    title: string;
    /** The reading behind it (percent, bytes / last full backup, age). */
    details: Record<string, unknown>;
    /** Backup warnings: there is no full backup at all (changes the wording). */
    neverBackedUp?: boolean;
    /** Storage warnings: the limit the reading was measured against (the wording names its size and source). */
    storageLimit?: StorageLimitContext;
}

/** What changes a warning's wording. */
type AdviceContext = Pick<RaiseWarningInput, 'neverBackedUp' | 'storageLimit'>;

type WarningDb = Pick<TransactionClient, 'systemHealthWarning'>;

export interface WarningDeps {
    db: WarningDb;
    loadSettings(): Promise<HealthWarningSettings>;
    recipients(): Promise<AlertRecipient[]>;
    notify(rows: NotificationInput[]): Promise<unknown>;
    sendMail(key: 'system_health', input: TemplatedMailInput): Promise<MailResult>;
    enqueueAudit(entry: AuditEntry): Promise<void>;
    appUrl(): string;
    now(): Date;
}

/** The page tab a warning opens. */
export const warningTab = (kind: SystemHealthWarningKind) => (kind === 'backup' ? 'backups' : 'storage');

/** Bell rows of a new warning: one per recipient. Pure. */
export function warningNotifications(
    warning: Pick<SystemHealthWarning, 'id' | 'kind' | 'level' | 'title'>,
    recipients: readonly AlertRecipient[],
    context: AdviceContext = {},
): NotificationInput[] {
    const kind = warning.kind as SystemHealthWarningKind;
    const { meaning } = warningAdvice(kind, warning.level as SystemHealthWarningLevel, context);
    return recipients.map((r) => ({
        username: r.username,
        kind: 'system_health',
        title: warning.title,
        body: `${meaning} Open Storage & Backups for details.`,
        entityModule: SYSTEM_HEALTH_ENTITY_MODULE,
        entityId: warningTab(kind),
        actor: 'system',
        dedupeKey: `system_health:${warning.id}:${r.username.toLowerCase()}`,
    }));
}

export function createWarningRaiser(deps: WarningDeps) {
    async function announce(row: SystemHealthWarning, input: RaiseWarningInput, recipients: AlertRecipient[], settings: HealthWarningSettings): Promise<void> {
        await deps.enqueueAudit({
            entityType: 'SystemHealthWarning',
            entityId: String(row.id),
            action: 'CREATE',
            changedBy: 'system',
            changes: { kind: row.kind, level: row.level, title: row.title, recipients: row.recipients, ...input.details },
            severity: row.level === 'critical' ? 'CRITICAL' : 'WARNING',
        });
        try {
            await deps.notify(warningNotifications(row, recipients, input));
        } catch (err) {
            logger.error({ warningId: row.id, err: (err as Error).message }, 'System health notifications could not be written');
        }
        if (!settings.emailAdmins) return;
        const { meaning, action } = warningAdvice(input.kind, input.level, input);
        const time = formatExpiry(row.createdAt, ENV.BUSINESS_TIMEZONE);
        const pageUrl = crmUrl(deps.appUrl(), systemHealthPath(warningTab(input.kind)));
        for (const r of recipients) {
            if (!r.email) continue;
            try {
                await deps.sendMail('system_health', {
                    to: r.email,
                    toUsername: r.username,
                    vars: { ...personVars(r), title: row.title, meaning, action, time, pageUrl },
                    dedupeKey: `system_health:${row.id}:${r.username.toLowerCase()}`,
                    essential: true,
                    deliver: 'queue',
                });
            } catch (err) {
                logger.error({ warningId: row.id, to: r.username, err: (err as Error).message }, 'System health email could not be queued');
            }
        }
    }

    return {
        /**
         * Stores and announces a warning. Returns its id, or null when a warning of the kind at the same or a higher
         * level was raised inside the quiet period, another process raised it first, or it failed (logged).
         */
        async raise(input: RaiseWarningInput): Promise<number | null> {
            try {
                const now = deps.now();
                const recent = await deps.db.systemHealthWarning.findMany({
                    where: { kind: input.kind, createdAt: { gt: new Date(now.getTime() - quietMs(input.kind)) } },
                    select: { level: true, createdAt: true },
                });
                if (quietBlocks(input.kind, input.level, recent, now)) return null;
                const settings = await deps.loadSettings();
                let recipients: AlertRecipient[] = [];
                try {
                    recipients = await deps.recipients();
                } catch (err) {
                    logger.error({ kind: input.kind, err: (err as Error).message }, 'System health warning recipients could not be read');
                }
                let row: SystemHealthWarning;
                try {
                    row = await deps.db.systemHealthWarning.create({
                        data: {
                            kind: input.kind,
                            level: input.level,
                            dedupeKey: warningDedupeKey(input.kind, input.level, now),
                            title: input.title.slice(0, WARNING_TITLE_MAX),
                            detailsJson: JSON.stringify(input.details),
                            recipients: recipients.length,
                            createdAt: now,
                        },
                    });
                } catch (err) {
                    if (isUniqueViolation(err)) return null;
                    throw err;
                }
                await announce(row, input, recipients, settings);
                return row.id;
            } catch (err) {
                logger.error({ kind: input.kind, level: input.level, err: (err as Error).message }, 'System health warning could not be raised');
                return null;
            }
        },
    };
}

export const systemHealthWarnings = createWarningRaiser({
    db: prisma,
    loadSettings: loadHealthWarningSettings,
    recipients: monitoringAdmins,
    notify: (rows) => notify(rows),
    sendMail: sendTemplatedMail,
    enqueueAudit: (entry) => auditService.enqueue(entry),
    appUrl: () => ENV.MAIL.APP_PUBLIC_URL,
    now: () => new Date(),
});
