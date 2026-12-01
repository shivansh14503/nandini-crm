import { z } from 'zod';
import { ADMIN_AREA_KEYS } from './settings.registry.js';

export const settingKeyParamSchema = z.object({ key: z.string().trim().min(1).max(80) });

export const listSettingsQuerySchema = z.object({ area: z.enum(ADMIN_AREA_KEYS).optional() });

/**
 * The version the admin's screen was showing: `null` when the setting was never saved (it shows the default), else
 * the stored version. A newer stored version is a 409, so one admin can't silently overwrite another's change.
 */
const clientVersion = z.number().int().min(1).nullable();

/** PUT body: the whole value (validated against the setting's own schema by the service). */
export const saveSettingSchema = z.object({ value: z.unknown(), clientVersion });

/** DELETE body: back to the default. */
export const resetSettingSchema = z.object({ clientVersion });
