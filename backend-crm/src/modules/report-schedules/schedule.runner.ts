import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import type { ReportSchedule } from '../../generated/prisma/client.js';
import { queueMail, sendMail, type MailAttachment, type MailResult } from '../../services/mail.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { isBusinessDay } from '../business-hours/businessTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { MAX_ATTACHMENT_BYTES } from '../customer-emails/customerEmail.constants.js';
import { personVars, renderTemplate } from '../email/email.templateStore.js';
import {
    describeTiming,
    MAX_RECIPIENTS_PER_RUN,
    nextRunAfter,
    runOutcome,
    runSummary,
    SCHEDULE_EMAIL_KIND,
    SCHEDULE_ENGINE,
    SWEEP_BATCH,
    type RecipientResult,
    type RunOutcome,
    type ScheduleFormat,
    type ScheduleFrequency,
    type ScheduleRecipients,
    type ScheduleTiming,
} from './schedule.core.js';
import { buildRecipientFile, resolveTarget, type ResolvedTarget, type ScheduleTargetRef } from './schedule.files.js';

/**
 * Sending scheduled reports (RPT-04): the 15-minute sweep (`crm-scheduled-reports` queue) claims the schedules that
 * are due, emails each recipient their own file, logs the run (RuleRun, engine `schedule`) and sets the next time.
 */

/** A person a schedule emails: an active, non-group user with an email address. */
export interface ScheduleRecipient {
    user: AuthUser;
    email: string;
    fullName: string;
}

export function parseRecipients(json: string | null): ScheduleRecipients {
    try {
        const raw = JSON.parse(json ?? '{}') as Partial<ScheduleRecipients>;
        return {
            users: Array.isArray(raw.users) ? raw.users.filter((u): u is string => typeof u === 'string') : [],
            roleIds: Array.isArray(raw.roleIds) ? raw.roleIds.filter((id): id is number => Number.isInteger(id)) : [],
        };
    } catch {
        return { users: [], roleIds: [] };
    }
}

export const timingOf = (row: Pick<ReportSchedule, 'frequency' | 'dayOfPeriod' | 'hour'>): ScheduleTiming => ({
    frequency: row.frequency as ScheduleFrequency,
    dayOfPeriod: row.dayOfPeriod,
    hour: row.hour,
});

export const targetRefOf = (row: Pick<ReportSchedule, 'targetKind' | 'reportSource' | 'targetId'>): ScheduleTargetRef => ({
    targetKind: row.targetKind as ScheduleTargetRef['targetKind'],
    reportSource: (row.reportSource as ScheduleTargetRef['reportSource']) ?? null,
    targetId: row.targetId,
});

/** When the schedule is next due after `after` (working days from Admin › Business Hours and the holidays). */
export async function nextRunOf(timing: ScheduleTiming, after = new Date()): Promise<Date | null> {
    const calendar = timing.frequency === 'workdays' ? await businessCalendar(after) : null;
    return nextRunAfter(timing, after, ENV.BUSINESS_TIMEZONE, (day) => (calendar ? isBusinessDay(calendar, day) : true));
}

const userSelect = { id: true, username: true, role: true, email: true, fullName: true, isActive: true, isGroupUser: true } as const;

/** The schedule owner as a signed-in user would be; null when the account is gone or switched off. */
export async function scheduleOwner(username: string): Promise<(AuthUser & { fullName: string }) | null> {
    const user = await prisma.user.findUnique({ where: { username }, select: userSelect });
    if (!user || !user.isActive) return null;
    return { id: user.id, username: user.username, role: user.role, fullName: user.fullName.trim() || user.username };
}

/** The people (by username) and the members of the roles, deduped, at most MAX_RECIPIENTS_PER_RUN; `left` counts the rest. */
export async function recipientsOf(recipients: ScheduleRecipients): Promise<{ people: ScheduleRecipient[]; left: number; noEmail: string[] }> {
    const roles = recipients.roleIds.length ? await prisma.role.findMany({ where: { id: { in: recipients.roleIds } }, select: { name: true } }) : [];
    const or = [
        ...(recipients.users.length ? [{ username: { in: recipients.users } }] : []),
        ...(roles.length ? [{ role: { in: roles.map((r) => r.name) } }] : []),
    ];
    if (or.length === 0) return { people: [], left: 0, noEmail: [] };
    const users = await prisma.user.findMany({ where: { isActive: true, isGroupUser: false, OR: or }, select: userSelect, orderBy: { username: 'asc' } });
    const noEmail = users.filter((u) => !u.email?.trim()).map((u) => u.username);
    const people = users
        .filter((u) => u.email?.trim())
        .map((u) => ({ user: { id: u.id, username: u.username, role: u.role }, email: u.email!.trim(), fullName: u.fullName.trim() || u.username }));
    return { people: people.slice(0, MAX_RECIPIENTS_PER_RUN), left: Math.max(0, people.length - MAX_RECIPIENTS_PER_RUN), noEmail };
}

