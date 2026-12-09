import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { NOTIFICATION_TYPES, notificationTypeOf } from './notification.catalog.js';
import { NOTIFICATION_KINDS, type NotificationKind } from './notification.kinds.js';

/**
 * Admin › Notifications (admin plan COM-02, Jira CRM-338): the company's defaults per notification type, on top of each
 * user's own choices (My Profile › Notifications). A company setting of the settings registry (Channels and
 * integrations area; versioned saves, audited as Configuration). Frontend `types/notificationCenter.types.ts` mirrors
 * the key and the shape.
 */

export interface NotificationTypeSetting {
    /** Send the generic "Notification" email (types whose catalog email is `switch`; always false otherwise). */
    email: boolean;
    /** Send a browser push to the devices people turned it on for. */
    push: boolean;
    /** Users may turn the type (and its email / push) off on My Profile. */
    userChoice: boolean;
    /** Also notify the recipient's manager (Admin › Users "Reports to"). */
    alsoManager: boolean;
    /** Also notify every active user of these roles (Role ids). */
    alsoRoleIds: number[];
}

/** One entry per type (flat, so the audit diff names the type that changed). */
export type NotificationCenterSettings = Record<NotificationKind, NotificationTypeSetting>;

/** Most roles "Also notify" may name per type. */
export const ALSO_NOTIFY_ROLES_MAX = 20;

/** Built-in defaults of a type: what the CRM did before COM-02 (bell only), with push on for people who allow it. */
export const defaultTypeSetting = (kind: NotificationKind): NotificationTypeSetting => ({
    email: false,
    push: true,
    userChoice: notificationTypeOf(kind).userChoiceDefault,
    alsoManager: false,
    alsoRoleIds: [],
});

export const defaultNotificationCenter = (): NotificationCenterSettings =>
    Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, defaultTypeSetting(kind)])) as NotificationCenterSettings;

const onOff = (label: string) => z.boolean({ error: `${label} must be on or off.` });

const typeSettingSchema = z.object({
    email: onOff('Email'),
    push: onOff('Browser push'),
    userChoice: onOff('Users may turn it off'),
    alsoManager: onOff("Also notify the recipient's manager"),
    alsoRoleIds: z
        .array(z.number({ error: 'Pick roles from the list.' }).int().positive(), { error: 'Pick roles from the list.' })
        .max(ALSO_NOTIFY_ROLES_MAX, { message: `Pick at most ${ALSO_NOTIFY_ROLES_MAX} roles.` })
        .transform((ids) => [...new Set(ids)]),
});

/**
 * A stored or saved value: every known type (a type missing from the value, e.g. one added later, gets its built-in
 * default; an unknown key is dropped), and email forced off where the catalog offers no email switch.
 */
export const notificationCenterSchema = z
    .record(z.string(), z.unknown(), { error: 'Notification settings must be an object.' })
    .transform((value, ctx) => {
        const types = {} as NotificationCenterSettings;
        for (const kind of NOTIFICATION_KINDS) {
            const raw = value[kind];
            if (raw === undefined) {
                types[kind] = defaultTypeSetting(kind);
                continue;
            }
            const parsed = typeSettingSchema.safeParse(raw);
            if (!parsed.success) {
                for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: [kind, ...issue.path] });
                continue;
            }
            types[kind] = { ...parsed.data, email: notificationTypeOf(kind).email === 'switch' && parsed.data.email };
        }
        return types;
    }) satisfies z.ZodType<NotificationCenterSettings, unknown>;

export const NOTIFICATION_CENTER_SETTING = defineSetting<NotificationCenterSettings>({
    key: 'notifications.center',
    area: 'channels',
    label: 'Notifications',
    schema: notificationCenterSchema as unknown as z.ZodType<NotificationCenterSettings>,
    defaultValue: defaultNotificationCenter,
});

/** The settings in force. Never throws: when they can't be read the built-in defaults apply (bell only, as before). */
export async function loadNotificationCenter(): Promise<NotificationCenterSettings> {
    try {
        return await settingsService.read(NOTIFICATION_CENTER_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Notification settings could not be read; the built-in defaults apply');
        return defaultNotificationCenter();
    }
}

/** Types in catalog order (for screens and the audit diff). */
export const NOTIFICATION_TYPE_KINDS: readonly NotificationKind[] = NOTIFICATION_TYPES.map((type) => type.kind);
