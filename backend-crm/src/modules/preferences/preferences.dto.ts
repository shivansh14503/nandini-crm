import type { ActivityReminder } from '../activities/activity.schedule.js';
import { NOTIFICATION_TYPES, type NotificationGroup } from '../notifications/notification.catalog.js';
import type { NotificationKind } from '../notifications/notification.kinds.js';
import type { NotificationCenterSettings } from '../notifications/notificationCenter.setting.js';
import {
    NOTIFICATION_CHANNELS,
    parseNotificationChoices,
    PREFERENCE_DEFAULTS,
    type NotificationChannel,
    type NotificationChoices,
    type PreferenceValues,
} from './preferences.constants.js';
import { isOutOfOfficeOn, type OutOfOfficeRange } from './preferences.rules.js';

/**
 * What /api/me/preferences returns, and the out-of-office every user list carries. No database access here, so pure
 * code and tests can use it. Mirrored by frontend-crm/src/types/preferences.types.ts.
 */

/** UserPreference columns the API reads (no key, no createdAt). */
export const PREFERENCE_SELECT = {
    notificationsJson: true,
    emailMorningSummary: true,
    defaultReminder: true,
    outOfOfficeFrom: true,
    outOfOfficeTo: true,
    outOfOfficeMessage: true,
    emailSignature: true,
    updatedAt: true,
} as const;

export type PreferenceRow = PreferenceValues & { updatedAt: Date };

/** UserPreference columns a user list (lookups, Admin › Users) reads to show "Out of office until …". */
export const OUT_OF_OFFICE_SELECT = { outOfOfficeFrom: true, outOfOfficeTo: true, outOfOfficeMessage: true } as const;

export type OutOfOfficeColumns = Pick<PreferenceValues, 'outOfOfficeFrom' | 'outOfOfficeTo' | 'outOfOfficeMessage'>;

/** A user's out-of-office as user lists show it. The client decides whether it is active on the business day. */
export interface OutOfOfficeDto {
    /** `YYYY-MM-DD`, inclusive. */
    from: string;
    to: string;
    message: string | null;
}

/**
 * A notification type the user may change (Admin › Notifications lets users change it), with the channels the
 * company sends it on and the user's own switches (on unless the user turned one off). With the bell off nothing of
 * the type is sent, whatever the other switches say.
 */
export interface NotificationChoiceDto {
    kind: NotificationKind;
    group: NotificationGroup;
    label: string;
    description: string;
    /** Channels besides the bell that the company sends this type on. */
    channels: { email: boolean; push: boolean };
    values: Record<NotificationChannel, boolean>;
}

export interface PreferencesDto {
    /** Catalog order; empty when the admin lets users change no type. */
    notifications: NotificationChoiceDto[];
    morningSummaryEmail: boolean;
    /** null = company default. */
    defaultReminder: ActivityReminder | 'none' | null;
    /** null when none is set or it has ended; `active` when today is in the range. */
    outOfOffice: (OutOfOfficeDto & { active: boolean }) | null;
    /** The admin On leave switch (read-only here). */
    onLeave: boolean;
    /** Added under emails sent from a record (COM-01); '' when none. */
    emailSignature: string;
    /** '' when the account has none (no email can be sent to them). */
    email: string;
    /** Server switches: the morning summary is scheduled; outgoing email (SMTP) is configured. */
    mail: { summaryEnabled: boolean; mailEnabled: boolean };
    /** null = never saved (every default). */
    updatedAt: string | null;
}

export interface PreferencesDtoContext {
    /** Admin › Notifications in force. */
    center: NotificationCenterSettings;
    /** Business-timezone today, `YYYY-MM-DD`. */
    today: string;
    onLeave: boolean;
    email: string | null;
    summaryEnabled: boolean;
    mailEnabled: boolean;
}

