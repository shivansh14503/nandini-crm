import { GLOBAL_SEARCH_CATEGORIES, type GlobalSearchCategory } from '@/services/globalSearch.service';
import {
    isCustomSearchField,
    type GlobalSearchCatalog,
    type GlobalSearchCatalogModule,
    type GlobalSearchFieldKind,
    type GlobalSearchModuleSettings,
    type GlobalSearchSettings,
} from '@/types/globalSearch.types';

/** Suggestions per module in the built-in setting (backend DEFAULT_SEARCH_SUGGESTIONS). */
export const DEFAULT_SUGGESTIONS = 3;

/** The built-in setting for the catalog: every module in built-in order, the fields searched before, 3 suggestions. */
export function builtInSettings(catalog: GlobalSearchCatalog): GlobalSearchSettings {
    const settings = { order: catalog.modules.map((m) => m.module) } as GlobalSearchSettings;
    for (const entry of catalog.modules) {
        settings[entry.module] = {
            enabled: true,
            suggestions: DEFAULT_SUGGESTIONS,
            fields: entry.fields.map((f) => ({ key: f.key, enabled: f.on })),
            title: null,
            subtitle: null,
        };
    }
    return settings;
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

/** How each kind of field matches, as a short tag and its tooltip. */
export const FIELD_KINDS: Record<GlobalSearchFieldKind, { tag: string; hint: string }> = {
    text: { tag: 'Text', hint: 'Matches any part of the text.' },
    email: { tag: 'Email', hint: 'Matches any part of the email address.' },
    phone: { tag: 'Phone', hint: 'Matches a complete phone number (with or without +91), or 3 or more of its digits.' },
    recordNumber: { tag: 'Record No.', hint: 'Matches while Document Series shows this module’s record numbers.' },
    taxId: { tag: 'Tax ID', hint: 'Matches a code of 5 or more characters (a GST Number also by its start, or the PAN inside it).' },
    number: { tag: 'Number', hint: 'Matches any part of the number, as typed or by its digits.' },
};

/** What is wrong with one module's settings, if anything (mirrors the backend's save checks). */
export interface ModuleIssues {
    fields?: string;
    suggestions?: string;
    /** Custom field keys that are no longer searchable fields of the form. */
    unknownCustom: string[];
}

export function moduleIssues(
    entry: GlobalSearchModuleSettings,
    catalog: GlobalSearchCatalogModule,
    limits: GlobalSearchCatalog['limits'],
): ModuleIssues {
    const custom = new Set(catalog.customFields.map((f) => f.key));
    const unknownCustom = entry.fields.filter((f) => isCustomSearchField(f.key) && !custom.has(f.key)).map((f) => f.key);
    const { min, max } = limits.suggestions;
    const customCount = entry.fields.filter((f) => isCustomSearchField(f.key)).length;
    return {
        fields:
            entry.enabled && !entry.fields.some((f) => f.enabled)
                ? 'Switch on at least one field, or switch the module off.'
                : customCount > limits.maxCustomFields
                  ? `Search at most ${limits.maxCustomFields} custom fields.`
                  : undefined,
        suggestions:
            !Number.isInteger(entry.suggestions) || entry.suggestions < min || entry.suggestions > max ? `Enter a whole number from ${min} to ${max}.` : undefined,
        unknownCustom,
    };
}

export const hasIssues = (issues: ModuleIssues) => Boolean(issues.fields || issues.suggestions || issues.unknownCustom.length);

/** Every module's issues, and whether the whole setting can be saved. */
export function settingsIssues(draft: GlobalSearchSettings, catalog: GlobalSearchCatalog) {
    const byModule = {} as Record<GlobalSearchCategory, ModuleIssues>;
    for (const entry of catalog.modules) byModule[entry.module] = moduleIssues(draft[entry.module], entry, catalog.limits);
    const noModule = !catalog.modules.some((m) => draft[m.module].enabled);
    return { byModule, noModule, any: noModule || Object.values(byModule).some(hasIssues) };
}
