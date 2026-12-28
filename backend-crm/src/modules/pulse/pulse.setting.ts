import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { PULSE_AREA } from './pulse.access.js';
import type { PulseLevelLimits } from './pulse.types.js';

/**
 * Pulse (Jira CRM-685; the Pulse page's Settings tab): whether the CRM records what people have open and for how long,
 * what it records, whether people see their own day, what counts as "needs attention" and as high use, whether and how
 * often their location is recorded (CRM-728), and how long it is kept.
 * Who sees the activity of others is a right of their role (roles/pulseRights.ts). Off until an admin turns it on. A company
 * setting of the settings registry (admin area Pulse; versioned saves, audited as Configuration). Frontend `types/pulse.types.ts` mirrors the key, the shape and the choices.
 */

export interface PulseSettings {
    /** Record at all. Off: nothing is recorded or shown, and what was recorded still ages out. */
    enabled: boolean;
    record: {
        /** Which page and record is open; off: only that the CRM is in use. */
        pages: boolean;
        /** Show the calls, meetings and visits of Activities on the day, and don't call somebody in one idle. */
        meetings: boolean;
        /** Nothing outside the company's business hours (Admin › Business Hours). */
        businessHoursOnly: boolean;
        /** Idle after this long without a click, typing or scrolling. */
        idleAfterMinutes: number;
    };
    /** When somebody needs attention; null = that rule is off. */
    attention: {
        /** Not signed in by this time of a working day. */
        notSignedInBy: string | null;
        idleMinutes: number | null;
        /** Follow-ups, tasks and tickets past their date. */
        lateItems: number | null;
        /** Less than this % of the work done on time, on 2 of the last 3 working days. */
        onTimeBelow: number | null;
    };
    /** From how many minutes active on an average working day on somebody's use of the CRM is high, and medium; less is low. */
    levels: PulseLevelLimits;
    /** The evening email to each manager about the people who report to them. */
    summary: { enabled: boolean; time: string };
    access: {
        /** Everybody sees their own day in My Profile. */
        ownDay: boolean;
    };
    /** Days the stretches of time are kept. Daily totals stay TOTALS_KEPT_DAYS. */
    keep: { detailDays: number };
    /** Where people are while the CRM is open, in business hours only (pulse/location). */
    location: {
        enabled: boolean;
        /** The automatic update. */
        everyMinutes: number;
        keepDays: number;
    };
}

export const IDLE_AFTER_CHOICES = [2, 5, 10, 15] as const;
export const ATTENTION_IDLE_CHOICES = [10, 15, 20, 30, 45, 60] as const;
export const ATTENTION_LATE_CHOICES = [1, 2, 3, 5, 10] as const;
export const ATTENTION_ON_TIME_CHOICES = [50, 60, 70, 80, 90] as const;
/** Every high one is more than every medium one. */
export const LEVEL_HIGH_CHOICES = [90, 120, 180, 240, 300, 360] as const;
export const LEVEL_MEDIUM_CHOICES = [15, 30, 45, 60] as const;
export const DETAIL_DAYS_CHOICES = [30, 60, 90, 180, 365] as const;
export const LOCATION_EVERY_CHOICES = [1, 2, 5, 10, 15, 30, 60] as const;
export const LOCATION_DAYS_CHOICES = [7, 30, 60, 90, 180] as const;
/** The daily totals (PulseDay) are kept a year, or as long as the details when those are kept longer. */
export const TOTALS_KEPT_DAYS = 366;

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const clock = (message: string) => z.string({ error: message }).regex(CLOCK, message);
const DEFAULT_LEVELS: PulseLevelLimits = { highMinutes: 120, mediumMinutes: 30 };
const oneOf = (choices: readonly number[], message: string) => z.number({ error: message }).refine((value) => choices.includes(value), message);

const defaultLocation = (): PulseSettings['location'] => ({ enabled: true, everyMinutes: 15, keepDays: 30 });

export const pulseSettingsSchema = z.object({
    enabled: z.boolean(),
    record: z.object({
        pages: z.boolean(),
        meetings: z.boolean(),
        businessHoursOnly: z.boolean(),
        idleAfterMinutes: oneOf(IDLE_AFTER_CHOICES, 'Pick after how many minutes somebody is idle.'),
    }),
    attention: z.object({
        notSignedInBy: clock('Pick a time such as 11:00.').nullable(),
        idleMinutes: oneOf(ATTENTION_IDLE_CHOICES, 'Pick how long somebody may be idle.').nullable(),
        lateItems: oneOf(ATTENTION_LATE_CHOICES, 'Pick how much late work needs attention.').nullable(),
        onTimeBelow: oneOf(ATTENTION_ON_TIME_CHOICES, 'Pick the share of work done on time.').nullable(),
    }),
    // A setting saved before CRM-729 has none.
    levels: z.object({ highMinutes: oneOf(LEVEL_HIGH_CHOICES, 'Pick from when on use is high.'), mediumMinutes: oneOf(LEVEL_MEDIUM_CHOICES, 'Pick from when on use is medium.') }).default(DEFAULT_LEVELS),
    summary: z.object({ enabled: z.boolean(), time: clock('Pick a time such as 19:00.') }),
    access: z.object({ ownDay: z.boolean() }),
    keep: z.object({ detailDays: oneOf(DETAIL_DAYS_CHOICES, 'Pick how long the details are kept.') }),
    // Settings saved before locations were recorded (CRM-728) have none.
    location: z
        .object({
            enabled: z.boolean(),
            everyMinutes: oneOf(LOCATION_EVERY_CHOICES, 'Pick how often the location updates.'),
            keepDays: oneOf(LOCATION_DAYS_CHOICES, 'Pick how long locations are kept.'),
        })
        .default(defaultLocation),
}) satisfies z.ZodType<PulseSettings>;

export const defaultPulse = (): PulseSettings => ({
    enabled: false,
    record: { pages: true, meetings: true, businessHoursOnly: true, idleAfterMinutes: 5 },
    attention: { notSignedInBy: '11:00', idleMinutes: 20, lateItems: 3, onTimeBelow: 60 },
    levels: { ...DEFAULT_LEVELS },
    summary: { enabled: true, time: '19:00' },
    access: { ownDay: true },
    keep: { detailDays: 90 },
    location: defaultLocation(),
});

export const PULSE_SETTING = defineSetting<PulseSettings>({
    key: 'monitoring.pulse',
    area: PULSE_AREA,
    label: 'Pulse',
    schema: pulseSettingsSchema,
    defaultValue: defaultPulse,
});

/** Whether locations are recorded at all now. */
export const recordsLocation = ({ enabled, location }: Pick<PulseSettings, 'enabled' | 'location'>): boolean => enabled && location.enabled;

/** The setting in force. Never throws: when it can't be read nothing is recorded or shown. */
export async function loadPulse(): Promise<PulseSettings> {
    try {
        return await settingsService.read(PULSE_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Pulse settings could not be read; Pulse is off');
        return defaultPulse();
    }
}
