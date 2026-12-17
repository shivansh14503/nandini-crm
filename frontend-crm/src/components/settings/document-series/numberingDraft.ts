import {
    buildNumber,
    counterKey,
    legacyCounterKey,
    legacyFormat,
    longestModuleNumber,
    longestNumberLength,
    lookAlikeModules,
    MAX_STARTING_NUMBER,
    nextNumber,
    nextResetDay,
    parentBasedSubOpportunityCode,
    parsePattern,
    SERIES_MODULE_LABELS,
    seriesIssues,
    type CalendarDay,
    type NumberingSettings,
    type SeriesFormat,
    type SeriesModule,
} from '@/lib/numbering/numbering';
import type { DocumentSeriesConfig, SaveDocumentSeriesPayload, SeriesInput } from '@/types/documentSeries.types';

/**
 * The Numbering tab's draft and its live previews, built with the same numbering core (`@/lib/numbering`) the server
 * numbers records with.
 */

export interface DraftSeries extends SeriesFormat {
    module: SeriesModule;
    label: string;
    /** The admin moved the current period's count forward to this number; null = keep counting. */
    nextNumber: number | null;
}

export interface NumberingDraft {
    settings: NumberingSettings;
    rows: DraftSeries[];
}

export const draftFrom = (config: DocumentSeriesConfig): NumberingDraft => ({
    settings: { companyCode: config.settings.companyCode, fyStartMonth: config.settings.fyStartMonth, fyFormat: config.settings.fyFormat },
    rows: config.series.map((s) => ({
        module: s.module,
        label: s.label,
        pattern: s.pattern,
        resetPeriod: s.resetPeriod,
        startingNumber: s.startingNumber,
        allCaps: s.allCaps,
        nextNumber: null,
    })),
});

export const sameFormat = (a: SeriesFormat, b: SeriesFormat) =>
    a.pattern.trim() === b.pattern.trim() && a.resetPeriod === b.resetPeriod && a.startingNumber === b.startingNumber && a.allCaps === b.allCaps;

/** `2026-12-17` ⇄ a calendar day (the date input's value). */
export const dayKey = (day: CalendarDay) => `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
export function parseDayKey(value: string): CalendarDay | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : null;
}

/** Last number issued in the period `day` falls in (0 for a period other than today's, or none yet). */
export function lastIssuedOn(config: DocumentSeriesConfig, settings: NumberingSettings, row: Pick<DraftSeries, 'module' | 'resetPeriod'>, day: CalendarDay): number {
    return config.counters[counterKey(row.module, row.resetPeriod, day, settings.fyStartMonth)] ?? 0;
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

export interface SeriesPreview {
    issues: string[];
    /** Last number issued in today's period. */
    lastIssued: number;
    /** What the counter hands out next without the admin moving it. */
    counted: number;
    /** The next record's number today. */
    next: string | null;
    /** The first number after the next reset. */
    afterReset: { day: CalendarDay; number: string } | null;
    /** The number once the count passes its digits (0999 → 1000). */
    overflow: { value: number; number: string } | null;
    longest: number;
}

export function previewSeries(config: DocumentSeriesConfig, draft: NumberingDraft, row: DraftSeries): SeriesPreview {
    const { settings } = draft;
    const opportunity = draft.rows.find((r) => r.module === 'opportunity');
    const issues = seriesIssues(row.module, row, { settings, parentLength: longestModuleNumber('opportunity', opportunity, settings) });
    const lastIssued = lastIssuedOn(config, settings, row, config.today);
    const counted = nextNumber(lastIssued, Number.isInteger(row.startingNumber) ? row.startingNumber : 1);
    if (row.nextNumber !== null) {
        if (!Number.isInteger(row.nextNumber) || row.nextNumber > MAX_STARTING_NUMBER) issues.push(`The next number must be a whole number up to ${MAX_STARTING_NUMBER.toLocaleString('en-US')}.`);
        else if (row.nextNumber < counted) issues.push(`The next number can only move forward: ${counted.toLocaleString('en-US')} or more.`);
    }
    const { parts, issues: spelling } = parsePattern(row.pattern.trim());
    if (spelling.length > 0 || !parts.some((p) => p.kind === 'seq')) {
        return { issues, lastIssued, counted, next: null, afterReset: null, overflow: null, longest: 0 };
    }

    const values = row.module === 'subOpportunity' ? { parent: sampleParent(config, draft) } : {};
    const build = (day: CalendarDay, value: number) => buildNumber(parts, row, settings, day, value, values);
    const start = Number.isInteger(row.startingNumber) && row.startingNumber > 0 ? row.startingNumber : 1;
    const nextValue = row.nextNumber !== null && row.nextNumber >= counted ? row.nextNumber : counted;
    const resetDay = nextResetDay(row.resetPeriod, config.today, settings.fyStartMonth);
    const seq = parts.find((p) => p.kind === 'seq');
    const overflowValue = 10 ** (seq?.kind === 'seq' ? seq.digits : 4);
    return {
        issues,
        lastIssued,
        counted,
        next: build(config.today, nextValue),
        afterReset: resetDay ? { day: resetDay, number: build(resetDay, start) } : null,
        overflow: overflowValue <= MAX_STARTING_NUMBER ? { value: overflowValue, number: build(config.today, overflowValue) } : null,
        longest: longestNumberLength(parts, settings, values.parent ? longestModuleNumber('opportunity', opportunity, settings) : 0),
    };
}

/** The number a record of a draft series created on `day` would get (null while its pattern has problems). */
export function numberOnDay(config: DocumentSeriesConfig, draft: NumberingDraft, row: DraftSeries, day: CalendarDay): string | null {
    const { parts, issues } = parsePattern(row.pattern.trim());
    if (issues.length > 0 || !parts.some((p) => p.kind === 'seq')) return null;
    const start = Number.isInteger(row.startingNumber) && row.startingNumber > 0 ? row.startingNumber : 1;
    const isToday = dayKey(day) === dayKey(config.today);
    const value = isToday && row.nextNumber !== null ? row.nextNumber : nextNumber(lastIssuedOn(config, draft.settings, row, day), start);
    return buildNumber(parts, row, draft.settings, day, value, row.module === 'subOpportunity' ? { parent: sampleParent(config, draft) } : {});
}

/** "Numbers would look like Contacts'" warnings, by module. */
export function lookAlikeWarnings(rows: readonly DraftSeries[]): Map<SeriesModule, string> {
    const warnings = new Map<SeriesModule, string>();
    for (const [module, others] of lookAlikeModules(rows)) {
        warnings.set(module, `Same pattern as ${others.map((m) => SERIES_MODULE_LABELS[m]).join(', ')}: their numbers would look alike.`);
    }
    return warnings;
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
        companyCode: draft.settings.companyCode,
        fyFormat: draft.settings.fyFormat,
        series: draft.rows.map((row): SeriesInput => {
            const moved = row.nextNumber !== null && row.nextNumber > countedNext(config, draft.settings, row);
            return {
                module: row.module,
                pattern: row.pattern.trim(),
                resetPeriod: row.resetPeriod,
                startingNumber: row.startingNumber,
                allCaps: row.allCaps,
                ...(moved ? { nextNumber: row.nextNumber as number } : {}),
            };
        }),
    };
}

