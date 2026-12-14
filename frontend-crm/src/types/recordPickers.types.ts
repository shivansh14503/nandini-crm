/**
 * Record pickers (Jira CRM-496; Admin › Customization › Record Pickers). Mirrors backend
 * modules/record-pickers/recordPickers.setting.ts: the company setting `customization.recordPickers`.
 */

export const RECORD_PICKERS_SETTING_KEY = 'customization.recordPickers';

export interface RecordPickerSettings {
    /** Open on the user's recently viewed records of the module (off: empty until a search). */
    showRecent: boolean;
    /** Records shown: the recently viewed ones and the top matches of a search. */
    resultLimit: number;
}

export const RECORD_PICKER_LIMIT = { min: 1, max: 50 } as const;

/** Built-in: the 5 most recently viewed records, and the top 5 matches. */
export const DEFAULT_RECORD_PICKER_SETTINGS: RecordPickerSettings = { showRecent: true, resultLimit: 5 };
