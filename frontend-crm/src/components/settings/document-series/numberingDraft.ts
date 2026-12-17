import {
    addDays,
    buildNumber,
    dayKey,
    legacyCounterKey,
    legacyFormat,
    longestModuleNumber,
    longestNumberLength,
    lookAlikeModules,
    MAX_STARTING_NUMBER,
    nextNumber,
    nextResetDay,
    parentBasedSubOpportunityCode,
    parseDayKey,
    parsePattern,
    SERIES_MODULE_LABELS,
    seriesCounterKey,
    seriesIssues,
    type CalendarDay,
    type NumberingSettings,
    type NumberValues,
    type SeriesFormat,
    type SeriesModule,
} from '@/lib/numbering/numbering';
import type { DocumentSeriesConfig, DocumentSeriesDto, SaveDocumentSeriesPayload, SeriesInput } from '@/types/documentSeries.types';

/**
 * The Numbering tab's draft and its live previews, built with the same numbering core (`@/lib/numbering`) the server
 * numbers records with.
 */

export interface DraftSeries extends SeriesFormat {
    module: SeriesModule;
    label: string;
    /** The admin moved the current period's count forward to this number; null = keep counting. */
    nextNumber: number | null;
    /**
     * `YYYY-MM-DD`: the edited format is a scheduled change taking over on that day, and `current` stays until then;
     * null = the edited format applies on save.
     */
    appliesFrom: string | null;
    /** The saved format in force today; null for a series added in this draft. */
    current: SeriesFormat | null;
}

export interface NumberingDraft {
    settings: NumberingSettings;
    rows: DraftSeries[];
}

const formatOf = (f: SeriesFormat): SeriesFormat => ({
    pattern: f.pattern,
    resetPeriod: f.resetPeriod,
    startingNumber: f.startingNumber,
    allCaps: f.allCaps,
    perCompany: f.perCompany,
});

/** A saved series as the editor shows it: its waiting change (with its day) when it has one, else its format. */
const draftRowOf = (s: DocumentSeriesDto): DraftSeries => ({
    module: s.module,
    label: s.label,
    ...formatOf(s.scheduled ?? s),
    nextNumber: null,
    appliesFrom: s.scheduled?.appliesFrom ?? null,
    current: formatOf(s),
});

export const draftFrom = (config: DocumentSeriesConfig): NumberingDraft => ({
    settings: { companyCode: config.settings.companyCode, fyStartMonth: config.settings.fyStartMonth, fyFormat: config.settings.fyFormat },
    rows: config.series.map(draftRowOf),
});

/** A series added in this draft. */
export const newDraftRow = (module: SeriesModule, label: string, pattern: string): DraftSeries => ({
    module,
    label,
    pattern,
    resetPeriod: 'financialYear',
    startingNumber: 1,
    allCaps: true,
    perCompany: false,
    nextNumber: null,
    appliesFrom: null,
    current: null,
});

export const sameFormat = (a: SeriesFormat, b: SeriesFormat) =>
    a.pattern.trim() === b.pattern.trim() && a.resetPeriod === b.resetPeriod && a.startingNumber === b.startingNumber && a.allCaps === b.allCaps && a.perCompany === b.perCompany;

/** Whether a draft row differs from its saved copy (format, a moved count or the applies-from day). */
export const rowChanged = (row: DraftSeries, saved: DraftSeries) => !sameFormat(row, saved) || row.nextNumber !== null || row.appliesFrom !== saved.appliesFrom;

/** The day a draft row's edited format first numbers records on: its applies-from day, or today. */
export function firstDayOf(config: DocumentSeriesConfig, row: Pick<DraftSeries, 'appliesFrom'>): CalendarDay {
    return (row.appliesFrom && parseDayKey(row.appliesFrom)) || config.today;
}

/** Last number issued in the period `day` falls in on a company's counter (0 for a period other than today's, or none yet). */
export function lastIssuedOn(
    config: DocumentSeriesConfig,
    settings: NumberingSettings,
    row: Pick<DraftSeries, 'module' | 'resetPeriod' | 'perCompany'>,
    day: CalendarDay,
    values: NumberValues = {},
): number {
    return config.counters[seriesCounterKey(row.module, row, day, settings, values)] ?? 0;
}

/** The number the next record of a draft series gets today, before the admin moves it. */
export function countedNext(config: DocumentSeriesConfig, settings: NumberingSettings, row: DraftSeries): number {
    return nextNumber(lastIssuedOn(config, settings, row, config.today), row.startingNumber);
}

