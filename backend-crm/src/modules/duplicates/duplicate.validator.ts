import { z } from 'zod';
import { MAX_EMAILS_PER_RECORD } from '../shared/entityEmails.js';
import { DUP_MODULES } from './core/rules.js';

/** POST /api/duplicates/check and the admin test panel: request bodies. */

// A list (emails) holds at most as many values as a record may (20), so checking a full record never answers 400.
const fieldValue = z.union([z.string().max(320), z.array(z.string().max(320)).max(MAX_EMAILS_PER_RECORD)]);
const values = z
    .record(z.string().max(60), fieldValue)
    .refine((v) => Object.keys(v).length <= 10, { message: 'Send at most 10 fields.' });

export const duplicateCheckSchema = z.object({
    module: z.enum(DUP_MODULES),
    recordId: z.string().trim().min(1).max(50).optional(),
    values,
    excludeRecords: z
        .array(z.object({ module: z.enum(DUP_MODULES), id: z.string().trim().min(1).max(50) }))
        .max(5)
        .optional(),
});
export type DuplicateCheckInput = z.infer<typeof duplicateCheckSchema>;

export const duplicateRulesTestSchema = z.object({
    module: z.enum(DUP_MODULES),
    values,
    /** The draft rule list of that module (validated with `validateModuleRules`). */
    rules: z.array(z.unknown()).max(50).optional(),
});
