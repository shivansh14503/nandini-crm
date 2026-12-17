import { GLOBAL_SEARCH_CATEGORIES, type GlobalSearchCategory } from '@/services/globalSearch.service';
import {
    isCustomSearchField,
    type GlobalSearchCatalog,
    type GlobalSearchCatalogModule,
    type GlobalSearchField,
    type GlobalSearchModuleSettings,
    type GlobalSearchSettings,
} from '@/types/globalSearch.types';

/** Suggestions per module in the built-in setting (backend DEFAULT_SEARCH_SUGGESTIONS). */
export const DEFAULT_SUGGESTIONS = 3;

/** The module's custom fields the setting doesn't list yet, switched off. */
const unlistedCustomFields = (listed: GlobalSearchField[], catalog: GlobalSearchCatalogModule): GlobalSearchField[] => {
    const keys = new Set(listed.map((f) => f.key));
    return catalog.customFields.filter((f) => !keys.has(f.key)).map((f) => ({ key: f.key, enabled: false }));
};

/**
 * The built-in setting for the catalog: every module in built-in order, the fields searched before (every custom field
 * off), 3 suggestions.
 */
export function builtInSettings(catalog: GlobalSearchCatalog): GlobalSearchSettings {
    const settings = { order: catalog.modules.map((m) => m.module) } as GlobalSearchSettings;
    for (const entry of catalog.modules) {
        const fields = entry.fields.map((f) => ({ key: f.key, enabled: f.on }));
        settings[entry.module] = {
            enabled: true,
            suggestions: DEFAULT_SUGGESTIONS,
            fields: [...fields, ...unlistedCustomFields(fields, entry)],
            title: null,
            subtitle: null,
        };
    }
    return settings;
}

/**
 * A saved setting as the page edits it: every field users can search a module by, as the forms have them now. Custom
 * fields the form no longer has (deleted, or changed to a type search can't match) are left out; the form's other
 * searchable custom fields are added, switched off.
 */
export function fitToCatalog(settings: GlobalSearchSettings, catalog: GlobalSearchCatalog): GlobalSearchSettings {
    const fitted = structuredClone(settings);
    for (const entry of catalog.modules) {
        const custom = new Set(entry.customFields.map((f) => f.key));
        const fields = settings[entry.module].fields.filter((f) => !isCustomSearchField(f.key) || custom.has(f.key));
        fitted[entry.module] = { ...fitted[entry.module], fields: [...fields, ...unlistedCustomFields(fields, entry)] };
    }
    return fitted;
}

/** The setting in a fixed key order, so two values compare by their JSON whatever order their keys were built in. */
function canonical(settings: GlobalSearchSettings) {
    return [
        settings.order,
        GLOBAL_SEARCH_CATEGORIES.map((module) => {
            const m = settings[module];
            return m ? [m.enabled, m.suggestions, m.fields.map((f) => [f.key, f.enabled]), m.title, m.subtitle] : null;
        }),
    ];
}

export const sameSettings = (a: GlobalSearchSettings, b: GlobalSearchSettings) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/**
 * The module's fields the page lists (the catalog's): the setting also keeps built-in fields whose form field was
 * deleted, which are neither shown nor searched (CRM-597).
 */
export function listedFields(entry: GlobalSearchModuleSettings, catalog: GlobalSearchCatalogModule): GlobalSearchField[] {
    const keys = new Set([...catalog.fields, ...catalog.customFields].map((f) => f.key));
    return entry.fields.filter((f) => keys.has(f.key));
}

/** Custom fields switched on in one module (at most `limits.maxCustomFields`). */
export const customFieldsOn = (entry: GlobalSearchModuleSettings) => entry.fields.filter((f) => f.enabled && isCustomSearchField(f.key)).length;

/** What is wrong with one module's settings, if anything (mirrors the backend's save checks). */
export interface ModuleIssues {
    fields?: string;
    suggestions?: string;
}

export function moduleIssues(entry: GlobalSearchModuleSettings, module: GlobalSearchCatalogModule, limits: GlobalSearchCatalog['limits']): ModuleIssues {
    const { min, max } = limits.suggestions;
    return {
        fields:
            entry.enabled && !listedFields(entry, module).some((f) => f.enabled)
                ? 'Switch on at least one field, or switch the module off.'
                : customFieldsOn(entry) > limits.maxCustomFields
                  ? `Switch on at most ${limits.maxCustomFields} custom fields.`
                  : undefined,
        suggestions:
            !Number.isInteger(entry.suggestions) || entry.suggestions < min || entry.suggestions > max ? `Enter a whole number from ${min} to ${max}.` : undefined,
    };
}

export const hasIssues = (issues: ModuleIssues) => Boolean(issues.fields || issues.suggestions);

/** Every module's issues, and whether the whole setting can be saved. */
export function settingsIssues(draft: GlobalSearchSettings, catalog: GlobalSearchCatalog) {
    const byModule = {} as Record<GlobalSearchCategory, ModuleIssues>;
    for (const entry of catalog.modules) byModule[entry.module] = moduleIssues(draft[entry.module], entry, catalog.limits);
    const noModule = !catalog.modules.some((m) => draft[m.module].enabled);
    return { byModule, noModule, any: noModule || Object.values(byModule).some(hasIssues) };
}
