import { StatusCodes } from 'http-status-codes';
import { prisma } from '../../config/prisma.js';
import type { ReportSchedule } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { businessToday } from '../../validators/notInPast.js';
import { STARTER_DASHBOARD_ID, STARTER_DASHBOARD_NAME } from '../dashboards/dashboard.definition.js';
import type { ReportModule } from '../reports/report.definition.js';
import { standardReports } from '../reports/report.standard.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import {
    describeTiming,
    MAX_SCHEDULES_PER_USER,
    SCHEDULE_ENGINE,
    type RecipientResult,
    type ReportSource,
    type RunOutcome,
    type ScheduleFormat,
    type ScheduleFrequency,
    type ScheduleRecipients,
    type ScheduleTarget,
} from './schedule.core.js';
import { resolveTarget, type ScheduleTargetRef } from './schedule.files.js';
import { nextRunOf, parseRecipients, scheduleOwner, sendToRecipient, targetRefOf, timingOf, type ScheduleRunDetail } from './schedule.runner.js';
import type { ScheduleInput, ScheduleRunListQuery, ScheduleTestInput, ScheduleUpdateInput } from './schedule.validator.js';

/**
 * Scheduled reports (RPT-04, Jira CRM-343): a person's own schedules on Reports › Scheduled. Admins of the Automation
 * area see and change everyone's. Changes are audited as CONFIG on `ReportSchedule`.
 */

export interface ReportScheduleDto {
    id: string;
    name: string;
    targetKind: ScheduleTarget;
    reportSource: ReportSource | null;
    targetId: string;
    /** The report's or dashboard's name; null when it was deleted. */
    targetName: string | null;
    /** The report's module (null for a dashboard or a deleted report). */
    module: ReportModule | null;
    format: ScheduleFormat;
    frequency: ScheduleFrequency;
    dayOfPeriod: number | null;
    hour: number;
    /** "Every Monday at 09:00". */
    timing: string;
    recipients: ScheduleRecipients;
    skipEmpty: boolean;
    isActive: boolean;
    nextRunAt: string | null;
    lastRunAt: string | null;
    lastOutcome: RunOutcome | null;
    lastResult: string | null;
    owner: string;
    ownerName: string;
    createdAt: string;
    updatedAt: string;
}

export interface ScheduleOptions {
    /** Active users with an email address: who can get the email. */
    users: { username: string; fullName: string }[];
    roles: { id: number; name: string }[];
    /** The caller manages everyone's schedules (Automation admin area). */
    managesAll: boolean;
}

export interface ScheduleRunDto {
    id: string;
    at: string;
    scheduleId: string | null;
    scheduleName: string | null;
    outcome: RunOutcome;
    result: string | null;
    detail: ScheduleRunDetail;
}

