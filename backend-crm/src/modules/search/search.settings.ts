import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { cacheService } from '../../services/cache.service.js';
import { formConfigService, type FormConfigsPayload, type FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import {
    GLOBAL_SEARCH_CATEGORIES,
    SEARCH_MODULES,
    findSearchField,
    isGlobalSearchCategory,
    searchFieldOnForm,
    type GlobalSearchCategory,
    type LabelOf,
    type SearchFieldKind,
    type SearchFieldSpec,
} from './search.catalog.js';

/**
 * Global search settings (Admin › Customization › Global Search, Jira CRM-574): which modules the search box at the
 * top of every page searches and in what order their results show, which fields of each module it matches (built-in
 * fields of search.catalog.ts and custom fields of the Form Builder) in what order (the match a result shows first),
 * how many suggestions each module shows under the box, and what a result's title and subtitle show.
 *
 * A company setting of the settings registry (versioned saves, audited as Configuration); every signed-in user's
 * search reads it. The built-in value is exactly the search as it was before the setting existed. Frontend
 * `types/globalSearch.types.ts` mirrors the key, shape and limits.
 */

export const GLOBAL_SEARCH_SETTING_KEY = 'customization.globalSearch';

/** Suggestions per module in the search box's list (the results page shows every match). */
export const SEARCH_SUGGESTIONS_LIMIT = { min: 1, max: 10 } as const;
export const DEFAULT_SEARCH_SUGGESTIONS = 3;
/**
 * Custom fields switched on at once per module (each module's custom fields are matched in one read, capped per field
 * count). The page lists every searchable custom field; the others stay off.
 */
export const MAX_CUSTOM_SEARCH_FIELDS = 10;
/** Fields a result's subtitle can join. */
export const MAX_SUBTITLE_FIELDS = 3;

/** A custom field's key in the setting: `custom:<FormFieldDefinition id>`, so a renamed field stays searched. */
export const CUSTOM_FIELD_KEY_PREFIX = 'custom:';
export const customFieldKey = (definitionId: string) => `${CUSTOM_FIELD_KEY_PREFIX}${definitionId}`;
export const customFieldIdOf = (key: string): string | null => (key.startsWith(CUSTOM_FIELD_KEY_PREFIX) ? key.slice(CUSTOM_FIELD_KEY_PREFIX.length) || null : null);

/**
 * Custom field types search can match (their first 400 characters, CustomFieldValue.valueKey): text kinds, numbers
 * and dropdown values. Dates, checkboxes, amounts, percentages and record links (stored as `{ id, label }`) are not.
 */
export const SEARCHABLE_CUSTOM_FIELD_TYPES = ['text', 'textarea', 'uppercase', 'email', 'phone', 'pincode', 'number', 'select', 'multiselect'] as const;

export interface GlobalSearchField {
    /** A built-in field's key (search.catalog.ts) or `custom:<id>`. */
    key: string;
    enabled: boolean;
}

export interface GlobalSearchModuleSettings {
    enabled: boolean;
    /** Suggestions under the search box. */
    suggestions: number;
    /**
     * The fields users can search the module by, in order (the first matching one is shown): every built-in field once
     * and the module's custom fields, each on or off. A custom field not listed is off.
     */
    fields: GlobalSearchField[];
    /** The built-in field a result's title shows (null: the module's built-in title). */
    title: string | null;
    /** The built-in fields a result's subtitle joins (null: the module's built-in subtitle). */
    subtitle: string[] | null;
}

/**
 * The order the modules' results show in (every module once) and each module's settings, one key per module so the
 * audit log shows which module changed.
 */
export type GlobalSearchSettings = { order: GlobalSearchCategory[] } & Record<GlobalSearchCategory, GlobalSearchModuleSettings>;

export function defaultModuleSettings(module: GlobalSearchCategory): GlobalSearchModuleSettings {
    return {
        enabled: true,
        suggestions: DEFAULT_SEARCH_SUGGESTIONS,
        fields: SEARCH_MODULES[module].fields.map((field) => ({ key: field.key, enabled: field.on })),
        title: null,
        subtitle: null,
    };
}

/** Built-in: every module in navbar order, the fields searched before the setting existed, 3 suggestions each. */
export const defaultGlobalSearchSettings = (): GlobalSearchSettings => {
    const settings = { order: [...GLOBAL_SEARCH_CATEGORIES] } as GlobalSearchSettings;
    for (const module of GLOBAL_SEARCH_CATEGORIES) settings[module] = defaultModuleSettings(module);
    return settings;
};

/** Built-in fields that can be a result's title or subtitle. */
export const displayFieldKeys = (module: GlobalSearchCategory): string[] => SEARCH_MODULES[module].fields.filter((f) => f.display).map((f) => f.key);

const clampSuggestions = (n: number) => Math.min(SEARCH_SUGGESTIONS_LIMIT.max, Math.max(SEARCH_SUGGESTIONS_LIMIT.min, Math.round(n)));

/**
 * One module's stored settings made whole for the current catalog: every built-in field once (unknown keys dropped,
 * fields added to the catalog since appended with their built-in on / off), custom keys kept (only the first
 * MAX_CUSTOM_SEARCH_FIELDS switched on stay on), a title or subtitle field that can't be one dropped, suggestions kept
 * in range.
 */
function normalizeModule(module: GlobalSearchCategory, entry: GlobalSearchModuleSettings | undefined): GlobalSearchModuleSettings {
    if (!entry) return defaultModuleSettings(module);
    const display = new Set(displayFieldKeys(module));
    const keys = new Set<string>();
    const fields: GlobalSearchField[] = [];
    let customOn = 0;
    for (const field of entry.fields) {
        if (keys.has(field.key)) continue;
        const isCustom = customFieldIdOf(field.key) !== null;
        if (!isCustom && !findSearchField(module, field.key)) continue;
        const enabled = field.enabled && (!isCustom || customOn < MAX_CUSTOM_SEARCH_FIELDS);
        if (isCustom && enabled) customOn++;
        keys.add(field.key);
        fields.push({ key: field.key, enabled });
    }
    for (const field of SEARCH_MODULES[module].fields) {
        if (!keys.has(field.key)) fields.push({ key: field.key, enabled: field.on });
    }
    const subtitle = entry.subtitle?.filter((key, i, all) => display.has(key) && all.indexOf(key) === i).slice(0, MAX_SUBTITLE_FIELDS) ?? null;
    return {
        enabled: entry.enabled,
        suggestions: clampSuggestions(entry.suggestions),
        fields,
        title: entry.title && display.has(entry.title) ? entry.title : null,
        subtitle: subtitle && subtitle.length > 0 ? subtitle : null,
    };
}

/** A stored value made whole: every module once in `order` (missing ones appended), each module normalized. */
export function normalizeGlobalSearchSettings(value: Partial<GlobalSearchSettings>): GlobalSearchSettings {
    const order = [...new Set((value.order ?? []).filter(isGlobalSearchCategory))];
    for (const module of GLOBAL_SEARCH_CATEGORIES) if (!order.includes(module)) order.push(module);
    const settings = { order } as GlobalSearchSettings;
    for (const module of GLOBAL_SEARCH_CATEGORIES) settings[module] = normalizeModule(module, value[module]);
    return settings;
}

const fieldShape = z.object({
    key: z.string({ error: 'Each field needs a key.' }).trim().min(1).max(100),
    enabled: z.boolean({ error: 'Each field must be on or off.' }),
});

const moduleShape = z.object({
    enabled: z.boolean({ error: 'Each module must be on or off.' }),
    suggestions: z.number({ error: 'Suggestions must be a number.' }),
    fields: z.array(fieldShape).max(300),
    title: z.string().max(100).nullable(),
    subtitle: z.array(z.string().max(100)).max(20).nullable(),
});

const strictModuleShape = moduleShape.extend({
    suggestions: z
        .number({ error: 'Suggestions must be a number.' })
        .int('Suggestions must be a whole number.')
        .min(SEARCH_SUGGESTIONS_LIMIT.min, `Show at least ${SEARCH_SUGGESTIONS_LIMIT.min} suggestion.`)
        .max(SEARCH_SUGGESTIONS_LIMIT.max, `Show at most ${SEARCH_SUGGESTIONS_LIMIT.max} suggestions.`),
    subtitle: z.array(z.string().max(100)).min(1).max(MAX_SUBTITLE_FIELDS, `A subtitle joins at most ${MAX_SUBTITLE_FIELDS} fields.`).nullable(),
});

const modulesShape = <S extends z.ZodTypeAny>(entry: S) =>
    z.object(Object.fromEntries(GLOBAL_SEARCH_CATEGORIES.map((module) => [module, entry])) as Record<GlobalSearchCategory, S>);

/** Read: any value of the right shape (a module may be missing), made whole for the current catalog. */
const lenientSchema = z
    .object({ order: z.array(z.string()).max(50) })
    .extend(modulesShape(moduleShape.optional()).shape)
    .transform((value) => normalizeGlobalSearchSettings(value as Partial<GlobalSearchSettings>)) as unknown as z.ZodType<GlobalSearchSettings>;

/** Save: exactly what the admin page sends, checked field by field. */
const strictSchema = z
    .object({ order: z.array(z.enum(GLOBAL_SEARCH_CATEGORIES, { error: 'Unknown module.' })) })
    .extend(modulesShape(strictModuleShape).shape)
    .superRefine((value, ctx) => {
        for (const module of GLOBAL_SEARCH_CATEGORIES) {
            if (value.order.filter((m) => m === module).length !== 1) {
                ctx.addIssue({ code: 'custom', path: ['order'], message: `${SEARCH_MODULES[module].singular} must be in the order exactly once.` });
            }
        }
        if (!GLOBAL_SEARCH_CATEGORIES.some((module) => value[module].enabled)) ctx.addIssue({ code: 'custom', path: ['order'], message: 'Search at least one module.' });
        for (const module of GLOBAL_SEARCH_CATEGORIES) {
            const entry = value[module];
            const name = SEARCH_MODULES[module].singular;
            const keys = entry.fields.map((f) => f.key);
            keys.forEach((key, i) => {
                if (keys.indexOf(key) !== i) ctx.addIssue({ code: 'custom', path: [module, 'fields', i, 'key'], message: 'This field is listed twice.' });
                else if (customFieldIdOf(key) === null && !findSearchField(module, key)) {
                    ctx.addIssue({ code: 'custom', path: [module, 'fields', i, 'key'], message: `${name} has no searchable field '${key}'.` });
                }
            });
            for (const field of SEARCH_MODULES[module].fields) {
                if (!keys.includes(field.key)) ctx.addIssue({ code: 'custom', path: [module, 'fields'], message: `${name}'s field '${field.label}' is missing.` });
            }
            if (entry.fields.filter((f) => f.enabled && customFieldIdOf(f.key) !== null).length > MAX_CUSTOM_SEARCH_FIELDS) {
                ctx.addIssue({ code: 'custom', path: [module, 'fields'], message: `Switch on at most ${MAX_CUSTOM_SEARCH_FIELDS} custom fields of ${name}.` });
            }
            if (entry.enabled && !entry.fields.some((f) => f.enabled)) {
                ctx.addIssue({ code: 'custom', path: [module, 'fields'], message: `Search at least one field of ${name}, or switch the module off.` });
            }
            const display = displayFieldKeys(module);
            const labelOf = (key: string) => findSearchField(module, key)?.label ?? key;
            if (entry.title !== null && !display.includes(entry.title)) {
                ctx.addIssue({ code: 'custom', path: [module, 'title'], message: `${name} results can't show '${labelOf(entry.title)}' as their title.` });
            }
            entry.subtitle?.forEach((key, i) => {
                if (!display.includes(key)) {
                    ctx.addIssue({ code: 'custom', path: [module, 'subtitle', i], message: `${name} results can't show '${labelOf(key)}' in their subtitle.` });
                } else if (entry.subtitle?.indexOf(key) !== i) {
                    ctx.addIssue({ code: 'custom', path: [module, 'subtitle', i], message: 'This field is in the subtitle twice.' });
                }
            });
        }
    }) as unknown as z.ZodType<GlobalSearchSettings>;

/** The module's custom fields search can match (live, of a searchable type), by FormFieldDefinition id. */
export function searchableCustomFields(configs: FormConfigsPayload, module: GlobalSearchCategory): FormFieldDefinitionDto[] {
    return (configs.fieldsByModule[module] ?? []).filter(
        (f) => !f.isSystem && !f.isDeleted && (SEARCHABLE_CUSTOM_FIELD_TYPES as readonly string[]).includes(f.fieldType),
    );
}

/**
 * Custom fields a save switches on must be searchable fields of that module's form (as the Form Builder has them now).
 * One switched off that the form no longer has does nothing, and the page leaves it out next time.
 */
export async function validateCustomFields(value: GlobalSearchSettings): Promise<{ path: (string | number)[]; message: string }[]> {
    const customOn = (field: GlobalSearchField) => field.enabled && customFieldIdOf(field.key) !== null;
    if (!GLOBAL_SEARCH_CATEGORIES.some((module) => value[module].fields.some(customOn))) return [];
    const configs = await formConfigService.getAllConfigs(true);
    const issues: { path: (string | number)[]; message: string }[] = [];
    for (const module of GLOBAL_SEARCH_CATEGORIES) {
        const searchable = new Set(searchableCustomFields(configs, module).map((f) => f.id));
        value[module].fields.forEach((field, i) => {
            const id = customFieldIdOf(field.key);
            if (id === null || !field.enabled || searchable.has(id)) return;
            const definition = (configs.fieldsByModule[module] ?? []).find((f) => f.id === id);
            issues.push({
                path: [module, 'fields', i, 'key'],
                message: definition
                    ? `The custom field '${definition.label}' can't be searched (${definition.isDeleted ? 'it was deleted' : `a ${definition.fieldType} field`}). Reload the page.`
                    : `A custom field of ${SEARCH_MODULES[module].singular} no longer exists. Reload the page.`,
            });
        });
    }
    return issues;
}

export const GLOBAL_SEARCH_SETTING = defineSetting<GlobalSearchSettings>({
    key: GLOBAL_SEARCH_SETTING_KEY,
    area: 'customization',
    label: 'Global search',
    schema: lenientSchema,
    saveSchema: strictSchema,
    validateSave: validateCustomFields,
    defaultValue: defaultGlobalSearchSettings,
    // Cached results were found with the old settings.
    afterChange: () => cacheService.invalidateAreas('search'),
});

/** The settings in force. Never throws: when they can't be read the built-in ones apply. */
export async function loadGlobalSearchSettings(): Promise<GlobalSearchSettings> {
    try {
        return await settingsService.read(GLOBAL_SEARCH_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Global search settings could not be read; using the built-in ones');
        return defaultGlobalSearchSettings();
    }
}

/** The form configs (inactive fields included), or null when they can't be read: search then uses its own labels. */
export async function loadSearchFormConfigs(): Promise<FormConfigsPayload | null> {
    try {
        return await formConfigService.getAllConfigs(true);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Form configs could not be read for global search; using built-in labels');
        return null;
    }
}

/** Keys of the module's built-in form fields that the Form Builder deleted (hidden tombstones; CRM-597). */
export function deletedBuiltInKeys(configs: FormConfigsPayload | null, module: GlobalSearchCategory): Set<string> {
    return new Set((configs?.fieldsByModule[module] ?? []).filter((f) => f.isSystem && f.isDeleted).map((f) => f.fieldKey));
}

/**
 * A module's searchable built-in fields as its form has them now: a field whose form field was deleted is left out
 * (part of a field over several form fields: the rest stay), so neither the admin page nor the search offers a
 * field the form no longer shows. With no configs, every field.
 */
export function searchFieldsOnForm(configs: FormConfigsPayload | null, module: GlobalSearchCategory): SearchFieldSpec[] {
    const deleted = deletedBuiltInKeys(configs, module);
    return SEARCH_MODULES[module].fields.flatMap((field) => searchFieldOnForm(field, deleted) ?? []);
}

/** A module's built-in field labels as the Form Builder names them (renamed labels included), else the fallback. */
export function builtInLabelOf(configs: FormConfigsPayload | null, module: GlobalSearchCategory): LabelOf {
    const labels = new Map((configs?.fieldsByModule[module] ?? []).filter((f) => f.isSystem && f.label).map((f) => [f.fieldKey, f.label]));
    return (formKey, fallback) => (formKey ? labels.get(formKey) : undefined) ?? fallback;
}

export interface GlobalSearchCatalogField {
    key: string;
    label: string;
    kind: SearchFieldKind;
    /** Where the field is when it isn't on the module's own form (e.g. Sub-opportunities), else null. */
    from: string | null;
    /** Searched in the built-in setting. */
    on: boolean;
    /** Can be a result's title or part of its subtitle. */
    display: boolean;
    /** A record number field: its numbers are shown (Document Series), so it is searched. Null for other fields. */
    numbersShown: boolean | null;
}

export interface GlobalSearchCatalogCustomField {
    /** `custom:<FormFieldDefinition id>`. */
    key: string;
    label: string;
    fieldType: string;
    /** Hidden in the Form Builder (its values are still searched). */
    isActive: boolean;
}

export interface GlobalSearchCatalogModule {
    module: GlobalSearchCategory;
    singular: string;
    /** Built-in fields in their built-in order. */
    fields: GlobalSearchCatalogField[];
    /** Custom fields of the module's form that search can match (SEARCHABLE_CUSTOM_FIELD_TYPES). */
    customFields: GlobalSearchCatalogCustomField[];
    /** What a result shows while no title / subtitle field is chosen. */
    builtInLabels: { title: string; subtitle: string };
    /** Record numbers are shown (Document Series): only then are record number fields searched. */
    numbersShown: boolean;
}

export interface GlobalSearchCatalog {
    modules: GlobalSearchCatalogModule[];
    limits: { suggestions: { min: number; max: number }; maxCustomFields: number; maxSubtitleFields: number };
}

/** GET /api/admin/global-search/catalog: everything Admin › Global Search can choose from, with Form Builder labels. */
export async function globalSearchCatalog(): Promise<GlobalSearchCatalog> {
    const [configs, shown] = await Promise.all([formConfigService.getAllConfigs(true), shownNumberModules()]);
    return {
        modules: GLOBAL_SEARCH_CATEGORIES.map((module) => {
            const spec = SEARCH_MODULES[module];
            const labelOf = builtInLabelOf(configs, module);
            return {
                module,
                singular: spec.singular,
                fields: searchFieldsOnForm(configs, module).map((field) => ({
                    key: field.key,
                    label: labelOf(field.formKey, field.label),
                    kind: field.kind,
                    from: field.from ?? null,
                    on: field.on,
                    display: Boolean(field.display),
                    // A sub-opportunity's number follows the Sub-opportunities series, not the opportunity's.
                    numbersShown: field.kind === 'recordNumber' ? shown.has(field.series ?? spec.series) : null,
                })),
                customFields: searchableCustomFields(configs, module).map((f) => ({
                    key: customFieldKey(f.id),
                    label: f.label,
                    fieldType: f.fieldType,
                    isActive: f.isActive,
                })),
                builtInLabels: spec.builtInLabels,
                numbersShown: shown.has(spec.series),
            };
        }),
        limits: { suggestions: SEARCH_SUGGESTIONS_LIMIT, maxCustomFields: MAX_CUSTOM_SEARCH_FIELDS, maxSubtitleFields: MAX_SUBTITLE_FIELDS },
    };
}
