import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalLongText } from '../../validators/common.js';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import {
    DATE_DIRECTIONS,
    LAST_DAY_OF_MONTH,
    MAX_MONTH_DAY,
    SCHEDULE_FREQUENCIES,
    DEFAULT_DAILY_CAP,
    MAX_ACTIONS,
    MAX_DAILY_CAP,
    MAX_DATE_OFFSET_DAYS,
    MAX_DUE_DAYS,
    MAX_NOTIFY_ROLES,
    MAX_NOTIFY_USERS,
    MAX_RULES_PER_MODULE,
    MAX_WATCHED_FIELDS,
    WEBHOOK_URL_MAX,
    WORKFLOW_MODULES,
    RUN_OUTCOMES,
} from './workflow.constants.js';

/**
 * Request shapes of /api/admin/workflows (AUT-01). These check the shape; `workflow.rules.ts` checks the rule against
 * the module's fields, people, roles and templates when it is saved.
 */

export const workflowModuleSchema = z.enum(WORKFLOW_MODULES, { error: `Module must be one of: ${WORKFLOW_MODULES.join(', ')}.` });

const fieldKey = z.string().trim().min(1).max(100);
const username = z.string().trim().min(1).max(L.username);

export const triggerSchema = z.discriminatedUnion(
    'type',
    [
        z.object({ type: z.literal('created') }),
        z.object({ type: z.literal('updated') }),
        z.object({ type: z.literal('saved') }),
        z.object({ type: z.literal('ownerChanged') }),
        z.object({ type: z.literal('converted') }),
        z.object({ type: z.literal('deleted') }),
        z.object({ type: z.literal('restored') }),
        z.object({
            type: z.literal('fieldChanged'),
            fields: z
                .array(fieldKey)
                .min(1, { message: 'Pick the fields whose change runs the rule.' })
                .max(MAX_WATCHED_FIELDS, { message: `A rule can watch at most ${MAX_WATCHED_FIELDS} fields.` })
                .transform((fields) => [...new Set(fields)]),
        }),
        z.object({
            type: z.literal('date'),
            field: fieldKey,
            days: z.number({ error: 'Enter the number of days.' }).int().min(0).max(MAX_DATE_OFFSET_DAYS, { message: `At most ${MAX_DATE_OFFSET_DAYS} days.` }),
            direction: z.enum(DATE_DIRECTIONS),
            hour: z.number({ error: 'Pick the hour the rule runs.' }).int().min(0).max(23),
        }),
        z
            .object({
                type: z.literal('schedule'),
                frequency: z.enum(SCHEDULE_FREQUENCIES, { error: 'Pick how often the rule runs.' }),
                dayOfPeriod: z.number().int().nullish().transform((v) => v ?? null),
                hour: z.number({ error: 'Pick the hour the rule runs.' }).int().min(0).max(23),
            })
            .superRefine((t, ctx) => {
                if (t.frequency === 'weekly' && (t.dayOfPeriod === null || t.dayOfPeriod < 1 || t.dayOfPeriod > 7)) {
                    ctx.addIssue({ code: 'custom', path: ['dayOfPeriod'], message: 'Pick the day of the week.' });
                }
                if (t.frequency === 'monthly' && (t.dayOfPeriod === null || t.dayOfPeriod < 1 || (t.dayOfPeriod > MAX_MONTH_DAY && t.dayOfPeriod !== LAST_DAY_OF_MONTH))) {
                    ctx.addIssue({ code: 'custom', path: ['dayOfPeriod'], message: `Pick a day from 1 to ${MAX_MONTH_DAY}, or the last day of the month.` });
                }
            })
            .transform((t) => ({ ...t, dayOfPeriod: t.frequency === 'weekly' || t.frequency === 'monthly' ? t.dayOfPeriod : null })),
    ],
    { error: 'Pick when the rule runs.' },
);

const mergeTitle = (label: string, max: number) =>
    z.string({ error: `${label} is required.` }).trim().min(1, { message: `${label} is required.` }).max(max, { message: `${label} cannot exceed ${max} characters.` });

