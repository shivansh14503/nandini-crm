import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Auto-assignment on / off per module (admin plan AUT-02, Jira CRM-265; Admin › Automation › Auto-assignment). Off by
 * default: a new record's Assigned To stays what the person picked (the form fills in its creator), as before. On: a
 * new record saved with Assigned To left blank (the form, import, the API) gets its owner from the module's rules,
 * else the fallback owner, else its creator. A ticket rule can also send the ticket to a helpdesk team, with or without
 * a person (CRM-436). A company setting of the settings registry (Automation area).
 */

/** Modules with auto-assignment (tickets since CRM-436). */
export const AUTO_ASSIGN_MODULES = ['leads', 'tickets'] as const;
export type AutoAssignModule = (typeof AUTO_ASSIGN_MODULES)[number];

export interface ModuleAutoAssignment {
    enabled: boolean;
    /** Gets the record when no rule picks anyone (null: its creator does). */
    fallbackOwner: string | null;
}

export type AutoAssignmentSettings = Record<AutoAssignModule, ModuleAutoAssignment>;

const moduleSchema = z.object({
    enabled: z.boolean(),
    fallbackOwner: z.string().trim().min(1).max(L.username).nullable(),
});

const moduleOff = (): ModuleAutoAssignment => ({ enabled: false, fallbackOwner: null });

// A value saved before a module was added still reads: the new module is off.
export const autoAssignmentSettingsSchema = z.object({ leads: moduleSchema, tickets: moduleSchema.default(moduleOff) }) satisfies z.ZodType<AutoAssignmentSettings>;

export const defaultAutoAssignment = (): AutoAssignmentSettings => ({ leads: moduleOff(), tickets: moduleOff() });

export const AUTO_ASSIGNMENT_SETTING = defineSetting<AutoAssignmentSettings>({
    key: 'automation.autoAssignment',
    area: 'automation',
    label: 'Auto-assignment',
    schema: autoAssignmentSettingsSchema,
    defaultValue: defaultAutoAssignment,
});

/** The settings in force. Never throws: when they can't be read auto-assignment is off. */
export async function loadAutoAssignment(): Promise<AutoAssignmentSettings> {
    try {
        return await settingsService.read(AUTO_ASSIGNMENT_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Auto-assignment settings could not be read; auto-assignment is off');
        return defaultAutoAssignment();
    }
}

/**
 * Stands in for Assigned To in a create input when the rules are to pick the owner (the field was left blank and the
 * module's auto-assignment is on). Can't be a username (they start with a letter or digit, user-admin/username.ts), and
 * passes the field's own length rule.
 */
export const AUTO_ASSIGN = '__auto__';

export const isBlank = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/**
 * A create body with Assigned To set to AUTO_ASSIGN when it was left blank and the module's auto-assignment is on;
 * otherwise the body as it came (a blank Assigned To then fails the field's own "is required" rule, as before).
 */
export async function withAutoAssignMarker(module: AutoAssignModule, body: unknown): Promise<unknown> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
    const record = body as Record<string, unknown>;
    if (!isBlank(record.assignedTo)) return body;
    const settings = await loadAutoAssignment();
    return settings[module].enabled ? { ...record, assignedTo: AUTO_ASSIGN } : body;
}
