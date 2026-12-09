import type { NotificationKind } from './notification.types';

/**
 * Admin › Notifications (COM-02): the contract of `GET /api/admin/notifications` and of the `notifications.center`
 * company setting (backend-crm/src/modules/notifications/notificationCenter.setting.ts, notification.catalog.ts).
 */

/** The company setting this page edits. */
export const NOTIFICATION_CENTER_SETTING_KEY = 'notifications.center';

/** Most roles "Also notify" may name per type. */
export const ALSO_NOTIFY_ROLES_MAX = 20;

export interface NotificationTypeSetting {
    /** Send the generic "Notification" email (only types whose catalog email is `switch`). */
    email: boolean;
    /** Send a browser notification to the devices people turned it on for. */
    push: boolean;
    /** Users may turn the type (and its email / browser notification) off on My Profile. */
    userChoice: boolean;
    /** Also notify the recipient's manager. */
    alsoManager: boolean;
    /** Also notify every active user of these roles. */
    alsoRoleIds: number[];
}

export type NotificationCenterSettings = Record<NotificationKind, NotificationTypeSetting>;

/** `switch`: the generic email, switched here; `own`: the type has its own email, set up on `emailHref`; `none`: no email. */
export type NotificationEmailMode = 'switch' | 'own' | 'none';

export interface NotificationTypeDef {
    kind: NotificationKind;
    group: string;
    label: string;
    description: string;
    recipients: string;
    email: NotificationEmailMode;
    emailNote: string | null;
    emailHref: string | null;
    userChoiceDefault: boolean;
}

export interface NotificationCenterOverview {
    types: NotificationTypeDef[];
    roles: { id: number; name: string }[];
    push: { available: boolean; reason: 'no_keys' | 'keys_unreadable' | null; source: 'env' | 'generated' | null };
    mail: { ready: boolean };
}