export const actionSchema = z.discriminatedUnion(
    'type',
    [
        z.object({
            type: z.literal('setField'),
            fieldKey: z.string({ error: 'Pick the field to set.' }).trim().min(1, { message: 'Pick the field to set.' }).max(100),
            value: z.unknown().optional(),
        }),
        z.object({ type: z.literal('assign'), username: z.string({ error: 'Pick the person.' }).trim().min(1, { message: 'Pick the person.' }).max(L.username) }),
        z.object({
            type: z.literal('createActivity'),
            activityType: z.string({ error: 'Pick the activity type.' }).trim().min(1, { message: 'Pick the activity type.' }).max(30),
            subject: mergeTitle('Subject', 300),
            dueInDays: z.number({ error: 'Enter when the activity is due.' }).int().min(0).max(MAX_DUE_DAYS),
            assignTo: z.enum(['owner', 'user']),
            username: username.nullish().transform((v) => v ?? null),
            remarks: optionalLongText().transform((v) => v ?? null),
        }),
        z.object({ type: z.literal('sendEmail'), templateId: z.string({ error: 'Pick the email template.' }).trim().min(1, { message: 'Pick the email template.' }).max(50) }),
        z.object({
            type: z.literal('notify'),
            owner: z.boolean().default(false),
            manager: z.boolean().default(false),
            users: z
                .array(username)
                .max(MAX_NOTIFY_USERS, { message: `Name at most ${MAX_NOTIFY_USERS} people.` })
                .default([])
                .transform((users) => [...new Map(users.map((u) => [u.toLowerCase(), u])).values()]),
            roleIds: z
                .array(z.number().int().positive())
                .max(MAX_NOTIFY_ROLES, { message: `Pick at most ${MAX_NOTIFY_ROLES} roles.` })
                .default([])
                .transform((ids) => [...new Set(ids)]),
            title: mergeTitle('Title', 200),
            message: optionalLongText().transform((v) => v ?? ''),
        }),
        z.object({
            type: z.literal('webhook'),
            url: z
                .string({ error: 'Enter the address to call.' })
                .trim()
                .min(1, { message: 'Enter the address to call.' })
                .max(WEBHOOK_URL_MAX, { message: `The address cannot exceed ${WEBHOOK_URL_MAX} characters.` }),
        }),
    ],
    { error: 'Pick what the action does.' },
);

const nameSchema = z.string({ error: 'Give the rule a name.' }).trim().min(1, { message: 'Give the rule a name.' }).max(120, { message: 'A rule name cannot exceed 120 characters.' });
const actionsSchema = z.array(actionSchema).min(1, { message: 'Add at least one action.' }).max(MAX_ACTIONS, { message: `A rule can have at most ${MAX_ACTIONS} actions.` });
const dailyCapSchema = z.number({ error: 'Enter the most runs a day.' }).int().min(1).max(MAX_DAILY_CAP, { message: `At most ${MAX_DAILY_CAP.toLocaleString('en-IN')} runs a day.` });

const ruleBody = {
    name: nameSchema,
    description: optionalLongText().transform((v) => v ?? null),
    isActive: z.boolean().default(true),
    trigger: triggerSchema,
    conditions: conditionGroupSchema.default({ match: 'all', conditions: [] }),
    actions: actionsSchema,
    runOnce: z.boolean().default(false),
    dailyCap: dailyCapSchema.default(DEFAULT_DAILY_CAP),
};

export const ruleModuleQuerySchema = z.object({ module: workflowModuleSchema });
export const ruleIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const ruleCreateSchema = z.object({ module: workflowModuleSchema, ...ruleBody });
export type RuleCreateInput = z.infer<typeof ruleCreateSchema>;
/** A rule as the editor sends it to "Test on a record" (not saved). */
export const ruleDraftSchema = z.object({ ...ruleBody });
export type RuleDraftInput = z.infer<typeof ruleDraftSchema>;
export const ruleUpdateSchema = z.object({
    ...ruleBody,
    /** The `updatedAt` the client read: a rule changed since answers 409 STALE_WRITE. */
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the rule’s last update time.' }),
});
export type RuleUpdateInput = z.infer<typeof ruleUpdateSchema>;
/** On / off alone (the list's switch). */
export const ruleActiveSchema = z.object({ isActive: z.boolean(), updatedAt: z.iso.datetime({ offset: true }) });
export const ruleOrderSchema = z.object({ module: workflowModuleSchema, ids: z.array(z.string().trim().min(1).max(50)).max(MAX_RULES_PER_MODULE) });

export const testBodySchema = z.object({
    module: workflowModuleSchema,
    /** The record's id or number (`LD-1004`). */
    record: z.string().trim().min(1).max(100),
    rule: ruleDraftSchema,
});

export const runListQuerySchema = z.object({
    module: workflowModuleSchema,
    ruleId: z.string().trim().min(1).max(50).optional(),
    outcome: z.enum(RUN_OUTCOMES).optional(),
    /** Keyset: the last id of the previous page. */
    cursor: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
});