/** The next opportunity number under the draft: what `{parent}` shows in sub-opportunity previews. */
function sampleParent(config: DocumentSeriesConfig, draft: NumberingDraft): string {
    const opportunity = draft.rows.find((r) => r.module === 'opportunity');
    if (!opportunity) return config.defaultNumbering.find((d) => d.module === 'opportunity')?.nextCode ?? 'OPP-0001';
    const { parts, issues } = parsePattern(opportunity.pattern);
    if (issues.length > 0) return 'OPP-0001';
    return buildNumber(parts, opportunity, draft.settings, config.today, opportunity.nextNumber ?? countedNext(config, draft.settings, opportunity));
}

/** Longest opportunity number (now or after its scheduled change): `{parent}`'s length. */
function parentLengthOf(draft: NumberingDraft): number {
    const opportunity = draft.rows.find((r) => r.module === 'opportunity');
    const current = opportunity?.appliesFrom ? (opportunity.current ?? undefined) : undefined;
    return Math.max(longestModuleNumber('opportunity', opportunity, draft.settings), current ? longestModuleNumber('opportunity', current, draft.settings) : 0);
}

export interface SeriesPreview {
    issues: string[];
    /** Last number issued in today's period. */
    lastIssued: number;
    /** What the counter hands out next without the admin moving it. */
    counted: number;
    /** The first record's number under the edited format: today, or on its applies-from day. */
    next: string | null;
    /** The first number after the next reset. */
    afterReset: { day: CalendarDay; number: string } | null;
    /** The number once the count passes its digits (0999 → 1000). */
    overflow: { value: number; number: string } | null;
    longest: number;
    /** Quotations writing `{company}`: the next number of each active issuing company. */
    byCompany: { companyName: string; numberCode: string; number: string }[];
}

export function previewSeries(config: DocumentSeriesConfig, draft: NumberingDraft, row: DraftSeries): SeriesPreview {
    const { settings } = draft;
    const issues = seriesIssues(row.module, row, { settings, parentLength: parentLengthOf(draft) });
    const lastIssued = lastIssuedOn(config, settings, row, config.today);
    const start = Number.isInteger(row.startingNumber) && row.startingNumber > 0 ? row.startingNumber : 1;
    const counted = nextNumber(lastIssued, start);
    if (row.nextNumber !== null) {
        if (!Number.isInteger(row.nextNumber) || row.nextNumber > MAX_STARTING_NUMBER) issues.push(`The next number must be a whole number up to ${MAX_STARTING_NUMBER.toLocaleString('en-US')}.`);
        else if (row.nextNumber < counted) issues.push(`The next number can only move forward: ${counted.toLocaleString('en-US')} or more.`);
    }
    if (row.appliesFrom !== null) {
        if (!parseDayKey(row.appliesFrom)) issues.push('Pick the day the change applies from, or clear it to apply the change on save.');
        else if (row.appliesFrom <= dayKey(config.today)) issues.push('A scheduled change must start after today. Clear the date to apply the change on save.');
        if (row.current && sameFormat(row, row.current)) issues.push('Change the pattern or settings to schedule a change, or clear the date.');
    }
    const empty: SeriesPreview = { issues, lastIssued, counted, next: null, afterReset: null, overflow: null, longest: 0, byCompany: [] };
    const { parts, issues: spelling } = parsePattern(row.pattern.trim());
    if (spelling.length > 0 || !parts.some((p) => p.kind === 'seq')) return empty;

    const parent = row.module === 'subOpportunity' ? sampleParent(config, draft) : undefined;
    const from = firstDayOf(config, row);
    const isToday = dayKey(from) === dayKey(config.today);
    const build = (day: CalendarDay, value: number, values: NumberValues = {}) => buildNumber(parts, row, settings, day, value, { parent, ...values });
    const firstValue = (values: NumberValues = {}) => {
        const counting = nextNumber(lastIssuedOn(config, settings, row, from, values), start);
        return isToday && row.nextNumber !== null && row.nextNumber >= counting ? row.nextNumber : counting;
    };
    const resetDay = nextResetDay(row.resetPeriod, from, settings.fyStartMonth);
    const seq = parts.find((p) => p.kind === 'seq');
    const overflowValue = 10 ** (seq?.kind === 'seq' ? seq.digits : 4);
    const writesCompany = row.module === 'quotation' && parts.some((p) => p.kind === 'company');
    return {
        issues,
        lastIssued,
        counted,
        next: build(from, firstValue()),
        afterReset: resetDay ? { day: resetDay, number: build(resetDay, start) } : null,
        overflow: overflowValue <= MAX_STARTING_NUMBER ? { value: overflowValue, number: build(from, overflowValue) } : null,
        longest: longestNumberLength(parts, settings, parent ? parentLengthOf(draft) : 0),
        byCompany: writesCompany
            ? config.companies
                  .filter((c) => c.isActive)
                  .map((c) => {
                      const values = { company: c.numberCode };
                      return { companyName: c.companyName, numberCode: c.numberCode, number: build(from, firstValue(values), values) };
                  })
            : [],
    };
}

