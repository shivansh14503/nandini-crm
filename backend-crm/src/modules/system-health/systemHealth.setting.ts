import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Storage and backup warnings (admin plan DAT-07 / DAT-08; Admin › Storage & Backups › Warning settings): a company
 * setting of the settings registry (Monitoring area; versioned saves, 409 on a stale screen, audited as Configuration).
 * Read by the hourly check (systemHealth.check.ts) and the Backups tab (`maxAgeHours`). Frontend
 * `types/systemHealth.types.ts` mirrors the key and limits (contractSync.test.ts checks).
 */

export interface HealthWarningSettings {
    /**
     * Warn the Monitoring admins at 70% and 85% of the size limit. `limitGb`: an admin's own limit in whole GB, used on
     * any edition (e.g. a disk budget on Standard); null = automatic, the SQL Server Express cap (10 GB, 50 GB from SQL
     * Server 2025) or none on other editions (CRM-259).
     */
    storage: { enabled: boolean; limitGb: number | null };
    /** Warn when the last full backup is older than `maxAgeHours` (or there is none). */
    backups: { enabled: boolean; maxAgeHours: number };
    /** Email the warning to every Monitoring admin too (the bell always gets it). */
    emailAdmins: boolean;
}

export const HEALTH_WARNING_LIMITS = {
    maxAgeHours: { min: 6, max: 168 },
    /** An admin's own size limit, whole GB. */
    limitGb: { min: 1, max: 100_000 },
} as const;

const int = (label: string, range: { min: number; max: number }) =>
    z
        .number({ error: `${label} must be a number.` })
        .int(`${label} must be a whole number.`)
        .min(range.min, `${label} must be at least ${range.min.toLocaleString('en-IN')}.`)
        .max(range.max, `${label} can be at most ${range.max.toLocaleString('en-IN')}.`);

const { min: MIN_GB, max: MAX_GB } = HEALTH_WARNING_LIMITS.limitGb;
/** An admin's own size limit: whole GB, or null for automatic. */
const limitGbSchema = z
    .number({ error: 'Size limit must be a number of GB.' })
    .int('Size limit must be a whole number of GB.')
    .min(MIN_GB, `Size limit must be at least ${MIN_GB} GB.`)
    .max(MAX_GB, `Size limit can be at most ${MAX_GB.toLocaleString('en-IN')} GB.`)
    .nullable()
    .default(null);

export const healthWarningSettingsSchema = z.object({
    // `limitGb` defaults to null (automatic), so a value stored before CRM-259 (without it) still reads.
    storage: z.object({ enabled: z.boolean(), limitGb: limitGbSchema }),
    backups: z.object({ enabled: z.boolean(), maxAgeHours: int('Maximum backup age', HEALTH_WARNING_LIMITS.maxAgeHours) }),
    emailAdmins: z.boolean(),
}) satisfies z.ZodType<HealthWarningSettings>;

/** Built-in: both warnings on, the size limit automatic (from the edition), a full backup at least every 26 hours (a nightly job plus slack), email on. */
export function defaultHealthWarningSettings(): HealthWarningSettings {
    return { storage: { enabled: true, limitGb: null }, backups: { enabled: true, maxAgeHours: 26 }, emailAdmins: true };
}

export const HEALTH_WARNINGS_SETTING = defineSetting<HealthWarningSettings>({
    key: 'system.healthWarnings',
    area: 'monitoring',
    label: 'Storage and backup warnings',
    schema: healthWarningSettingsSchema,
    defaultValue: defaultHealthWarningSettings,
});

/** The settings in force. Never throws: when they can't be read the built-in ones apply (warnings keep working). */
export async function loadHealthWarningSettings(): Promise<HealthWarningSettings> {
    try {
        return await settingsService.read(HEALTH_WARNINGS_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Storage and backup warning settings could not be read; using the built-in ones');
        return defaultHealthWarningSettings();
    }
}
