/** Mirrors backend-crm/src/modules/document-series (GET / PUT /api/document-series). */
import {
    SERIES_MODULES,
    shownModulesOf as shownModuleSet,
    type CalendarDay,
    type FinancialYear,
    type FyFormat,
    type NumberingSettings,
    type ScheduledFormat,
    type SeriesFormat,
    type SeriesModule,
} from '@/lib/numbering/numbering';

export { SERIES_MODULES, type SeriesModule };

/**
 * Modules whose numbers may be shown, given those an admin added a series for, in the admin page's order. A
 * sub-opportunity without its own series carries its opportunity's number (`OPP-0042-S1`), so its number shows while
 * opportunity numbers do.
 */
export function shownModulesOf(seriesModules: readonly SeriesModule[]): SeriesModule[] {
    const shown = shownModuleSet(seriesModules);
    return SERIES_MODULES.filter((module) => shown.has(module));
}

/** An admin-added series: the format in force today. */
export interface DocumentSeriesDto extends SeriesFormat {
    module: SeriesModule;
    label: string;
    /** Last number issued in the current period (0 = none yet). */
    lastNumber: number;
    nextCode: string;
    /** A change waiting for its applies-from day (after today); null = none. */
    scheduled: ScheduledFormat | null;
    updatedBy: string | null;
    updatedAt: string | null;
}

/** A module without a series: it keeps its original numbering. */
export interface DefaultNumberingDto {
    module: SeriesModule;
    label: string;
    /** Next number under the original numbering, e.g. `LD-0013`. */
    nextCode: string;
    /** Pattern offered when the admin adds a series for it. */
    suggestedPattern: string;
}

/** A company as numbering sees it (Admin › Company Details). */
export interface NumberingCompany {
    companyName: string;
    /** What `{company}` writes for it; '' = none. */
    numberCode: string;
    principal: boolean;
    isActive: boolean;
}

export interface DocumentSeriesConfig {
    /** `companyCode` is the principal company's Number code (set in Company Details). */
    settings: NumberingSettings & { updatedBy: string | null; updatedAt: string | null };
    /** Principal first. */
    companies: NumberingCompany[];
    /** Today on the business calendar. */
    today: CalendarDay;
    currentFinancialYear: FinancialYear;
    timeZone: string;
    series: DocumentSeriesDto[];
    defaultNumbering: DefaultNumberingDto[];
    /** Last number issued on each of today's counters (`LD`, `LD@2026`, `QT@2026@NIPL`…; missing = none yet). */
    counters: Record<string, number>;
}

/** What an admin saves per series. */
export interface SeriesInput extends SeriesFormat {
    module: SeriesModule;
    /** Move the current period's count forward: the next record gets this number. */
    nextNumber?: number;
    /** A change that takes over on its applies-from day; left out = none (a waiting one is dropped). */
    scheduled?: ScheduledFormat;
}

export interface SaveDocumentSeriesPayload {
    fyFormat: FyFormat;
    /** The full list: modules left out go back to their original numbering. */
    series: SeriesInput[];
}
