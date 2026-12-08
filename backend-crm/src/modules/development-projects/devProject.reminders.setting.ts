import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Development project reminders (Jira CRM-310, owner's answer Q15; Admin › Development Projects): each one can be
 * switched off. A company setting of the settings registry (Service setup area; versioned saves, audited as
 * Configuration). Frontend `types/developmentProject.types.ts` mirrors the key.
 */

export interface DevProjectReminderSettings {
    /** Remind the creator when a version has waited this many working days for its test. */
    testing: boolean;
    /** Remind the creator and the developer every working day once a running project is past its Expected Close Date. */
    overdue: boolean;
}

/** Working days a version waits for its test before the creator is reminded. */
export const TESTING_REMINDER_WORKING_DAYS = 2;

export const devProjectReminderSettingsSchema = z.object({
    testing: z.boolean({ error: 'Testing reminder must be on or off.' }),
    overdue: z.boolean({ error: 'Overdue reminder must be on or off.' }),
}) satisfies z.ZodType<DevProjectReminderSettings>;

/** Built-in: both on. */
export const defaultDevProjectReminderSettings = (): DevProjectReminderSettings => ({ testing: true, overdue: true });

export const DEV_PROJECT_REMINDERS_SETTING = defineSetting<DevProjectReminderSettings>({
    key: 'developmentProjects.reminders',
    area: 'service',
    label: 'Development project reminders',
    schema: devProjectReminderSettingsSchema,
    defaultValue: defaultDevProjectReminderSettings,
});

/** The settings in force. Never throws: when they can't be read no reminder goes out. */
export async function loadDevProjectReminderSettings(): Promise<DevProjectReminderSettings> {
    try {
        return await settingsService.read(DEV_PROJECT_REMINDERS_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Development project reminder settings could not be read; no reminders go out');
        return { testing: false, overdue: false };
    }
}
