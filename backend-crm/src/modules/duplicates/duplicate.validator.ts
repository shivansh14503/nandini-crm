import { z } from 'zod';
import { MAX_EMAILS_PER_RECORD } from '../shared/entityEmails.js';
import { MERGE_MODULES } from '../record-merge/recordMerge.modules.js';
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

// ── Duplicate finder (DAT-02) ────────────────────────────────────────────────

const mergeModule = z.enum(MERGE_MODULES);
const recordId = z.string().trim().min(1).max(50);
const ruleId = z.string().trim().min(1).max(60);

/** GET /api/duplicates/finder-rules?module= */
export const finderRulesQuerySchema = z.object({ module: mergeModule });

/** POST /api/duplicates/groups: one page of a rule's groups. */
export const duplicateGroupsSchema = z.object({
    module: mergeModule,
    ruleId,
    cursor: z.string().max(400).optional(),
    limit: z.number().int().min(1).max(50).default(25),
});
export type DuplicateGroupsInput = z.infer<typeof duplicateGroupsSchema>;

/** At most 25 records per pair dismissal: every pair of them is written (≤ 300 rows). */
export const MAX_DISMISS_IDS = 25;

/** POST /api/duplicates/dismissals: "Not duplicates" (every pair of `ids`) or, admins only, "Ignore this value". */
export const duplicateDismissSchema = z.discriminatedUnion('kind', [
    z.object({
        module: mergeModule,
        kind: z.literal('pair'),
        ids: z.array(recordId).min(2).max(MAX_DISMISS_IDS),
        /** The rule the pair was dismissed from (informational). */
        ruleId: ruleId.optional(),
    }),
    z.object({ module: mergeModule, kind: z.literal('value'), ruleId, value: z.string().trim().min(1).max(450) }),
]);
export type DuplicateDismissInput = z.infer<typeof duplicateDismissSchema>;

/** GET /api/duplicates/dismissals?module=&cursor= */
export const dismissalListQuerySchema = z.object({
    module: mergeModule.optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
});