const notFound = () => HttpError.notFound('Scheduled report not found');
const stale = () =>
    new HttpError('This schedule was changed since you opened it. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const managesAll = (user: AuthUser) => hasAdminArea(user, 'automation');

/** The schedule if the user may see and change it (their own, or anyone's for an Automation admin); 404 otherwise. */
async function accessibleRow(id: string, user: AuthUser): Promise<ReportSchedule> {
    const row = await prisma.reportSchedule.findUnique({ where: { id } });
    if (!row || !(managesAll(user) || sameUser(row.createdBy, user.username))) throw notFound();
    return row;
}

/** The report or dashboard must be one the owner can open. */
async function assertTarget(ref: ScheduleTargetRef, owner: AuthUser): Promise<void> {
    if (await resolveTarget(ref, owner)) return;
    throw HttpError.badRequest('That report or dashboard was deleted or isn’t open to the schedule’s owner.', [{ path: ['targetId'], message: 'Pick the report or dashboard again.' }]);
}

/** The people must be active users and the roles must exist. */
async function assertRecipients(recipients: ScheduleRecipients): Promise<void> {
    if (recipients.users.length) {
        const found = await prisma.user.findMany({ where: { username: { in: recipients.users }, isActive: true, isGroupUser: false }, select: { username: true } });
        const known = new Set(found.map((u) => u.username.toLowerCase()));
        const missing = recipients.users.filter((u) => !known.has(u.toLowerCase()));
        if (missing.length) {
            throw HttpError.badRequest(`These people are not active users: ${missing.slice(0, 5).join(', ')}.`, [{ path: ['recipients', 'users'], message: 'Pick the people again.' }]);
        }
    }
    if (recipients.roleIds.length) {
        const count = await prisma.role.count({ where: { id: { in: recipients.roleIds } } });
        if (count !== recipients.roleIds.length) throw HttpError.badRequest('Some of the roles no longer exist.', [{ path: ['recipients', 'roleIds'], message: 'Pick the roles again.' }]);
    }
}

const rowData = (input: ScheduleInput) => ({
    name: input.name,
    targetKind: input.targetKind,
    reportSource: input.reportSource,
    targetId: input.targetId,
    format: input.format,
    frequency: input.frequency,
    dayOfPeriod: input.dayOfPeriod,
    hour: input.hour,
    recipientsJson: JSON.stringify(input.recipients),
    skipEmpty: input.skipEmpty,
    isActive: input.isActive,
});

const auditSnapshot = (row: Pick<ReportSchedule, 'name' | 'targetKind' | 'reportSource' | 'targetId' | 'format' | 'frequency' | 'dayOfPeriod' | 'hour' | 'recipientsJson' | 'skipEmpty' | 'isActive'>) => {
    const recipients = parseRecipients(row.recipientsJson);
    return {
        name: row.name,
        target: [row.targetKind, row.reportSource, row.targetId].filter(Boolean).join(':'),
        format: row.format,
        timing: describeTiming(timingOf(row)),
        recipientUsers: recipients.users.join(', ') || null,
        recipientRoleIds: recipients.roleIds.join(', ') || null,
        skipEmpty: row.skipEmpty,
        isActive: row.isActive,
    };
};

/** Names of the reports and dashboards the schedules send, and of their owners. */
async function toDtos(rows: ReportSchedule[]): Promise<ReportScheduleDto[]> {
    const ids = (kind: string, source: string | null) => [...new Set(rows.filter((r) => r.targetKind === kind && r.reportSource === source).map((r) => r.targetId))];
    const savedIds = ids('report', 'saved');
    const dashboardIds = ids('dashboard', null);
    const owners = [...new Set(rows.map((r) => r.createdBy))];
    const [saved, dashboards, users] = await Promise.all([
        savedIds.length ? prisma.report.findMany({ where: { id: { in: savedIds } }, select: { id: true, name: true, module: true } }) : [],
        dashboardIds.length ? prisma.dashboard.findMany({ where: { id: { in: dashboardIds } }, select: { id: true, name: true } }) : [],
        owners.length ? prisma.user.findMany({ where: { username: { in: owners } }, select: { username: true, fullName: true } }) : [],
    ]);
    const standard = new Map(standardReports(businessToday()).map((r) => [r.id, r]));
    const savedById = new Map(saved.map((r) => [r.id, r]));
    const dashboardById = new Map(dashboards.map((d) => [d.id, d]));
    const names = new Map(users.map((u) => [u.username.toLowerCase(), u.fullName.trim() || u.username]));
    return rows.map((row) => {
        const target =
            row.targetKind === 'dashboard'
                ? { name: row.targetId === STARTER_DASHBOARD_ID ? STARTER_DASHBOARD_NAME : (dashboardById.get(row.targetId)?.name ?? null), module: null }
                : row.reportSource === 'standard'
                  ? { name: standard.get(row.targetId)?.name ?? null, module: standard.get(row.targetId)?.module ?? null }
                  : { name: savedById.get(row.targetId)?.name ?? null, module: (savedById.get(row.targetId)?.module as ReportModule | undefined) ?? null };
        return {
            id: row.id,
            name: row.name,
            targetKind: row.targetKind as ScheduleTarget,
            reportSource: (row.reportSource as ReportSource | null) ?? null,
            targetId: row.targetId,
            targetName: target.name,
            module: target.module,
            format: row.format as ScheduleFormat,
            frequency: row.frequency as ScheduleFrequency,
            dayOfPeriod: row.dayOfPeriod,
            hour: row.hour,
            timing: describeTiming(timingOf(row)),
            recipients: parseRecipients(row.recipientsJson),
            skipEmpty: row.skipEmpty,
            isActive: row.isActive,
            nextRunAt: row.nextRunAt?.toISOString() ?? null,
            lastRunAt: row.lastRunAt?.toISOString() ?? null,
            lastOutcome: (row.lastOutcome as RunOutcome | null) ?? null,
            lastResult: row.lastResult,
            owner: row.createdBy,
            ownerName: names.get(row.createdBy.toLowerCase()) ?? row.createdBy,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
        };
    });
}

function parseDetail(json: string): ScheduleRunDetail {
    try {
        const raw = JSON.parse(json) as Partial<ScheduleRunDetail>;
        return {
            trigger: 'JOB',
            dueAt: String(raw.dueAt ?? ''),
            target: raw.target ?? null,
            results: Array.isArray(raw.results) ? raw.results : [],
            left: Number(raw.left) || 0,
            problem: raw.problem ?? null,
        };
    } catch {
        return { trigger: 'JOB', dueAt: '', target: null, results: [], left: 0, problem: null };
    }
}

export const reportScheduleService = {
    /** The user's schedules (everyone's for an Automation admin), by name. */
    async list(user: AuthUser): Promise<ReportScheduleDto[]> {
        const rows = await prisma.reportSchedule.findMany({ where: managesAll(user) ? {} : { createdBy: user.username }, orderBy: { name: 'asc' } });
        return toDtos(rows);
    },

    async get(id: string, user: AuthUser): Promise<ReportScheduleDto> {
        return (await toDtos([await accessibleRow(id, user)]))[0];
    },

    /** Who and which roles a schedule can email. */
    async options(user: AuthUser): Promise<ScheduleOptions> {
        const [users, roles] = await Promise.all([
            prisma.user.findMany({ where: { isActive: true, isGroupUser: false, email: { not: null } }, select: { username: true, fullName: true, email: true }, orderBy: { fullName: 'asc' } }),
            prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        ]);
        return {
            users: users.filter((u) => u.email?.trim()).map((u) => ({ username: u.username, fullName: u.fullName.trim() || u.username })),
            roles,
            managesAll: managesAll(user),
        };
    },

    async create(input: ScheduleInput, user: AuthUser): Promise<ReportScheduleDto> {
        await Promise.all([assertTarget(input, user), assertRecipients(input.recipients)]);
        const nextRunAt = input.isActive ? await nextRunOf(timingOf(input)) : null;
        const row = await runInTransaction(async (tx) => {
            const count = await tx.reportSchedule.count({ where: { createdBy: user.username } });
            if (count >= MAX_SCHEDULES_PER_USER) {
                throw new HttpError(`You can have at most ${MAX_SCHEDULES_PER_USER} scheduled reports. Delete one first.`, StatusCodes.CONFLICT, { code: 'SCHEDULE_LIMIT' });
            }
            const created = await tx.reportSchedule.create({ data: { ...rowData(input), nextRunAt, createdBy: user.username } });
            await auditService.record(tx, { entityType: 'ReportSchedule', entityId: created.id, action: 'CREATE', changedBy: user.username, changes: auditSnapshot(created) });
            return created;
        });
        return (await toDtos([row]))[0];
    },

    async update(id: string, input: ScheduleUpdateInput, user: AuthUser): Promise<ReportScheduleDto> {
        const before = await accessibleRow(id, user);
        if (before.updatedAt.toISOString() !== new Date(input.updatedAt).toISOString()) throw stale();
        const owner = sameUser(before.createdBy, user.username) ? user : await scheduleOwner(before.createdBy);
        if (!owner) {
            throw new HttpError(`The schedule’s owner (${before.createdBy}) is switched off. Delete it and make a new one.`, StatusCodes.CONFLICT, { code: 'SCHEDULE_OWNER_INACTIVE' });
        }
        await Promise.all([assertTarget(input, owner), assertRecipients(input.recipients)]);
        return this.write(before, rowData(input), user);
    },

    async setActive(id: string, isActive: boolean, updatedAt: string, user: AuthUser): Promise<ReportScheduleDto> {
        const before = await accessibleRow(id, user);
        if (before.updatedAt.toISOString() !== new Date(updatedAt).toISOString()) throw stale();
        if (isActive && !(await scheduleOwner(before.createdBy))) {
            throw new HttpError(`The schedule’s owner (${before.createdBy}) is switched off. Delete it and make a new one.`, StatusCodes.CONFLICT, { code: 'SCHEDULE_OWNER_INACTIVE' });
        }
        return this.write(before, { isActive }, user);
    },

    /** Saves a change; the next send time follows the timing (from now) while the schedule is on. */
    async write(before: ReportSchedule, data: Partial<ReturnType<typeof rowData>>, user: AuthUser): Promise<ReportScheduleDto> {
        const merged = { ...before, ...data };
        const timingChanged = merged.frequency !== before.frequency || merged.dayOfPeriod !== before.dayOfPeriod || merged.hour !== before.hour;
        const nextRunAt = !merged.isActive ? null : timingChanged || !before.isActive || !before.nextRunAt ? await nextRunOf(timingOf(merged)) : before.nextRunAt;
        const row = await runInTransaction(async (tx) => {
            const done = await tx.reportSchedule.updateMany({ where: { id: before.id, updatedAt: unchangedSince(before.updatedAt) }, data: { ...data, nextRunAt, updatedAt: new Date(), updatedBy: user.username } });
            if (done.count === 0) throw stale();
            const after = (await tx.reportSchedule.findUnique({ where: { id: before.id } }))!;
            const changes = diffRecords(auditSnapshot(before), auditSnapshot(after));
            if (Object.keys(changes).length > 0) {
                const action = Object.keys(changes).length === 1 && changes.isActive ? 'STATUS_CHANGE' : 'UPDATE';
                await auditService.record(tx, { entityType: 'ReportSchedule', entityId: before.id, action, changedBy: user.username, changes });
            }
            return after;
        });
        return (await toDtos([row]))[0];
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        const row = await accessibleRow(id, user);
        await runInTransaction(async (tx) => {
            await tx.reportSchedule.delete({ where: { id: row.id } });
            await auditService.record(tx, { entityType: 'ReportSchedule', entityId: row.id, action: 'DELETE', changedBy: user.username, changes: auditSnapshot(row) });
        });
    },

    /** "Send a test to me": the report or dashboard (as being edited) emailed to the caller now. Not logged as a run. */
    async sendTest(input: ScheduleTestInput, user: AuthUser): Promise<RecipientResult> {
        const target = await resolveTarget(input, user);
        if (!target) throw HttpError.badRequest('That report or dashboard was deleted or isn’t open to you.', [{ path: ['targetId'], message: 'Pick the report or dashboard again.' }]);
        const me = await prisma.user.findUnique({ where: { username: user.username }, select: { email: true, fullName: true } });
        const email = me?.email?.trim();
        if (!email) throw HttpError.badRequest('Your user has no email address. Ask an admin to add one in Admin › Users.');
        const owner = me?.fullName.trim() || user.username;
        return sendToRecipient({
            target,
            ref: input,
            format: input.format,
            recipient: { user, email, fullName: owner },
            skipEmpty: false,
            schedule: 'a test',
            ownerName: owner,
            mode: { kind: 'now' },
        });
    },

    /** The run log of the user's schedules (everyone's for an Automation admin; one with `scheduleId`), newest first. */
    async runs(query: ScheduleRunListQuery, user: AuthUser): Promise<{ items: ScheduleRunDto[]; nextCursor: string | null }> {
        let ruleIds: string[] | null = null;
        if (query.scheduleId) {
            ruleIds = [(await accessibleRow(query.scheduleId, user)).id];
        } else if (!managesAll(user)) {
            ruleIds = (await prisma.reportSchedule.findMany({ where: { createdBy: user.username }, select: { id: true } })).map((r) => r.id);
        }
        // Runs of a deleted schedule stay in the log; only Automation admins see them (they have no owner left to check).
        const rows = await prisma.ruleRun.findMany({
            where: {
                engine: SCHEDULE_ENGINE,
                ...(ruleIds ? { ruleId: { in: ruleIds } } : {}),
                ...(query.outcome ? { outcome: query.outcome } : {}),
                ...(query.cursor ? { id: { lt: BigInt(query.cursor) } } : {}),
            },
            orderBy: { id: 'desc' },
            take: query.limit + 1,
        });
        const page = rows.slice(0, query.limit);
        return {
            items: page.map((r) => ({
                id: r.id.toString(),
                at: r.createdAt.toISOString(),
                scheduleId: r.ruleId,
                scheduleName: r.ruleName,
                outcome: r.outcome as RunOutcome,
                result: r.result,
                detail: parseDetail(r.detailJson),
            })),
            nextCursor: rows.length > query.limit ? page[page.length - 1].id.toString() : null,
        };
    },
};
