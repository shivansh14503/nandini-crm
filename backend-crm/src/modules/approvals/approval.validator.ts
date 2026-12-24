import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalLongText } from '../../validators/common.js';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import {
    APPROVAL_MODULES,
    MAX_PROCESSES_PER_MODULE,
    MAX_STEPS,
    MAX_STEP_GROUPS,
    MAX_STEP_ROLES,
    MAX_STEP_USERS,
    MAX_WAIT_HOURS,
    REQUEST_STATUSES,
    STEP_MODES,
    WHEN_NOBODY,
    HOLD_ACTIONS,
} from './approval.constants.js';

/**
 * Request shapes of /api/admin/approvals and /api/approvals (AUT-03). These check the shape; `approval.processes.ts`
 * checks a process against the module's fields, people, roles and groups when it is saved.
 */

export const approvalModuleSchema = z.enum(APPROVAL_MODULES, { error: `Module must be one of: ${APPROVAL_MODULES.join(', ')}.` });

const username = z.string().trim().min(1).max(L.username);
const optionalUsername = username.nullish().transform((v) => v ?? null);
const ids = (max: number, what: string) =>
    z
        .array(z.number().int().positive())
        .max(max, { message: `Pick at most ${max} ${what}.` })
        .default([])
        .transform((list) => [...new Set(list)]);

/** A step: any mix of the requester's manager, named people, roles and groups (CRM-650); `approval.processes.ts` checks it names someone. */
export const stepSchema = z.object({
    manager: z.boolean().default(false),
    users: z
        .array(username)
        .max(MAX_STEP_USERS, { message: `Name at most ${MAX_STEP_USERS} people.` })
        .default([])
        .transform((users) => [...new Map(users.map((u) => [u.toLowerCase(), u])).values()]),
    roleIds: ids(MAX_STEP_ROLES, 'roles'),
    groupIds: ids(MAX_STEP_GROUPS, 'groups'),
    mode: z.enum(STEP_MODES).default('any'),
});

const hours = (label: string) =>
    z
        .number({ error: `Enter ${label} in business hours.` })
        .int({ message: 'Enter whole hours.' })
        .min(1, { message: 'Enter at least 1 hour.' })
        .max(MAX_WAIT_HOURS, { message: `At most ${MAX_WAIT_HOURS} hours.` })
        .nullish()
        .transform((v) => v ?? null);

const processBody = {
    name: z.string({ error: 'Give the process a name.' }).trim().min(1, { message: 'Give the process a name.' }).max(120, { message: 'A name cannot exceed 120 characters.' }),
    description: optionalLongText().transform((v) => v ?? null),
    isActive: z.boolean().default(true),
    conditions: conditionGroupSchema.default({ match: 'all', conditions: [] }),
    steps: z.array(stepSchema).min(1, { message: 'Add at least one step.' }).max(MAX_STEPS, { message: `A process can have at most ${MAX_STEPS} steps.` }),
    reminderHours: hours('the reminder'),
    escalateHours: hours('the escalation'),
    escalateTo: optionalUsername,
    fallbackApprover: optionalUsername,
    whenNobody: z.enum(WHEN_NOBODY).default('admins'),
    /** A full admin who reports to nobody needs no approval (CRM-699). */
    exemptAdmins: z.boolean().default(false),
    /** What a record that isn't approved can't do (CRM-653); left out: every hold of the module. */
    holds: z
        .array(z.enum(HOLD_ACTIONS))
        .max(HOLD_ACTIONS.length)
        .nullish()
        .transform((v) => v ?? null),
};

const updatedAt = z.iso.datetime({ offset: true, error: 'updatedAt must be the process’s last update time.' });

export const processModuleQuerySchema = z.object({ module: approvalModuleSchema });
export const idParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const processDraftSchema = z.object(processBody);
export type ProcessDraftInput = z.infer<typeof processDraftSchema>;
export const processCreateSchema = z.object({ module: approvalModuleSchema, ...processBody });
export type ProcessCreateInput = z.infer<typeof processCreateSchema>;
/** `updatedAt` as the client read it: a process changed since answers 409 STALE_WRITE. */
export const processUpdateSchema = z.object({ ...processBody, updatedAt });
export type ProcessUpdateInput = z.infer<typeof processUpdateSchema>;
export const processActiveSchema = z.object({ isActive: z.boolean(), updatedAt });
export const processOrderSchema = z.object({ module: approvalModuleSchema, ids: z.array(z.string().trim().min(1).max(50)).max(MAX_PROCESSES_PER_MODULE) });

const paging = {
    /** Keyset: the `nextCursor` of the previous page. */
    cursor: z.string().trim().min(1).max(60).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
};

export const adminRequestListSchema = z.object({ module: approvalModuleSchema.optional(), status: z.enum(REQUEST_STATUSES).optional(), processId: z.string().trim().min(1).max(50).optional(), ...paging });
export const myRequestListSchema = z.object({ tab: z.enum(['waiting', 'sent', 'decided']).default('waiting'), ...paging });
export const recordParamSchema = z.object({ module: approvalModuleSchema, id: z.string().trim().min(1).max(50) });
/** A rejection must say why; an approval may. */
export const approveBodySchema = z.object({ comment: optionalLongText().transform((v) => v ?? null) });
export const rejectBodySchema = z.object({
    comment: z.string({ error: 'Say why you are rejecting it.' }).trim().min(1, { message: 'Say why you are rejecting it.' }),
});
