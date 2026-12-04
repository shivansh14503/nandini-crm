import { z } from 'zod';
import { optionalInstant, optionalLongText, requiredDate } from '../../validators/common.js';
import { RESTORE_DRILL_LIMITS, RESTORE_DRILL_RESULTS, RESTORE_DRILL_STEP_KEYS } from './systemHealth.rules.js';

const { earliestDate, restoreMinutes } = RESTORE_DRILL_LIMITS;

/** Blank / null → undefined, so the dialog can send an empty minutes field. */
const blankToUndefined = (value: unknown) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value);

/**
 * `POST /api/admin/system-health/restore-drills`: one restore drill. `today` is the business-timezone date (IST), the
 * latest `performedOn` allowed. Unknown keys are refused (strict).
 */
export const restoreDrillBodySchema = (today: string) =>
    z
        .object({
            performedOn: requiredDate('Date').superRefine((value, ctx) => {
                if (typeof value !== 'string') return;
                if (value > today) ctx.addIssue({ code: 'custom', message: 'Date can’t be in the future.' });
                else if (value < earliestDate) ctx.addIssue({ code: 'custom', message: `Date can’t be before ${earliestDate.slice(0, 4)}.` });
            }),
            result: z.enum(RESTORE_DRILL_RESULTS, { error: 'Result must be passed or failed.' }),
            backupFinishedAt: optionalInstant('Backup'),
            restoreMinutes: z.preprocess(
                blankToUndefined,
                z
                    .number({ error: 'Restore time must be a number of minutes.' })
                    .int('Restore time must be a whole number of minutes.')
                    .min(restoreMinutes.min, `Restore time must be at least ${restoreMinutes.min} minutes.`)
                    .max(restoreMinutes.max, `Restore time can be at most ${restoreMinutes.max.toLocaleString('en-IN')} minutes (7 days).`)
                    .optional(),
            ),
            stepsDone: z
                .array(z.enum(RESTORE_DRILL_STEP_KEYS, { error: 'Unknown checklist step.' }), { error: 'Steps done must be a list of checklist steps.' })
                .default([])
                .refine((steps) => new Set(steps).size === steps.length, { message: 'A checklist step is listed twice.' }),
            note: optionalLongText(),
        })
        .strict();

export type RestoreDrillBody = z.infer<ReturnType<typeof restoreDrillBodySchema>>;
