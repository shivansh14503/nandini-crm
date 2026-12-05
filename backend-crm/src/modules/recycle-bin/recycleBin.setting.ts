import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Recycle bin (admin plan DAT-06, Jira CRM-263; Admin › Data › Recycle bin › Settings): how long a deleted record stays
 * in the bin before it is deleted for good. A company setting of the settings registry (Data area; versioned saves, 409
 * on a stale screen, audited as Configuration). Frontend `types/recycleBin.types.ts` mirrors the key and limits.
 */

export interface RecycleBinSettings {
    /** Days after the delete; null = never (records stay in the bin until someone restores them). */
    purgeAfterDays: number | null;
}

export const PURGE_AFTER_DAYS = { min: 7, max: 3650 } as const;

export const recycleBinSettingsSchema = z.object({
    purgeAfterDays: z
        .number({ error: 'Days must be a number.' })
        .int('Days must be a whole number.')
        .min(PURGE_AFTER_DAYS.min, `Keep deleted records at least ${PURGE_AFTER_DAYS.min} days.`)
        .max(PURGE_AFTER_DAYS.max, `Days can be at most ${PURGE_AFTER_DAYS.max.toLocaleString('en-IN')}.`)
        .nullable(),
}) satisfies z.ZodType<RecycleBinSettings>;

/** Built-in: never purge. */
export const defaultRecycleBinSettings = (): RecycleBinSettings => ({ purgeAfterDays: null });

export const RECYCLE_BIN_SETTING = defineSetting<RecycleBinSettings>({
    key: 'data.recycleBin',
    area: 'data',
    label: 'Recycle bin',
    schema: recycleBinSettingsSchema,
    defaultValue: defaultRecycleBinSettings,
});

/** The settings in force. Never throws: when they can't be read nothing is purged. */
export async function loadRecycleBinSettings(): Promise<RecycleBinSettings> {
    try {
        return await settingsService.read(RECYCLE_BIN_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Recycle bin settings could not be read; nothing is purged');
        return defaultRecycleBinSettings();
    }
}
