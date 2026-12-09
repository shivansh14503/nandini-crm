import { StatusCodes } from 'http-status-codes';
import { jobSchedules } from '../jobs/jobSchedules.setting.js';
import { prisma } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { isMailConfigured } from '../../services/mail.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { fromDateOnly } from '../../utils/mappers.js';
import { businessToday } from '../../validators/notInPast.js';
import { invalidateUserLookupCaches } from '../lookups/lookup.service.js';
import { ACCOUNT_NOT_FOUND, lockUser } from '../profile/profile.service.js';
import { runInTransaction } from '../shared/transactions.js';
import { notificationTypeOf } from '../notifications/notification.catalog.js';
import type { NotificationKind } from '../notifications/notification.kinds.js';
import { loadNotificationCenter, type NotificationCenterSettings } from '../notifications/notificationCenter.setting.js';
import {
    NOTIFICATION_CHANNELS,
    parseNotificationChoices,
    PREFERENCE_DEFAULTS,
    serializeNotificationChoices,
    type PreferenceValues,
} from './preferences.constants.js';
import { outOfOfficeRangeOf, PREFERENCE_SELECT, preferenceAuditSnapshot, toPreferencesDto, type PreferenceRow, type PreferencesDto } from './preferences.dto.js';
import { outOfOfficeIssues } from './preferences.rules.js';
import type { PreferencesPatch } from './preferences.validator.js';

/**
 * My Profile › Notifications (/api/me/preferences): the caller's own notification switches, default reminder and out
 * of office. One UserPreference row per user, written on the first save that changes something; no row = defaults.
 * Changes are audited as a User UPDATE (like profile edits).
 */

const OUT_OF_OFFICE_KEYS = ['outOfOfficeFrom', 'outOfOfficeTo', 'outOfOfficeMessage'] as const;

/** Types in the patch that the admin doesn't let users change (refused with a 400). */
export function lockedNotificationKinds(patch: PreferencesPatch, center: NotificationCenterSettings): NotificationKind[] {
    return (Object.keys(patch.notifications ?? {}) as NotificationKind[]).filter((kind) => !center[kind].userChoice);
}

/** The stored values with `patch` applied (keys left out stay as they are). A switch set back to on is dropped. */
export function applyPreferencesPatch(before: PreferenceValues, patch: PreferencesPatch): PreferenceValues {
    const next: PreferenceValues = { ...before };
    if (patch.notifications) {
        const choices = parseNotificationChoices(before.notificationsJson);
        for (const [kind, switches] of Object.entries(patch.notifications) as [NotificationKind, Partial<Record<(typeof NOTIFICATION_CHANNELS)[number], boolean>>][]) {
            const channels = { ...choices[kind] };
            for (const channel of NOTIFICATION_CHANNELS) {
                const value = switches?.[channel];
                if (value === true) delete channels[channel];
                else if (value === false) channels[channel] = false;
            }
            choices[kind] = channels;
        }
        next.notificationsJson = serializeNotificationChoices(choices);
    }
    if (patch.morningSummaryEmail !== undefined) next.emailMorningSummary = patch.morningSummaryEmail;
    if (patch.defaultReminder !== undefined) next.defaultReminder = patch.defaultReminder;
    if (patch.emailSignature !== undefined) next.emailSignature = patch.emailSignature;
    if (patch.outOfOffice === null) {
        next.outOfOfficeFrom = null;
        next.outOfOfficeTo = null;
        next.outOfOfficeMessage = null;
    } else if (patch.outOfOffice !== undefined) {
        next.outOfOfficeFrom = fromDateOnly(patch.outOfOffice.from);
        next.outOfOfficeTo = fromDateOnly(patch.outOfOffice.to);
        if (patch.outOfOffice.message !== undefined) next.outOfOfficeMessage = patch.outOfOffice.message;
    }
    return next;
}

const valuesOf = (row: PreferenceRow): PreferenceValues => {
    const { updatedAt: _updatedAt, ...values } = row;
    return values;
};

const mailSwitches = () => ({ summaryEnabled: jobSchedules().morningSummary.enabled, mailEnabled: isMailConfigured() });

const lockedMessage = (kinds: NotificationKind[]) =>
    `Your admin doesn't let you change ${kinds.map((kind) => `"${notificationTypeOf(kind).label}"`).join(', ')}.`;

export const preferencesService = {
    async get(user: AuthUser): Promise<PreferencesDto> {
        const row = await prisma.user.findUnique({
            where: { id: user.id },
            select: { onLeave: true, email: true, preference: { select: PREFERENCE_SELECT } },
        });
        if (!row) throw HttpError.unauthorized(ACCOUNT_NOT_FOUND);
        const center = await loadNotificationCenter();
        return toPreferencesDto(row.preference, { center, today: businessToday(), onLeave: row.onLeave, email: row.email, ...mailSwitches() });
    },

    /**
     * Applies the caller's changes. The out-of-office rules run against the business day and the stored range (a
     * range saved earlier never blocks a save of something else). Nothing is written or audited when nothing changes.
     */
    async update(user: AuthUser, patch: PreferencesPatch): Promise<PreferencesDto> {
        const today = businessToday();
        const center = await loadNotificationCenter();
        const locked = lockedNotificationKinds(patch, center);
        if (locked.length > 0) {
            throw new HttpError(lockedMessage(locked), StatusCodes.BAD_REQUEST, {
                code: 'VALIDATION_ERROR',
                errors: locked.map((kind) => ({ message: lockedMessage([kind]), path: ['notifications', kind] })) satisfies ApiFieldError[],
            });
        }
        const { account, row, outOfOfficeChanged } = await runInTransaction(async (tx) => {
            await lockUser(tx, user.id);
            const account = await tx.user.findUnique({
                where: { id: user.id },
                select: { onLeave: true, email: true, preference: { select: PREFERENCE_SELECT } },
            });
            if (!account) throw HttpError.unauthorized(ACCOUNT_NOT_FOUND);
            const before = account.preference ? valuesOf(account.preference) : PREFERENCE_DEFAULTS;
            const next = applyPreferencesPatch(before, patch);

            const nextRange = outOfOfficeRangeOf(next);
            const issues = nextRange ? outOfOfficeIssues(nextRange, today, outOfOfficeRangeOf(before)) : [];
            if (issues.length > 0) {
                throw new HttpError(issues[0].message, StatusCodes.BAD_REQUEST, {
                    code: 'VALIDATION_ERROR',
                    errors: issues.map((issue) => ({ message: issue.message, path: ['outOfOffice', issue.path] })) satisfies ApiFieldError[],
                });
            }

            const changes = diffRecords(preferenceAuditSnapshot(before), preferenceAuditSnapshot(next));
            if (Object.keys(changes).length === 0) return { account, row: account.preference, outOfOfficeChanged: false };

            const saved = await tx.userPreference.upsert({
                where: { userId: user.id },
                create: { userId: user.id, ...next },
                update: next,
                select: PREFERENCE_SELECT,
            });
            await auditService.record(tx, { entityType: 'User', entityId: String(user.id), action: 'UPDATE', changedBy: user.username, changes });
            return { account, row: saved, outOfOfficeChanged: OUT_OF_OFFICE_KEYS.some((key) => key in changes) };
        });
        // User lists carry the out-of-office dates ("Out of office until …" in pickers and Admin › Users).
        if (outOfOfficeChanged) await invalidateUserLookupCaches();
        return toPreferencesDto(row, { center, today, onLeave: account.onLeave, email: account.email, ...mailSwitches() });
    },
};