/** The number a record of a draft series created on `day` would get (null while its pattern has problems). */
export function numberOnDay(config: DocumentSeriesConfig, draft: NumberingDraft, row: DraftSeries, day: CalendarDay): string | null {
    // Before a scheduled change takes over, records are numbered by the current format.
    const format = row.appliesFrom && row.current && dayKey(day) < row.appliesFrom ? { ...row, ...row.current } : row;
    const { parts, issues } = parsePattern(format.pattern.trim());
    if (issues.length > 0 || !parts.some((p) => p.kind === 'seq')) return null;
    const start = Number.isInteger(format.startingNumber) && format.startingNumber > 0 ? format.startingNumber : 1;
    const isToday = dayKey(day) === dayKey(config.today);
    const value = isToday && row.nextNumber !== null ? row.nextNumber : nextNumber(lastIssuedOn(config, draft.settings, format, day), start);
    return buildNumber(parts, format, draft.settings, day, value, row.module === 'subOpportunity' ? { parent: sampleParent(config, draft) } : {});
}

/** `YYYY-MM-DD` of tomorrow: the earliest day a change can be scheduled for. */
export const earliestScheduleDay = (config: DocumentSeriesConfig) => dayKey(addDays(config.today, 1));

/** "Numbers would look like Contacts'" warnings, by module. */
export function lookAlikeWarnings(rows: readonly DraftSeries[]): Map<SeriesModule, string> {
    const warnings = new Map<SeriesModule, string>();
    for (const [module, others] of lookAlikeModules(rows)) {
        warnings.set(module, `Same pattern as ${others.map((m) => SERIES_MODULE_LABELS[m]).join(', ')}: their numbers would look alike.`);
    }
    return warnings;
}

/** Active issuing companies without a Number code, when a quotation pattern writes `{company}`. */
export function companiesWithoutCode(config: DocumentSeriesConfig, row: DraftSeries): string[] {
    if (row.module !== 'quotation' || !parsePattern(row.pattern).parts.some((p) => p.kind === 'company')) return [];
    return config.companies.filter((c) => c.isActive && !c.numberCode).map((c) => c.companyName);
}

/** The number a module without a series (or a removed one) gets next under its original numbering. */
export function originalNext(config: DocumentSeriesConfig, settings: NumberingSettings, module: SeriesModule): string {
    const saved = config.defaultNumbering.find((d) => d.module === module);
    if (saved) return saved.nextCode;
    if (module === 'subOpportunity') {
        const opportunity = config.series.find((s) => s.module === 'opportunity')?.nextCode ?? originalNext(config, settings, 'opportunity');
        return parentBasedSubOpportunityCode(opportunity, 1);
    }
    const format = legacyFormat(module);
    return buildNumber(parsePattern(format.pattern).parts, format, settings, config.today, (config.counters[legacyCounterKey(module)] ?? 0) + 1);
}

export function toPayload(config: DocumentSeriesConfig, draft: NumberingDraft): SaveDocumentSeriesPayload {
    return {
        fyFormat: draft.settings.fyFormat,
        series: draft.rows.map((row): SeriesInput => {
            const edited = { ...formatOf(row), pattern: row.pattern.trim() };
            // A scheduled change: the current format stays until its day.
            if (row.appliesFrom && row.current) return { module: row.module, ...row.current, scheduled: { ...edited, appliesFrom: row.appliesFrom } };
            const moved = !row.perCompany && row.nextNumber !== null && row.nextNumber > countedNext(config, draft.settings, row);
            return { module: row.module, ...edited, ...(moved ? { nextNumber: row.nextNumber as number } : {}) };
        }),
    };
}
