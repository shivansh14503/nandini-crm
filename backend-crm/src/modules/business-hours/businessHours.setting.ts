import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Business hours (admin plan ORG-02, Jira CRM-264; Admin › Company › Business hours): the company's opening hours per
 * weekday, in the business time zone (`ENV.BUSINESS_TIMEZONE`). One set for the whole company (plan Q30). A company
 * setting of the settings registry (Company area; versioned saves, audited as Configuration). Frontend
 * `types/businessHours.types.ts` mirrors the key, the limits and the default.
 */

/** ISO weekdays as keys: 1 = Monday … 7 = Sunday. */
export const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** One opening window, `HH:mm` wall clocks; `end` may be `24:00` (open until midnight). */
export interface HoursWindow {
    start: string;
    end: string;
}

export interface BusinessHoursSettings {
    /** Opening windows of each weekday, in order; an empty list = closed all day. */
    week: Record<Weekday, HoursWindow[]>;
    /** Active company holidays (Admin › Company › Holidays) are closed days. */
    holidaysClosed: boolean;
}

/** Windows a day may have (a lunch break splits a day in two). */
export const MAX_WINDOWS_PER_DAY = 3;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/** Minutes after midnight of `HH:mm` (`24:00` = 1440). */
export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const windowSchema = z.object({
    start: z.string().regex(TIME, 'Use a time like 09:30.'),
    end: z.string().regex(END, 'Use a time like 18:30 (24:00 for midnight).'),
});

const daySchema = z
    .array(windowSchema)
    .max(MAX_WINDOWS_PER_DAY, `A day can have at most ${MAX_WINDOWS_PER_DAY} opening times.`)
    .superRefine((windows, ctx) => {
        windows.forEach((w, i) => {
            if (minutesOf(w.end) <= minutesOf(w.start)) ctx.addIssue({ code: 'custom', path: [i, 'end'], message: 'Closing time must be after opening time.' });
            const prev = windows[i - 1];
            if (prev && minutesOf(w.start) < minutesOf(prev.end)) ctx.addIssue({ code: 'custom', path: [i, 'start'], message: 'Opening times must be in order and must not overlap.' });
        });
    });

export const businessHoursSettingsSchema = z.object({
    week: z.object(Object.fromEntries(WEEKDAYS.map((d) => [d, daySchema])) as Record<Weekday, typeof daySchema>),
    holidaysClosed: z.boolean(),
}) satisfies z.ZodType<BusinessHoursSettings>;

/** Built-in: Monday to Saturday, 09:00 to 19:00 (the working hours the meeting finder already uses); holidays closed. */
export const defaultBusinessHours = (): BusinessHoursSettings => {
    const open = (): HoursWindow[] => [{ start: '09:00', end: '19:00' }];
    return { week: { '1': open(), '2': open(), '3': open(), '4': open(), '5': open(), '6': open(), '7': [] }, holidaysClosed: true };
};

export const BUSINESS_HOURS_SETTING = defineSetting<BusinessHoursSettings>({
    key: 'company.businessHours',
    area: 'company',
    label: 'Business hours',
    schema: businessHoursSettingsSchema,
    defaultValue: defaultBusinessHours,
});

/** The hours in force. Never throws: when they can't be read the built-in hours apply. */
export async function loadBusinessHours(): Promise<BusinessHoursSettings> {
    try {
        return await settingsService.read(BUSINESS_HOURS_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Business hours could not be read; the built-in hours apply');
        return defaultBusinessHours();
    }
}
