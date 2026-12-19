import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalLongText } from '../../validators/common.js';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import {
    ASSIGN_MODES,
    CREATE_RECORD_MODULES,
    RUN_BRANCHES,
    MAX_MANUAL_RECORDS,
    MAX_WAIT_DAYS,
    MAX_WAIT_HOURS,
    WAIT_UNITS,
    MAX_CREATE_FIELDS,
    MAX_CREATE_PRODUCTS,
    MAX_EMAIL_ADDRESSES,
    MAX_ROUND_ROBIN_USERS,
    MAX_TODAY_OFFSET_DAYS,
    MAX_WEBHOOK_HEADERS,
    SET_FIELD_SOURCES,
    WEBHOOK_METHODS,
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

const people = (max: number, message: string) =>
    z
        .array(username)
        .max(max, { message })
        .default([])
        .transform((users) => [...new Map(users.map((u) => [u.toLowerCase(), u])).values()]);
const roleIdList = z
    .array(z.number().int().positive())
    .max(MAX_NOTIFY_ROLES, { message: `Pick at most ${MAX_NOTIFY_ROLES} roles.` })
    .default([])
    .transform((ids) => [...new Set(ids)]);
const addressList = (label: string) =>
    z
        .array(z.email({ error: `${label}: enter valid email addresses.` }).trim().toLowerCase().max(L.email))
        .max(MAX_EMAIL_ADDRESSES, { message: `${label}: at most ${MAX_EMAIL_ADDRESSES} addresses.` })
        .default([])
        .transform((list) => [...new Set(list)]);
const relationKey = z.string({ error: 'Pick the related record.' }).trim().min(1, { message: 'Pick the related record.' }).max(40);

export const actionSchema = z.discriminatedUnion(
    'type',
    [
        z.object({
            type: z.literal('setField'),
            fieldKey: z.string({ error: 'Pick the field to set.' }).trim().min(1, { message: 'Pick the field to set.' }).max(100),
            value: z.unknown().optional(),
            from: z.enum(SET_FIELD_SOURCES).default('value'),
            sourceField: z.string().trim().max(100).nullish().transform((v) => v || null),
            days: z.number().int().min(-MAX_TODAY_OFFSET_DAYS).max(MAX_TODAY_OFFSET_DAYS).nullish().transform((v) => v ?? null),
        }),
        z.object({
            type: z.literal('updateRelated'),
            relation: relationKey,
            fieldKey: z.string({ error: 'Pick the field to set.' }).trim().min(1, { message: 'Pick the field to set.' }).max(100),
            value: z.unknown().optional(),
        }),
        z.object({
            type: z.literal('assign'),
            mode: z.enum(ASSIGN_MODES).default('user'),
            username: z.string().trim().max(L.username).default(''),
            users: people(MAX_ROUND_ROBIN_USERS, `Pick at most ${MAX_ROUND_ROBIN_USERS} people.`),
            relation: z.string().trim().max(40).nullish().transform((v) => v || null),
        }),
        z
            .object({
                type: z.literal('wait'),
                amount: z.number({ error: 'Enter how long to wait.' }).int().min(1, { message: 'Wait at least 1 hour or day.' }),
                unit: z.enum(WAIT_UNITS).default('days'),
                recheck: z.boolean().default(true),
            })
            .superRefine((w, ctx) => {
                const max = w.unit === 'hours' ? MAX_WAIT_HOURS : MAX_WAIT_DAYS;
                if (w.amount > max) ctx.addIssue({ code: 'custom', path: ['amount'], message: `Wait at most ${max} ${w.unit}.` });
            }),
        z
            .object({
                type: z.literal('createRecord'),
                targetModule: z.enum(CREATE_RECORD_MODULES, { error: 'Pick what kind of record to create.' }),
                fields: z
                    .array(
                        z.object({
                            fieldKey: z.string({ error: 'Pick the field.' }).trim().min(1, { message: 'Pick the field.' }).max(100),
                            value: optionalLongText().transform((v) => v ?? ''),
                            days: z.number().int().min(-MAX_TODAY_OFFSET_DAYS).max(MAX_TODAY_OFFSET_DAYS).nullish().transform((v) => v ?? null),
                        }),
                    )
                    .max(MAX_CREATE_FIELDS, { message: `Set at most ${MAX_CREATE_FIELDS} fields.` })
                    .default([]),
                // CRM-645: fill the new record from this one first, and an opportunity's products.
                copy: z.boolean().default(false),
                products: z
                    .array(
                        z.object({
                            productId: z.string({ error: 'Pick the product.' }).trim().min(1, { message: 'Pick the product.' }).max(50),
                            quantity: z
                                .number({ error: 'Enter the quantity.' })
                                .min(1, { message: 'Quantity must be at least 1.' })
                                .max(1e6, { message: 'Quantity must be at most 1,000,000.' }),
                        }),
                    )
                    .max(MAX_CREATE_PRODUCTS, { message: `Add at most ${MAX_CREATE_PRODUCTS} products.` })
                    .default([]),
            })
            .superRefine((a, ctx) => {
                if (a.fields.length === 0 && !a.copy && a.products.length === 0) ctx.addIssue({ code: 'custom', path: ['fields'], message: 'Fill in at least one field of the new record.' });
            }),
        z.object({ type: z.literal('addNote'), text: z.string({ error: 'Write the note.' }).trim().min(1, { message: 'Write the note.' }) }),
        z.object({
            type: z.literal('createActivity'),
            activityType: z.string({ error: 'Pick the activity type.' }).trim().min(1, { message: 'Pick the activity type.' }).max(30),
            subject: mergeTitle('Subject', 300),
            dueInDays: z.number({ error: 'Enter when the activity is due.' }).int().min(0).max(MAX_DUE_DAYS),
            assignTo: z.enum(['owner', 'user']),
            username: username.nullish().transform((v) => v ?? null),
            remarks: optionalLongText().transform((v) => v ?? null),
        }),
        z.object({
            type: z.literal('sendEmail'),
            templateId: z.string({ error: 'Pick the email template.' }).trim().min(1, { message: 'Pick the email template.' }).max(50),
            customer: z.boolean().default(true),
            owner: z.boolean().default(false),
            manager: z.boolean().default(false),
            users: people(MAX_NOTIFY_USERS, `Name at most ${MAX_NOTIFY_USERS} people.`),
            roleIds: roleIdList,
            addresses: addressList('To'),
            cc: addressList('CC'),
            fromOwner: z.boolean().default(false),
        }),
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
            method: z.enum(WEBHOOK_METHODS).default('POST'),
            headers: z
                .array(
                    z.object({
                        name: z
                            .string()
                            .trim()
                            .min(1, { message: 'Name the header.' })
                            .max(100)
                            .regex(/^[A-Za-z0-9-]+$/, { message: 'A header name has letters, digits and dashes only.' }),
                        value: z.string().trim().max(1000, { message: 'A header value cannot exceed 1,000 characters.' }),
                    }),
                )
                .max(MAX_WEBHOOK_HEADERS, { message: `At most ${MAX_WEBHOOK_HEADERS} headers.` })
                .default([]),
            /** Merge text that must come out as JSON; empty = the record. */
            body: optionalLongText().transform((v) => (v && v.trim() ? v : null)),
            signed: z.boolean().default(false),
            signingId: z.string().trim().max(40).nullish().transform((v) => v || null),
            signingKid: z.string().trim().max(8).nullish().transform((v) => v || null),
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
    /** "Otherwise" (CRM-636): run when the conditions don't hold. */
    elseActions: z.array(actionSchema).max(MAX_ACTIONS, { message: `"Otherwise" can have at most ${MAX_ACTIONS} actions.` }).default([]),
    stopLater: z.boolean().default(false),
    runOnce: z.boolean().default(false),
    dailyCap: dailyCapSchema.default(DEFAULT_DAILY_CAP),
    /** Log runs that don't match (CRM-637). */
    logSkipped: z.boolean().default(false),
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
/** A built-in rule (CRM-642): on / off, the conditions that narrow it, and its settings (checked against the dropdowns). */
export const builtInRuleUpdateSchema = z.object({
    isActive: z.boolean(),
    conditions: conditionGroupSchema.default({ match: 'all', conditions: [] }),
    settings: z
        .record(
            z.string().max(40),
            z.union([z.string().trim().max(200), z.number().int(), z.array(z.object({ from: z.string().trim().max(200), to: z.string().trim().max(200) })).max(50, { message: 'At most 50 rows.' })]),
        )
        .default({}),
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the rule’s last update time.' }),
});
export type BuiltInRuleUpdateInput = z.infer<typeof builtInRuleUpdateSchema>;
/** "Reset to built-in": the `updatedAt` the client read. */
export const ruleStampSchema = z.object({ updatedAt: z.iso.datetime({ offset: true }) });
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

/** GET /rules/:id/signing-secret?action=<index of the webhook action>. */
export const signingSecretQuerySchema = z.object({ branch: z.enum(RUN_BRANCHES).default('then'), action: z.coerce.number().int().min(0).max(MAX_ACTIONS - 1) });

/** POST /run (Run workflow, CRM-637): a rule run now on records of its module (one: at once, more: queued). */
export const runBodySchema = z.object({
    module: workflowModuleSchema,
    ruleId: z.string({ error: 'Pick a rule.' }).trim().min(1, { message: 'Pick a rule.' }).max(50),
    ids: z
        .array(z.string().trim().min(1).max(50), { error: 'Pick the records to run it on.' })
        .min(1, { error: 'Pick the records to run it on.' })
        .max(MAX_MANUAL_RECORDS, { error: `A rule runs on at most ${MAX_MANUAL_RECORDS.toLocaleString('en-IN')} records at once.` })
        .transform((ids) => [...new Set(ids)]),
});
export type RunBodyInput = z.infer<typeof runBodySchema>;
