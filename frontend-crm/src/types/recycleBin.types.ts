import type { CrmModuleKey } from './formConfig.types';

/**
 * Admin › Data › Recycle bin (DAT-06, Jira CRM-263). Mirrors backend modules/recycle-bin (contractSync.test.ts checks
 * the setting key and limits).
 */

/** The company setting of how long deleted records stay in the bin (`data.recycleBin`). */
export const RECYCLE_BIN_SETTING_KEY = 'data.recycleBin';
export const PURGE_AFTER_DAYS = { min: 7, max: 3650 } as const;

export interface RecycleBinSettings {
    /** Days after the delete; null = never. */
    purgeAfterDays: number | null;
}

export interface RecycleBinItem {
    id: string;
    module: CrmModuleKey;
    code: string | null;
    name: string;
    secondary: string | null;
    owner: string | null;
    deletedAt: string | null;
    deletedBy: string | null;
    /** When it is deleted for good (null: never). */
    purgeAt: string | null;
}

export interface RecycleBinPage {
    items: RecycleBinItem[];
    total: number;
    page: number;
    limit: number;
    purgeAfterDays: number | null;
}

export interface RecycleBinRestoreOutcome {
    restored: string[];
    failed: { id: string; message: string; code: string | null }[];
}
