import type { GlobalSearchCategory } from '@/services/globalSearch.service';

/**
 * Global search settings (Jira CRM-574; Admin › Customization › Global Search). Mirrors backend
 * modules/search/search.settings.ts: the company setting `customization.globalSearch`, and the catalog of
 * modules/search/search.catalog.ts the admin page picks from (GET /api/admin/global-search/catalog).
 */

export const GLOBAL_SEARCH_SETTING_KEY = 'customization.globalSearch';

export interface GlobalSearchField {
    /** A built-in field's key, or `custom:<Form Builder field id>`. */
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

/** The order results show in (every module once) and each module's settings. */
export type GlobalSearchSettings = { order: GlobalSearchCategory[] } & Record<GlobalSearchCategory, GlobalSearchModuleSettings>;

export const CUSTOM_SEARCH_FIELD_PREFIX = 'custom:';
export const isCustomSearchField = (key: string) => key.startsWith(CUSTOM_SEARCH_FIELD_PREFIX);

/**
 * How a field matches: free text and emails by any part, phones by a complete number or 3+ digits, record numbers while
 * Document Series shows them, tax ids by a 5+ character code, numbers by text or digits.
 */
export type GlobalSearchFieldKind = 'text' | 'email' | 'phone' | 'recordNumber' | 'taxId' | 'number';

export interface GlobalSearchCatalogField {
    key: string;
    /** The Form Builder's label of the field. */
    label: string;
    kind: GlobalSearchFieldKind;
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
    /** `custom:<Form Builder field id>`. */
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
    /** Custom fields of the module's form that search can match (text, number, phone, email, PIN code, dropdown). */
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

/** GET /api/search/settings: what the search box searches for the signed-in user. */
export interface GlobalSearchSummary {
    /** The modules searched, in the admin's order, with the labels of the fields searched in each. */
    modules: { module: GlobalSearchCategory; fields: string[] }[];
}
