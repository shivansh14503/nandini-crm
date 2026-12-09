import { NOTIFICATION_KINDS, type NotificationKind } from '../notifications/notification.kinds.js';

/**
 * My Profile › Notifications: the user's own notification choices and the limits of the user's preferences. Pure.
 * Frontend types/preferences.types.ts mirrors NOTIFICATION_CHANNELS; contractSync.test.ts checks the two agree.
 */

/** Where a notification reaches a user (COM-02): the navbar bell, the generic notification email, browser push. */
export const NOTIFICATION_CHANNELS = ['bell', 'email', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/**
 * A user's own choices per notification type and channel (`UserPreference.notificationsJson`): only what the user
 * changed is stored; a channel left out follows the company (on). They count only for types Admin › Notifications
 * lets users change (notification.delivery.ts). Turning the bell off turns the whole type off.
 */
export type NotificationChoices = Partial<Record<NotificationKind, Partial<Record<NotificationChannel, boolean>>>>;

const KNOWN_KINDS: ReadonlySet<string> = new Set(NOTIFICATION_KINDS);

/** The stored JSON as choices: unknown kinds, unknown channels and non-booleans are dropped; bad JSON reads as none. */
export function parseNotificationChoices(json: string | null | undefined): NotificationChoices {
    if (!json) return {};
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        return {};
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const choices: NotificationChoices = {};
    for (const [kind, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!KNOWN_KINDS.has(kind) || !value || typeof value !== 'object') continue;
        const channels: Partial<Record<NotificationChannel, boolean>> = {};
        for (const channel of NOTIFICATION_CHANNELS) {
            const on = (value as Record<string, unknown>)[channel];
            if (typeof on === 'boolean') channels[channel] = on;
        }
        if (Object.keys(channels).length > 0) choices[kind as NotificationKind] = channels;
    }
    return choices;
}

/** The JSON to store (kinds and channels in a fixed order, so equal choices compare equal), or null when none. */
export function serializeNotificationChoices(choices: NotificationChoices): string | null {
    const ordered: Record<string, Record<string, boolean>> = {};
    for (const kind of NOTIFICATION_KINDS) {
        const channels = choices[kind];
        if (!channels) continue;
        const kept = Object.fromEntries(NOTIFICATION_CHANNELS.filter((c) => typeof channels[c] === 'boolean').map((c) => [c, channels[c] as boolean]));
        if (Object.keys(kept).length > 0) ordered[kind] = kept;
    }
    return Object.keys(ordered).length > 0 ? JSON.stringify(ordered) : null;
}

/** `defaultReminder` value for "No reminder" (NULL means "Company default"). */
export const DEFAULT_REMINDER_NONE = 'none';
/** Longest out-of-office range, in days, both ends included. */
export const OUT_OF_OFFICE_MAX_DAYS = 365;
/** Longest out-of-office message, in characters (UserPreference.outOfOfficeMessage is NVARCHAR(200)). */
export const OUT_OF_OFFICE_MESSAGE_MAX = 200;

/** A user's stored preferences as the API reads them (a UserPreference row without its keys and timestamps). */
export interface PreferenceValues {
    /** NotificationChoices as JSON; null = none (every channel follows the company). */
    notificationsJson: string | null;
    emailMorningSummary: boolean;
    /** An ACTIVITY_REMINDERS label, 'none', or null (company default). */
    defaultReminder: string | null;
    /** UTC midnight of inclusive business days; both set or both null. */
    outOfOfficeFrom: Date | null;
    outOfOfficeTo: Date | null;
    outOfOfficeMessage: string | null;
    /** Added under emails sent from a record (COM-01); plain text, no limit. */
    emailSignature: string | null;
}

/** What a user without a UserPreference row has: the behaviour before Profile Phase 3. */
export const PREFERENCE_DEFAULTS: Readonly<PreferenceValues> = Object.freeze({
    notificationsJson: null,
    emailMorningSummary: true,
    defaultReminder: null,
    outOfOfficeFrom: null,
    outOfOfficeTo: null,
    outOfOfficeMessage: null,
    emailSignature: null,
});
