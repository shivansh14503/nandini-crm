import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { personVars, sendTemplatedMail } from '../email/email.templateStore.js';
import { parseNotificationChoices } from '../preferences/preferences.constants.js';
import { pushKeys } from '../push/push.keys.js';
import { sendPush, type PushMessage } from '../push/push.service.js';
import { crmUrl } from './morningSummary.links.js';
import { notificationTypeOf } from './notification.catalog.js';
import { channelsFor, notificationEmailKey, userKey } from './notification.delivery.js';
import type { NotificationInput } from './notification.producer.js';
import { notificationHref } from './notification.service.js';
import { loadNotificationCenter, type NotificationCenterSettings } from './notificationCenter.setting.js';

/**
 * The email and browser push copies of bell notifications (admin plan COM-02, Jira CRM-338), sent once their rows are
 * written (after the commit when the rows were written in a transaction). Per row: the type's switches in Admin ›
 * Notifications, then the recipient's own choices (notification.delivery.ts `channelsFor`). Email goes through the mail
 * queue (template `notification`, deduplicated per notification in EmailLog); push goes to every device the recipient
 * turned it on for (push/push.service.ts). Never throws: a channel that fails only logs.
 */

const USER_SELECT = {
    username: true,
    email: true,
    firstName: true,
    fullName: true,
    isActive: true,
    preference: { select: { notificationsJson: true } },
} as const;

/**
 * Queues the email copies of these (just written) rows and starts their pushes (not waited for). Reads nothing when
 * no type of them uses a channel that works.
 */
export async function deliverChannels(rows: readonly NotificationInput[], center?: NotificationCenterSettings): Promise<void> {
    if (rows.length === 0) return;
    try {
        const settings = center ?? (await loadNotificationCenter());
        const pushOn = (await pushKeys()).keys !== null;
        const candidates = rows.filter((row) => (pushOn && settings[row.kind].push) || (settings[row.kind].email && notificationTypeOf(row.kind).email === 'switch'));
        if (candidates.length === 0) return;

        const users = await prisma.user.findMany({ where: { username: { in: [...new Set(candidates.map((row) => userKey(row.username)))] } }, select: USER_SELECT });
        const byName = new Map(users.map((user) => [userKey(user.username), user]));
        const pushes: { username: string; message: PushMessage }[] = [];

        for (const row of candidates) {
            const user = byName.get(userKey(row.username));
            if (!user?.isActive) continue;
            const plan = channelsFor(row.kind, settings[row.kind], parseNotificationChoices(user.preference?.notificationsJson));
            const path = notificationHref(row.entityModule ?? null, row.entityId ?? null, row.kind);
            if (plan.push && pushOn) pushes.push({ username: user.username, message: { title: row.title, body: row.body ?? '', url: path, tag: row.dedupeKey } });
            if (plan.email && user.email) {
                try {
                    await sendTemplatedMail('notification', {
                        to: user.email,
                        toUsername: user.username,
                        vars: {
                            ...personVars(user),
                            title: row.title,
                            details: row.body?.trim() || row.title,
                            type: notificationTypeOf(row.kind).label,
                            url: crmUrl(ENV.MAIL.APP_PUBLIC_URL, path || '/'),
                        },
                        dedupeKey: notificationEmailKey(row.dedupeKey),
                        deliver: 'queue',
                    });
                } catch (err) {
                    logger.warn({ kind: row.kind, to: user.username, err: (err as Error).message }, 'Notification email could not be queued');
                }
            }
        }
        // Push services can take seconds: the caller doesn't wait for them.
        void sendPush(pushes);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Notification email / push could not be sent');
    }
}
