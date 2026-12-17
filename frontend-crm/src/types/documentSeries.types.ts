/** Mirrors backend-crm/src/modules/document-series (GET / PUT /api/document-series). */

export const SERIES_MODULES = ['lead', 'opportunity', 'subOpportunity', 'quotation', 'organization', 'contact', 'ticket', 'contract', 'developmentProject', 'product'] as const;
export type SeriesModule = (typeof SERIES_MODULES)[number];

export const SEPARATORS = ['/', '-', '_', '.', ''] as const;
export type Separator = (typeof SEPARATORS)[number];

export const FY_FORMATS = ['YY-YY', 'YYYY-YY', 'YYYY-YYYY', 'YYYY', 'YY'] as const;
export type FyFormat = (typeof FY_FORMATS)[number];

/**
 * Modules whose numbers may be shown, given those an admin added a series for. A sub-opportunity without its own
 * series carries its opportunity's number (`OPP-0042-S1`), so its number shows while opportunity numbers do.
 * Mirrors the API's `shownModulesOf`.
 */
export function shownModulesOf(seriesModules: readonly SeriesModule[]): SeriesModule[] {
    const shown = new Set(seriesModules);
    if (shown.has('opportunity')) shown.add('subOpportunity');
    return SERIES_MODULES.filter((module) => shown.has(module));
}

export interface SeriesSettings {
    companyPrefix: string;
    separator: Separator;
    /** 1-12; 4 = April. Admin › Company Details' financial year start (ORG-01): read only here. */
    fyStartMonth: number;
    fyFormat: FyFormat;
}

export interface SeriesRule {
    modulePrefix: string;
    includeCompanyPrefix: boolean;
    includeFinancialYear: boolean;
    suffix: string;
    padLength: number;
    startingNumber: number;
    resetEachFinancialYear: boolean;
}

export interface FinancialYear {
    startYear: number;
    label: string;
}

export interface DocumentSeriesDto extends SeriesRule {
    module: SeriesModule;
    label: string;
    /** Last number issued in the current period (0 = none yet). */
    lastNumber: number;
    nextCode: string;
    updatedBy: string | null;
    updatedAt: string | null;
}

/** A module without a series: it keeps its original numbering. */
export interface DefaultNumberingDto {
    module: SeriesModule;
    label: string;
    /** Next number under the original numbering, e.g. `LD-0013`. */
    nextCode: string;
    suggestedPrefix: string;
    /** Last number issued this financial year if a series is added now (0 = none yet). */
    seriesLastNumber: number;
}

export interface DocumentSeriesConfig {
    settings: SeriesSettings & { updatedBy: string | null; updatedAt: string | null };
    currentFinancialYear: FinancialYear;
    timeZone: string;
    /** Admin-added series (always include the financial year and restart every year). */
    series: DocumentSeriesDto[];
    defaultNumbering: DefaultNumberingDto[];
}

/** What an admin edits per series. */
export type SeriesInput = Pick<SeriesRule, 'modulePrefix' | 'includeCompanyPrefix' | 'suffix' | 'padLength' | 'startingNumber'>;

export interface SaveDocumentSeriesPayload extends Omit<SeriesSettings, 'fyStartMonth'> {
    /** The full list: modules left out go back to their original numbering. */
    series: (SeriesInput & { module: SeriesModule })[];
}
