import { z } from 'zod';
import { MAX_EMAILS_PER_RECORD } from '../shared/entityEmails.js';
import { MERGE_MODULES } from './recordMerge.modules.js';

/** /api/record-merge request bodies and queries (docs/api-plan.md §2.10). */

const id = z.string().trim().min(1).max(50);
const side = z.enum(['survivor', 'loser']);

export const mergePreviewSchema = z.object({ module: z.enum(MERGE_MODULES), survivorId: id, loserId: id });

export const mergeRequestSchema = mergePreviewSchema.extend({
    // Field keys, group keys and `customFields.<key>`; a missing key keeps the survivor's value.
    picks: z.record(z.string().max(120), side).default({}),
    phones: z.record(z.string().max(40), z.string().trim().max(40).nullable()).optional(),
    emails: z
        .object({
            leaveOnLoser: z.array(id).max(MAX_EMAILS_PER_RECORD).optional(),
            primaryId: id.optional(),
        })
        .optional(),
    renameNameLinks: z.boolean().optional(),
    versions: z.object({ survivor: z.string().min(1).max(40), loser: z.string().min(1).max(40) }),
});

export const mergeHistoryQuerySchema = z.object({
    module: z.enum(MERGE_MODULES).optional(),
    recordId: id.optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const mergeDetailsQuerySchema = z.object({
    moves: z.enum(['0', '1']).optional(),
    cursor: z.string().max(40).optional(),
});

export const mergeUndoSchema = z.object({
    // Survivor columns to put back (`customFields` for the custom field bag).
    fields: z.array(z.string().max(120)).max(500).default([]),
    acceptConflicts: z.boolean().optional(),
});

export type MergePreviewBody = z.infer<typeof mergePreviewSchema>;
export type MergeRequestBody = z.infer<typeof mergeRequestSchema>;