const appUrl = (path: string) => `${ENV.MAIL.APP_PUBLIC_URL}${path}`;

export function targetPath(ref: ScheduleTargetRef): string {
    if (ref.targetKind === 'dashboard') return `/dashboard?id=${encodeURIComponent(ref.targetId)}`;
    return ref.reportSource === 'standard' ? `/reports/standard/${encodeURIComponent(ref.targetId)}` : `/reports/${encodeURIComponent(ref.targetId)}`;
}

interface SendInput {
    target: ResolvedTarget;
    ref: ScheduleTargetRef;
    format: ScheduleFormat;
    recipient: ScheduleRecipient;
    skipEmpty: boolean;
    schedule: string;
    ownerName: string;
    /** Scheduled sends are queued once per run and person; a test is sent now. */
    mode: { kind: 'queue'; dedupeKey: string } | { kind: 'now' };
}

const mailOutcome = (result: MailResult, username: string, email: string, note: string): RecipientResult => {
    if (result.status === 'sent' || result.status === 'queued') return { username, status: 'sent', message: `Emailed ${email}${note}` };
    if (result.status === 'duplicate') return { username, status: 'skipped', message: 'Already emailed for this run' };
    return { username, status: 'failed', message: result.error ?? 'The email could not be sent' };
};

/** Builds one person's file and emails it. Never throws: what happened is the result. */
export async function sendToRecipient(input: SendInput): Promise<RecipientResult> {
    const { recipient } = input;
    const username = recipient.user.username;
    try {
        const file = await buildRecipientFile(input.target, input.format, recipient.user);
        if (!file.ok) return { username, status: 'skipped', message: file.reason };
        if (file.empty && input.skipEmpty) return { username, status: 'skipped', message: 'No records: not sent' };
        const tooBig = file.data.length > MAX_ATTACHMENT_BYTES;
        const attachments: MailAttachment[] = tooBig ? [] : [{ fileName: file.fileName, contentType: file.mimeType, content: file.data }];
        const details = tooBig ? `${file.details} The file is over ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB, so it isn’t attached: open it in the CRM.` : file.details;
        const email = await renderTemplate(SCHEDULE_EMAIL_KIND, {
            ...personVars({ fullName: recipient.fullName, username }),
            reportName: input.target.name,
            schedule: input.schedule,
            details,
            ownerName: input.ownerName,
            url: appUrl(targetPath(input.ref)),
        });
        const mail = {
            to: recipient.email,
            toUsername: username,
            subject: email.subject,
            html: email.html,
            text: email.text,
            kind: SCHEDULE_EMAIL_KIND,
            templateKey: SCHEDULE_EMAIL_KIND,
            ...(attachments.length ? { extras: { attachments } } : {}),
        };
        const result = input.mode.kind === 'queue' ? await queueMail({ ...mail, dedupeKey: input.mode.dedupeKey }) : await sendMail(mail);
        return mailOutcome(result, username, recipient.email, tooBig ? ' without the file (too big)' : '');
    } catch (err) {
        return { username, status: 'failed', message: (err as Error).message || 'The report could not be made' };
    }
}

export interface ScheduleRunDetail {
    trigger: 'JOB';
    /** The send time this run was for (ISO). */
    dueAt: string;
    target: string | null;
    results: RecipientResult[];
    /** People left out past MAX_RECIPIENTS_PER_RUN. */
    left: number;
    /** Why nobody was emailed (owner gone, report deleted…), when that is the case. */
    problem: string | null;
}

async function writeRun(row: ReportSchedule, module: string, outcome: RunOutcome, result: string, detail: ScheduleRunDetail): Promise<void> {
    await prisma.ruleRun.create({
        data: {
            engine: SCHEDULE_ENGINE,
            module,
            entityType: 'ReportSchedule',
            entityId: row.id,
            ruleId: row.id,
            ruleName: row.name.slice(0, 120),
            outcome,
            result: result.slice(0, 200),
            detailJson: JSON.stringify(detail),
            trigger: 'JOB',
            actor: row.createdBy,
        },
    });
}

