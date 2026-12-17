import { z } from 'zod';
import {
    dayKey,
    FY_FORMATS,
    longestModuleNumber,
    MAX_PATTERN_LENGTH,
    MAX_STARTING_NUMBER,
    parseDayKey,
    RESET_PERIODS,
    SERIES_MODULE_LABELS,
    SERIES_MODULES,
    seriesIssues,
    type CalendarDay,
    type NumberingSettings,
} from './numbering/numbering.js';

/**
 * Body of PUT /api/document-series. `series` is the full list of admin-added series: a module left out goes back to
 * its original numbering. Each pattern is checked with the numbering core's `seriesIssues` (the admin page shows the
 * same problems while typing): one running number, known blocks, the reset period shown in the number, 50 characters,
 * per-company counting only for quotations with `{company}`. The financial year start month, the principal company's
 * Number code (both Admin › Company Details) and today are given by the server, not the body.
 */

const formatFields = {
    pattern: z.string().trim().min(1, { message: 'Enter a pattern.' }).max(MAX_PATTERN_LENGTH, { message: `The pattern can be at most ${MAX_PATTERN_LENGTH} characters.` }),
    resetPeriod: z.enum(RESET_PERIODS),
    startingNumber: z
        .number()
        .int()
        .min(1, { message: 'Starting number must be at least 1.' })
        .max(MAX_STARTING_NUMBER, { message: 'Starting number cannot exceed 99,999,999.' }),
    allCaps: z.boolean(),
    perCompany: z.boolean().default(false),
};

const seriesSchema = z.object({
    module: z.enum(SERIES_MODULES),
    ...formatFields,
    /** Move the current period's count forward: the next record gets this number. Left out = keep counting. */
    nextNumber: z.number().int().min(1).max(MAX_STARTING_NUMBER, { message: 'Next number cannot exceed 99,999,999.' }).optional(),
    /** A change that takes over on `appliesFrom` (YYYY-MM-DD, after today); left out = no scheduled change. */
    scheduled: z
        .object({ ...formatFields, appliesFrom: z.string().trim().refine((text) => parseDayKey(text) !== null, { message: 'Pick the day the change applies from.' }) })
        .optional(),
});

export interface SaveDocumentSeriesContext {
    fyStartMonth: number;
    /** The principal company's Number code ('' = none). */
    companyCode: string;
    /** Today on the business calendar: a scheduled change must start after it. */
    today: CalendarDay;
}

export function saveDocumentSeriesSchema({ fyStartMonth, companyCode, today }: SaveDocumentSeriesContext) {
    return z
        .object({
            fyFormat: z.enum(FY_FORMATS),
            series: z.array(seriesSchema).max(SERIES_MODULES.length),
        })
        .superRefine((body, ctx) => {
            const settings: NumberingSettings = { companyCode, fyStartMonth, fyFormat: body.fyFormat };
            const opportunity = body.series.find((s) => s.module === 'opportunity');
            // `{parent}`: the longest opportunity number, now or after its scheduled change.
            const parentLength = Math.max(
                longestModuleNumber('opportunity', opportunity, settings),
                opportunity?.scheduled ? longestModuleNumber('opportunity', opportunity.scheduled, settings) : 0,
            );
            const seen = new Set<string>();
            body.series.forEach((series, index) => {
                const label = SERIES_MODULE_LABELS[series.module];
                if (seen.has(series.module)) {
                    ctx.addIssue({ code: 'custom', message: `${label} is listed more than once.`, path: ['series', index, 'module'] });
                }
                seen.add(series.module);
                for (const message of seriesIssues(series.module, series, { settings, parentLength })) {
                    ctx.addIssue({ code: 'custom', message: `${label}: ${message}`, path: ['series', index, 'pattern'] });
                }
                if (series.perCompany && series.nextNumber !== undefined) {
                    const message = `${label}: the next number can't be moved while each issuing company counts separately.`;
                    ctx.addIssue({ code: 'custom', message, path: ['series', index, 'nextNumber'] });
                }
                const scheduled = series.scheduled;
                if (!scheduled) return;
                for (const message of seriesIssues(series.module, scheduled, { settings, parentLength })) {
                    ctx.addIssue({ code: 'custom', message: `${label} (scheduled change): ${message}`, path: ['series', index, 'scheduled', 'pattern'] });
                }
                if (parseDayKey(scheduled.appliesFrom) && scheduled.appliesFrom <= dayKey(today)) {
                    const message = `${label}: a scheduled change must start after today; to change the number now, save it without a date.`;
                    ctx.addIssue({ code: 'custom', message, path: ['series', index, 'scheduled', 'appliesFrom'] });
                }
            });
        });
}

export type SaveDocumentSeriesInput = z.infer<ReturnType<typeof saveDocumentSeriesSchema>>;
