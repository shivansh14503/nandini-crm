import { z } from 'zod';
import { listCriteriaSchema } from '../shared/listQuery/listQuery.js';
import { MASS_ACTIONS, MASS_MODULE_KEYS } from './massAction.modules.js';

/** Most records one run changes. */
export const MAX_MASS_RECORDS = 10_000;
/** Records the preview lists. */
export const PREVIEW_SAMPLE_SIZE = 10;
/** Most runs `GET /` returns. */
export const MAX_HISTORY = 50;

const moduleSchema = z.enum(MASS_MODULE_KEYS, { error: 'Pick a module.' });
const criteriaSchema = listCriteriaSchema.nullish().transform((c) => c ?? { conditions: {} });

export const massFieldsQuerySchema = z.object({ module: moduleSchema });

export const massPreviewBodySchema = z.object({ module: moduleSchema, criteria: criteriaSchema });

export const massStartBodySchema = z.object({
    module: moduleSchema,
    criteria: criteriaSchema,
    action: z.enum(MASS_ACTIONS, { error: 'Pick an action.' }),
    /** transfer: the new owner's username. */
    assignTo: z.string().trim().max(50).optional(),
    /** update: the field to set. */
    fieldKey: z.string().trim().max(100).optional(),
    /** update: the value (null clears it); checked against the field in the service. */
    value: z.unknown().optional(),
    /** delete: the number of records the admin typed (must match the matches now). */
    confirmCount: z.coerce.number().int().min(0).optional(),
});
export type MassStartBody = z.infer<typeof massStartBodySchema>;

export const massHistoryQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(MAX_HISTORY).catch(20).default(20),
});

export const massIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });

// ── A list's Bulk update (CRM-467) ───────────────────────────────────────────

export const bulkFieldsQuerySchema = z.object({ module: moduleSchema });

export const bulkUpdateBodySchema = z.object({
    module: moduleSchema,
    /** The list's selection (ids of the module's records); each is checked again by the module's service. */
    ids: z
        .array(z.string().trim().min(1).max(50), { error: 'Select the records to update.' })
        .min(1, { error: 'Select the records to update.' })
        .max(MAX_MASS_RECORDS, { error: `A bulk update changes at most ${MAX_MASS_RECORDS.toLocaleString('en-IN')} records at once.` })
        .transform((ids) => [...new Set(ids)]),
    /** Field key → new value (null / '' / [] clears it); only the fields the user changed. */
    values: z.record(z.string().trim().min(1).max(100), z.unknown(), { error: 'Change at least one field.' }),
});
