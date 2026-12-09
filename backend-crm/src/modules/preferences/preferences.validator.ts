import { z } from 'zod';
import { ACTIVITY_REMINDERS } from '../activities/activity.schedule.js';
import { requiredDate } from '../../validators/common.js';
import { clearable } from '../profile/profile.validator.js';
import { NOTIFICATION_KINDS } from '../notifications/notification.kinds.js';
import { DEFAULT_REMINDER_NONE, OUT_OF_OFFICE_MESSAGE_MAX } from './preferences.constants.js';

/**
 * PATCH /api/me/preferences (My Profile › Notifications). Every key is optional (keys left out stay as they are; an
 * empty body changes nothing); unknown keys, top-level or nested, are refused. The out-of-office date rules that
 * need today and the stored range (preferences.rules.ts) are applied by the service.
 */

const onOff = (label: string) => z.boolean({ error: `"${label}" must be on or off.` });

/** One type's switches: bell, email, browser push (each optional; left out = unchanged). */
const channelSwitches = z.strictObject(
    { bell: onOff('Bell').optional(), email: onOff('Email').optional(), push: onOff('Browser push').optional() },
    { error: (issue) => (issue.code === 'unrecognized_keys' ? undefined : 'Notification switches must be an object.') },
);

export const preferencesPatchSchema = z.strictObject({
    /** Per notification type (COM-02): only types the admin lets users change (the service refuses the others). */
    notifications: z.partialRecord(z.enum(NOTIFICATION_KINDS, { error: 'Unknown notification type.' }), channelSwitches, { error: 'Notification switches must be an object.' }).optional(),
    morningSummaryEmail: onOff('Morning summary email').optional(),
    /** Email signature (COM-01): long text, no limit; '' / null clears it. */
    emailSignature: clearable(z.string({ error: 'Email signature must be text.' }).trim()),
    /** A reminder label, 'none' (No reminder) or null (company default). */
    defaultReminder: z
        .union([z.enum(ACTIVITY_REMINDERS), z.literal(DEFAULT_REMINDER_NONE)], { error: 'Pick a reminder from the list.' })
        .nullable()
        .optional(),
    /** null clears the range and its message. `message` left out keeps the stored one; '' / null clears it. */
    outOfOffice: z
        .strictObject(
            {
                from: requiredDate('Start Date'),
                to: requiredDate('End Date'),
                message: clearable(
                    z.string({ error: 'Message must be text.' }).trim().max(OUT_OF_OFFICE_MESSAGE_MAX, {
                        message: `Message cannot exceed ${OUT_OF_OFFICE_MESSAGE_MAX} characters.`,
                    }),
                ),
            },
            { error: (issue) => (issue.code === 'unrecognized_keys' ? undefined : 'Out of office needs a Start Date and an End Date.') },
        )
        .nullable()
        .optional(),
});
export type PreferencesPatch = z.infer<typeof preferencesPatchSchema>;
