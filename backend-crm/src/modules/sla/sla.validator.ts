import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalLongText } from '../../validators/common.js';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import { MAX_PAUSE_STATUSES, MAX_SLA_POLICIES, MAX_TARGET_MINUTES } from './sla.constants.js';

/**
 * Request shapes of /api/admin/sla-policies (AUT-04). These check the shape; `sla.policies.ts` checks a policy against
 * the ticket's fields, statuses, priorities and people when it is saved.
 */

const minutes = (label: string) =>
    z
        .number({ error: `Enter the ${label} time.` })
        .int({ message: 'Enter whole minutes.' })
        .min(1, { message: 'Enter at least 1 minute.' })
        .max(MAX_TARGET_MINUTES, { message: `At most ${MAX_TARGET_MINUTES / 60} hours.` })
        .nullish()
        .transform((v) => v ?? null);

const optionalValue = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .nullish()
        .transform((v) => v || null);

const policyBody = {
    name: z.string({ error: 'Give the policy a name.' }).trim().min(1, { message: 'Give the policy a name.' }).max(120, { message: 'A name cannot exceed 120 characters.' }),
    description: optionalLongText().transform((v) => v ?? null),
    isActive: z.boolean().default(true),
    conditions: conditionGroupSchema.default({ match: 'all', conditions: [] }),
    firstResponseMinutes: minutes('first response'),
    resolutionMinutes: minutes('resolution'),
    pauseStatuses: z
        .array(z.string().trim().min(1).max(30))
        .max(MAX_PAUSE_STATUSES, { message: `Pick at most ${MAX_PAUSE_STATUSES} statuses.` })
        .default([])
        .transform((list) => [...new Map(list.map((s) => [s.toLowerCase(), s])).values()]),
    escalateTo: optionalValue(L.username),
    escalatePriority: optionalValue(20),
};

const updatedAt = z.iso.datetime({ offset: true, error: 'updatedAt must be the policy’s last update time.' });

export const slaIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const slaPolicyCreateSchema = z.object(policyBody);
export type SlaPolicyInput = z.infer<typeof slaPolicyCreateSchema>;
/** `updatedAt` as the client read it: a policy changed since answers 409 STALE_WRITE. */
export const slaPolicyUpdateSchema = z.object({ ...policyBody, updatedAt });
export const slaPolicyActiveSchema = z.object({ isActive: z.boolean(), updatedAt });
export const slaPolicyOrderSchema = z.object({ ids: z.array(z.string().trim().min(1).max(50)).max(MAX_SLA_POLICIES) });