/** Runs a claimed schedule for the send time `dueAt`: every recipient, the run log, the schedule's last run. */
export async function runSchedule(row: ReportSchedule, dueAt: Date): Promise<{ outcome: RunOutcome; result: string }> {
    const ref = targetRefOf(row);
    const runKey = dueAt.toISOString();
    const finish = async (outcome: RunOutcome, result: string, detail: Omit<ScheduleRunDetail, 'trigger' | 'dueAt'>, module: string, switchOff = false) => {
        await writeRun(row, module, outcome, result, { trigger: 'JOB', dueAt: runKey, ...detail });
        await prisma.reportSchedule.update({
            where: { id: row.id },
            data: { lastRunAt: new Date(), lastOutcome: outcome, lastResult: result.slice(0, 500), ...(switchOff ? { isActive: false, nextRunAt: null } : {}) },
        });
        return { outcome, result };
    };

    const owner = await scheduleOwner(row.createdBy);
    if (!owner) {
        const problem = `${row.createdBy}’s account is switched off or deleted, so the schedule was turned off.`;
        return finish('failed', 'Owner inactive: turned off', { target: null, results: [], left: 0, problem }, row.targetKind === 'dashboard' ? 'dashboards' : 'reports', true);
    }
    const target = await resolveTarget(ref, owner);
    const module = target?.kind === 'report' ? target.module : 'dashboards';
    if (!target) {
        const problem = `The ${row.targetKind} was deleted or is no longer open to ${owner.fullName}, so the schedule was turned off.`;
        return finish('failed', `${row.targetKind === 'dashboard' ? 'Dashboard' : 'Report'} gone: turned off`, { target: null, results: [], left: 0, problem }, module, true);
    }

    const { people, left, noEmail } = await recipientsOf(parseRecipients(row.recipientsJson));
    const schedule = describeTiming(timingOf(row));
    const results: RecipientResult[] = [];
    // One person at a time: each file runs its own queries (and a PDF its own browser page).
    for (const recipient of people) {
        results.push(
            await sendToRecipient({
                target,
                ref,
                format: row.format as ScheduleFormat,
                recipient,
                skipEmpty: row.skipEmpty,
                schedule,
                ownerName: owner.fullName,
                mode: { kind: 'queue', dedupeKey: `${SCHEDULE_EMAIL_KIND}:${row.id}:${runKey}:${recipient.user.username.toLowerCase()}` },
            }),
        );
    }
    for (const username of noEmail) results.push({ username, status: 'skipped', message: 'No email address on the user' });
    const summary = runSummary(results) + (left ? `, ${left} more left out` : '');
    return finish(runOutcome(results), summary, { target: target.name, results, left, problem: people.length ? null : 'Nobody to email: the people and roles have no active users with an email address.' }, module);
}

/**
 * The sweep: due schedules (at most SWEEP_BATCH, oldest first), each claimed by moving `nextRunAt` to its next send
 * time from now (a conditional update, so two workers never run one twice; a schedule missed while nothing ran is sent
 * once, not once per missed time).
 */
export async function sweepDueSchedules(now = new Date()): Promise<{ ran: number; done: number; failed: number }> {
    const due = await prisma.reportSchedule.findMany({ where: { isActive: true, nextRunAt: { lte: now } }, orderBy: { nextRunAt: 'asc' }, take: SWEEP_BATCH });
    const totals = { ran: 0, done: 0, failed: 0 };
    for (const row of due) {
        const dueAt = row.nextRunAt!;
        const next = await nextRunOf(timingOf(row), now);
        const claimed = await prisma.reportSchedule.updateMany({ where: { id: row.id, isActive: true, nextRunAt: dueAt }, data: { nextRunAt: next } });
        if (claimed.count === 0) continue;
        try {
            const { outcome } = await runSchedule(row, dueAt);
            totals.ran += 1;
            if (outcome === 'done' || outcome === 'skipped') totals.done += 1;
            else totals.failed += 1;
        } catch (err) {
            totals.failed += 1;
            logger.error({ scheduleId: row.id, err: (err as Error).message }, 'Scheduled report run failed');
        }
    }
    return totals;
}
