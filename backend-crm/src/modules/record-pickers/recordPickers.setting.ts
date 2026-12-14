import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Record pickers (Jira CRM-496; Admin › Customization › Record Pickers): what a form's record picker (Select
 * Organization, Contact, Opportunity, Product Catalog, Referral) shows. It never lists the whole module: opened with
 * nothing typed it shows the user's recently viewed records (or nothing, with `showRecent` off), and a search shows the
 * top `resultLimit` matches. A company setting of the settings registry (versioned saves, audited as Configuration);
 * every signed-in user reads it through `GET /api/record-pickers/settings`. Frontend `types/recordPickers.types.ts`
 * mirrors the key and limits.
 */

export interface RecordPickerSettings {
    /** Open on the user's recently viewed records of the module (off: the picker opens empty until a search). */
    showRecent: boolean;
    /** Records shown: the recently viewed ones and the top matches of a search. */
    resultLimit: number;
}

export const RECORD_PICKER_LIMIT = { min: 1, max: 50 } as const;

export const recordPickerSettingsSchema = z.object({
    showRecent: z.boolean({ error: 'Choose whether pickers show recently viewed records.' }),
    resultLimit: z
        .number({ error: 'Records shown must be a number.' })
        .int('Records shown must be a whole number.')
        .min(RECORD_PICKER_LIMIT.min, `Show at least ${RECORD_PICKER_LIMIT.min} record.`)
        .max(RECORD_PICKER_LIMIT.max, `Show at most ${RECORD_PICKER_LIMIT.max} records.`),
}) satisfies z.ZodType<RecordPickerSettings>;

/** Built-in: the 5 most recently viewed records, and the top 5 matches. */
export const defaultRecordPickerSettings = (): RecordPickerSettings => ({ showRecent: true, resultLimit: 5 });

export const RECORD_PICKERS_SETTING = defineSetting<RecordPickerSettings>({
    key: 'customization.recordPickers',
    area: 'customization',
    label: 'Record pickers',
    schema: recordPickerSettingsSchema,
    defaultValue: defaultRecordPickerSettings,
});

/** The settings in force. Never throws: when they can't be read the built-in ones apply. */
export async function loadRecordPickerSettings(): Promise<RecordPickerSettings> {
    try {
        return await settingsService.read(RECORD_PICKERS_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Record picker settings could not be read; using the built-in ones');
        return defaultRecordPickerSettings();
    }
}
