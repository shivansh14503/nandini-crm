import { z } from 'zod';
import {
    FY_FORMATS,
    longestModuleNumber,
    MAX_COMPANY_CODE,
    MAX_PATTERN_LENGTH,
    MAX_STARTING_NUMBER,
    RESET_PERIODS,
    SERIES_MODULE_LABELS,
    SERIES_MODULES,
    seriesIssues,
    type NumberingSettings,
} from './numbering/numbering.js';

/**
 * Body of PUT /api/document-series. `series` is the full list of admin-added series: a module left out goes back to
 * its original numbering. Each pattern is checked with the numbering core's `seriesIssues` (the admin page shows the
 * same problems while typing): one running number, known blocks, the reset period shown in the number, 50 characters.
 * `fyStartMonth` is Admin › Company Details' (some checks depend on it), not part of the body.
 */

const seriesSchema = z.object({
    module: z.enum(SERIES_MODULES),
    pattern: z.string().trim().min(1, { message: 'Enter a pattern.' }).max(MAX_PATTERN_LENGTH, { message: `The pattern can be at most ${MAX_PATTERN_LENGTH} characters.` }),
    resetPeriod: z.enum(RESET_PERIODS),
    startingNumber: z
        .number()
        .int()
        .min(1, { message: 'Starting number must be at least 1.' })
        .max(MAX_STARTING_NUMBER, { message: 'Starting number cannot exceed 99,999,999.' }),
    allCaps: z.boolean(),
    /** Move the current period's count forward: the next record gets this number. Left out = keep counting. */
    nextNumber: z.number().int().min(1).max(MAX_STARTING_NUMBER, { message: 'Next number cannot exceed 99,999,999.' }).optional(),
});

export function saveDocumentSeriesSchema(fyStartMonth: number) {
    return z
        .object({
            companyCode: z
                .string()
                .trim()
                .max(MAX_COMPANY_CODE, { message: `Company code cannot exceed ${MAX_COMPANY_CODE} characters.` })
                .regex(/^[A-Za-z0-9]*$/, { message: 'Use letters and digits only.' })
                .default(''),
            fyFormat: z.enum(FY_FORMATS),
            series: z.array(seriesSchema).max(SERIES_MODULES.length),
        })
        .superRefine((body, ctx) => {
            const settings: NumberingSettings = { companyCode: body.companyCode, fyStartMonth, fyFormat: body.fyFormat };
            const opportunity = body.series.find((s) => s.module === 'opportunity');
            const parentLength = longestModuleNumber('opportunity', opportunity, settings);
            const seen = new Set<string>();
            body.series.forEach((series, index) => {
                if (seen.has(series.module)) {
                    ctx.addIssue({ code: 'custom', message: `${SERIES_MODULE_LABELS[series.module]} is listed more than once.`, path: ['series', index, 'module'] });
                }
                seen.add(series.module);
                for (const message of seriesIssues(series.module, series, { settings, parentLength })) {
                    ctx.addIssue({ code: 'custom', message: `${SERIES_MODULE_LABELS[series.module]}: ${message}`, path: ['series', index, 'pattern'] });
                }
            });
        });
}

export type SaveDocumentSeriesInput = z.infer<ReturnType<typeof saveDocumentSeriesSchema>>;