/** `YYYY-MM-DD` of a DATE column (stored at UTC midnight). */
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/** The stored range as days, or null when unset (or half set, which the API never writes). */
export function outOfOfficeRangeOf(pref: Pick<PreferenceValues, 'outOfOfficeFrom' | 'outOfOfficeTo'> | null | undefined): OutOfOfficeRange | null {
    if (!pref?.outOfOfficeFrom || !pref.outOfOfficeTo) return null;
    return { from: dayOf(pref.outOfOfficeFrom), to: dayOf(pref.outOfOfficeTo) };
}

/** The user's out-of-office for user lists (lookups, Admin › Users): null when unset or ended before `today`. */
export function outOfOfficeOf(pref: OutOfOfficeColumns | null | undefined, today: string): OutOfOfficeDto | null {
    const range = outOfOfficeRangeOf(pref);
    if (!range || range.to < today) return null;
    return { ...range, message: pref?.outOfOfficeMessage ?? null };
}

/** Whether the user is out of office on `day` (the morning summary skips them). */
export const isOutOfOfficeToday = (pref: Pick<PreferenceValues, 'outOfOfficeFrom' | 'outOfOfficeTo'> | null | undefined, day: string): boolean =>
    isOutOfOfficeOn(outOfOfficeRangeOf(pref), day);

/** The types the user may change, with the channels offered and the user's values. */
export function notificationChoices(center: NotificationCenterSettings, choices: NotificationChoices): NotificationChoiceDto[] {
    return NOTIFICATION_TYPES.filter((type) => center[type.kind].userChoice).map((type) => {
        const setting = center[type.kind];
        return {
            kind: type.kind,
            group: type.group,
            label: type.label,
            description: type.description,
            channels: { email: type.email === 'switch' && setting.email, push: setting.push },
            values: Object.fromEntries(NOTIFICATION_CHANNELS.map((channel) => [channel, choices[type.kind]?.[channel] ?? true])) as Record<NotificationChannel, boolean>,
        };
    });
}

export function toPreferencesDto(row: PreferenceRow | null, ctx: PreferencesDtoContext): PreferencesDto {
    const values: PreferenceValues = row ?? PREFERENCE_DEFAULTS;
    const outOfOffice = outOfOfficeOf(values, ctx.today);
    return {
        notifications: notificationChoices(ctx.center, parseNotificationChoices(values.notificationsJson)),
        morningSummaryEmail: values.emailMorningSummary,
        defaultReminder: values.defaultReminder as PreferencesDto['defaultReminder'],
        outOfOffice: outOfOffice ? { ...outOfOffice, active: isOutOfOfficeOn(outOfOffice, ctx.today) } : null,
        onLeave: ctx.onLeave,
        emailSignature: values.emailSignature ?? '',
        email: (ctx.email ?? '').trim(),
        mail: { summaryEnabled: ctx.summaryEnabled, mailEnabled: ctx.mailEnabled },
        updatedAt: row ? row.updatedAt.toISOString() : null,
    };
}

/**
 * The stored preferences as the audit diff compares them (dates as `YYYY-MM-DD`; each stored notification choice as
 * `notification.<kind>.<channel>`).
 */
export function preferenceAuditSnapshot(values: PreferenceValues): Record<string, unknown> {
    const choices = parseNotificationChoices(values.notificationsJson);
    const notificationKeys = Object.fromEntries(
        Object.entries(choices).flatMap(([kind, channels]) =>
            NOTIFICATION_CHANNELS.filter((channel) => typeof channels?.[channel] === 'boolean').map((channel) => [`notification.${kind}.${channel}`, channels?.[channel]]),
        ),
    );
    return {
        ...notificationKeys,
        emailMorningSummary: values.emailMorningSummary,
        defaultReminder: values.defaultReminder,
        outOfOfficeFrom: values.outOfOfficeFrom ? dayOf(values.outOfOfficeFrom) : null,
        outOfOfficeTo: values.outOfOfficeTo ? dayOf(values.outOfOfficeTo) : null,
        outOfOfficeMessage: values.outOfOfficeMessage,
        emailSignature: values.emailSignature,
    };
}
