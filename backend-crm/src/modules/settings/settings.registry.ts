import type { z } from 'zod';
import { ADMIN_AREA_KEYS, type AdminAreaKey } from '../roles/adminAreas.js';

/**
 * Settings registry (admin plan F-01, docs/system-design.md §3.x "Company settings registry"): every company setting
 * an admin page adds is declared here once, with its key, admin area, label, Zod schema and default. The settings
 * service stores each one as a `ModuleSetting` row under the `company` namespace, reads it through a guarded cache key,
 * refuses a stale save (409) and audits every change as Configuration.
 *
 * Declare a setting next to the feature that reads it:
 *
 *   export const PASSWORD_POLICY = defineSetting({
 *       key: 'security.passwordPolicy', area: 'users', label: 'Password and sign-in',
 *       schema: passwordPolicySchema, defaultValue: () => ({ minLength: 8, … }),
 *   });
 *   const policy = await settingsService.read(PASSWORD_POLICY);
 *
 * and import that module from `settings.catalog.ts`, so the admin API knows every setting at start-up.
 */

/**
 * Admin areas, the sections of the admin home: the same keys, in the same order, as frontend
 * `config/adminPages.tsx` ADMIN_AREAS (settings.registry.test.ts checks). Roles are granted areas (SEC-10,
 * roles/adminAreas.ts, where the list lives); a setting's area decides who may read and save it.
 */
export { ADMIN_AREA_KEYS, type AdminAreaKey };

/** `ModuleSetting.module` of registry settings (CRM module settings use the module's key instead). */
export const COMPANY_SETTINGS_NAMESPACE = 'company';

/** Dotted camelCase segments, at least two (`security.passwordPolicy`): the area or feature, then the setting. */
const KEY_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;
const KEY_MAX_LENGTH = 80;

export interface SettingDefinition<T> {
    key: string;
    area: AdminAreaKey;
    /** What the audit log and admin screens call it ("Password and sign-in"). */
    label: string;
    /** Validates a save and every stored value on read (a stored value that no longer parses reads as the default). */
    schema: z.ZodType<T>;
    /**
     * Stricter checks for a save only (optional; default `schema`), for a bound that can tighten after a value was saved
     * (e.g. one that follows an env var): the read `schema` then clamps such a value instead of failing it, so the
     * setting's other fields aren't reset to the default.
     */
    saveSchema?: z.ZodType<T>;
    /**
     * Checks of a save that need the database (e.g. the form fields a value may name), run after `saveSchema`: each
     * issue is reported like a schema issue, at `value.<path>` (400 VALIDATION_ERROR).
     */
    validateSave?: (value: T) => Promise<{ path: (string | number)[]; message: string }[]>;
    /** A fresh default each call, so callers can't mutate a shared object. */
    defaultValue: () => T;
    /**
     * Runs in the saving process once a save or reset changed the stored value (after the commit and the cache drop),
     * with the value now in force, for a setting that must act at once (job schedules re-schedule their jobs). A failure
     * is logged; the save stands.
     */
    afterChange?: (value: T) => Promise<void> | void;
}

const registry = new Map<string, SettingDefinition<unknown>>();

/** Registers a setting. Throws on a malformed or duplicate key, or an area that doesn't exist (a programming error). */
export function defineSetting<T>(definition: SettingDefinition<T>): SettingDefinition<T> {
    const { key, area, defaultValue, schema } = definition;
    if (!KEY_PATTERN.test(key) || key.length > KEY_MAX_LENGTH) {
        throw new Error(`Setting key "${key}" must be dotted camelCase (e.g. security.passwordPolicy), at most ${KEY_MAX_LENGTH} characters.`);
    }
    if (registry.has(key)) throw new Error(`Setting "${key}" is defined twice.`);
    if (!(ADMIN_AREA_KEYS as readonly string[]).includes(area)) throw new Error(`Setting "${key}" has an unknown admin area "${area}".`);
    if (!schema.safeParse(defaultValue()).success) throw new Error(`The default of setting "${key}" does not pass its own schema.`);
    if (definition.saveSchema && !definition.saveSchema.safeParse(defaultValue()).success) throw new Error(`The default of setting "${key}" does not pass its own save schema.`);
    registry.set(key, definition as SettingDefinition<unknown>);
    return definition;
}

export function findSetting(key: string): SettingDefinition<unknown> | undefined {
    return registry.get(key);
}

/** Every registered setting, sorted by key; optionally only one area's. */
export function listSettings(area?: AdminAreaKey): SettingDefinition<unknown>[] {
    return [...registry.values()].filter((d) => !area || d.area === area).sort((a, b) => a.key.localeCompare(b.key));
}

/** Tests only: drops a setting so a test can define it again. */
export function forgetSettingForTests(key: string): void {
    registry.delete(key);
}
