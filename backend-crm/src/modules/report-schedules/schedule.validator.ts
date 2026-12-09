import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    LAST_DAY_OF_MONTH,
    MAX_MONTH_DAY,
    MAX_RECIPIENT_ROLES,
    MAX_RECIPIENT_USERS,
    REPORT_SOURCES,
    RUN_OUTCOMES,
    SCHEDULE_FORMATS,
    SCHEDULE_FREQUENCIES,
    SCHEDULE_TARGETS,
} from './schedule.core.js';

/**
 * Request shapes of /api/report-schedules (RPT-04). These check the shape; `schedule.service.ts` checks the report or
 * dashboard, the people and the roles when it is saved.
 */

const recipientsSchema = z
    .object({
        users: z
            .array(z.string().trim().min(1).max(L.username))
            .max(MAX_RECIPIENT_USERS, { message: `Pick at most ${MAX_RECIPIENT_USERS} people.` })
            .default([])
            .transform((users) => [...new Map(users.map((u) => [u.toLowerCase(), u])).values()]),
        roleIds: z
            .array(z.number().int().positive())
            .max(MAX_RECIPIENT_ROLES, { message: `Pick at most ${MAX_RECIPIENT_ROLES} roles.` })
            .default([])
            .transform((ids) => [...new Set(ids)]),
    })
    .refine((r) => r.users.length + r.roleIds.length > 0, { message: 'Pick who gets the email: people, roles or both.', path: ['users'] });

const scheduleFields = {
    name: z
        .string({ error: 'Name is required.' })
        .trim()
        .min(1, { message: 'Name is required.' })
        .max(120, { message: 'Name cannot exceed 120 characters.' }),
    targetKind: z.enum(SCHEDULE_TARGETS, { error: 'Pick a report or a dashboard.' }),
    reportSource: z.enum(REPORT_SOURCES).nullish().transform((v) => v ?? null),
    targetId: z.string({ error: 'Pick the report or dashboard.' }).trim().min(1, { message: 'Pick the report or dashboard.' }).max(50),
    format: z.enum(SCHEDULE_FORMATS, { error: 'Pick the file type.' }),
    frequency: z.enum(SCHEDULE_FREQUENCIES, { error: 'Pick how often it is sent.' }),
    dayOfPeriod: z.number().int().nullish().transform((v) => v ?? null),
    hour: z.number({ error: 'Pick the hour it is sent.' }).int().min(0).max(23),
    recipients: recipientsSchema,
    skipEmpty: z.boolean().default(false),
    isActive: z.boolean().default(true),
};

type ScheduleShape = { targetKind: string; reportSource: string | null; format: string; frequency: string; dayOfPeriod: number | null };

/** The rules between fields: a report names its source, a dashboard is a PDF, the day fits the frequency. */
function checkSchedule(value: ScheduleShape, ctx: z.RefinementCtx): void {
    if (value.targetKind === 'report' && !value.reportSource) ctx.addIssue({ code: 'custom', path: ['reportSource'], message: 'Pick the report.' });
    if (value.targetKind === 'dashboard' && value.format !== 'pdf') ctx.addIssue({ code: 'custom', path: ['format'], message: 'A dashboard is sent as a PDF.' });
    const day = value.dayOfPeriod;
    if (value.frequency === 'weekly' && (day === null || day < 1 || day > 7)) ctx.addIssue({ code: 'custom', path: ['dayOfPeriod'], message: 'Pick the weekday.' });
    if (value.frequency === 'monthly' && (day === null || day < 1 || (day > MAX_MONTH_DAY && day !== LAST_DAY_OF_MONTH))) {
        ctx.addIssue({ code: 'custom', path: ['dayOfPeriod'], message: `Pick a day from 1 to ${MAX_MONTH_DAY}, or the last day of the month.` });
    }
}

/** A dashboard has no report source; daily and working-day schedules have no day. */
function tidy<T extends ScheduleShape>(value: T): T {
    return {
        ...value,
        reportSource: value.targetKind === 'report' ? value.reportSource : null,
        dayOfPeriod: value.frequency === 'weekly' || value.frequency === 'monthly' ? value.dayOfPeriod : null,
    };
}

export const scheduleCreateSchema = z.object(scheduleFields).superRefine(checkSchedule).transform(tidy);
export type ScheduleInput = z.infer<typeof scheduleCreateSchema>;

export const scheduleUpdateSchema = z
    .object({ ...scheduleFields, updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the schedule’s last update time.' }) })
    .superRefine(checkSchedule)
    .transform(tidy);
export type ScheduleUpdateInput = z.infer<typeof scheduleUpdateSchema>;

export const scheduleActiveSchema = z.object({ isActive: z.boolean(), updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the schedule’s last update time.' }) });

/** "Send a test to me": the schedule as being edited (who gets it and when don't matter). */
export const scheduleTestSchema = z
    .object({
        name: scheduleFields.name,
        targetKind: scheduleFields.targetKind,
        reportSource: scheduleFields.reportSource,
        targetId: scheduleFields.targetId,
        format: scheduleFields.format,
    })
    .superRefine((value, ctx) => checkSchedule({ ...value, frequency: 'daily', dayOfPeriod: null }, ctx));
export type ScheduleTestInput = z.infer<typeof scheduleTestSchema>;

export const scheduleIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });

export const scheduleRunListQuerySchema = z.object({
    scheduleId: z.string().trim().min(1).max(50).optional(),
    outcome: z.enum(RUN_OUTCOMES).optional(),
    cursor: z
        .string()
        .regex(/^\d+$/)
        .optional(),
    limit: z.coerce.number().int().min(1).max(100).catch(25).default(25),
});
export type ScheduleRunListQuery = z.infer<typeof scheduleRunListQuerySchema>;
