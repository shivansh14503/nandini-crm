import { z } from 'zod';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { addDays } from '../../utils/zonedTime.js';

/**
 * The Renewal Reminder Date is worked out, never typed (CRM-463): a set number of days before the Contract End Date,
 * at 11:00 (business time). An admin sets the number in Form Builder › Contracts › Renewal Rules (module setting
 * `contracts.renewalReminder`, `{ daysBefore }`); without one it is 15.
 */

export const CONTRACT_RENEWAL_SETTING_KEY = 'renewalReminder';
export const DEFAULT_RENEWAL_DAYS_BEFORE = 15;
export const RENEWAL_REMINDER_TIME = '11:00';
export const MAX_RENEWAL_DAYS_BEFORE = 365;

export const renewalReminderSettingSchema = z
    .object({
        daysBefore: z
            .number({ error: 'Days before the End Date must be a number.' })
            .int('Days before the End Date must be a whole number.')
            .min(1, 'Days before the End Date must be at least 1.')
            .max(MAX_RENEWAL_DAYS_BEFORE, `Days before the End Date can be at most ${MAX_RENEWAL_DAYS_BEFORE}.`),
    })
    .strict();

export type RenewalReminderSetting = z.infer<typeof renewalReminderSettingSchema>;

/** The days a stored setting gives; the default for none or an unreadable one. */
export function renewalDaysBeforeFrom(valueJson: string | null | undefined): number {
    if (!valueJson) return DEFAULT_RENEWAL_DAYS_BEFORE;
    try {
        const parsed = renewalReminderSettingSchema.safeParse(JSON.parse(valueJson));
        return parsed.success ? parsed.data.daysBefore : DEFAULT_RENEWAL_DAYS_BEFORE;
    } catch {
        return DEFAULT_RENEWAL_DAYS_BEFORE;
    }
}

/** The admin's days-before setting. */
export async function loadRenewalDaysBefore(db: Pick<typeof prisma | TransactionClient, 'moduleSetting'>): Promise<number> {
    const row = await db.moduleSetting.findUnique({
        where: { module_key: { module: 'contracts', key: CONTRACT_RENEWAL_SETTING_KEY } },
        select: { valueJson: true },
    });
    return renewalDaysBeforeFrom(row?.valueJson);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A contract's Renewal Reminder Date (`YYYY-MM-DDTHH:mm`): `daysBefore` days before `endDate` at 11:00. '' without an
 * End Date, or when that moment has already passed (`now`, the business wall clock), since a reminder can't be in the
 * past; a stored reminder equal to it (`previous`) is kept, so an older contract stays savable.
 */
export function contractRenewalReminder(endDate: string | null | undefined, daysBefore: number, now: string, previous?: string | null): string {
    if (!endDate || !DAY.test(endDate)) return '';
    let day: string;
    try {
        day = addDays(endDate, -daysBefore);
    } catch {
        return '';
    }
    const reminder = `${day}T${RENEWAL_REMINDER_TIME}`;
    if (previous && reminder === previous) return reminder;
    return reminder < now ? '' : reminder;
}
