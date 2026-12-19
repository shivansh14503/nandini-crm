import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { toDateOnly } from '../../utils/mappers.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { businessDaysBetween, isBusinessDay } from '../business-hours/businessTime.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { DEFAULT_DISPLAY_FORMATS, type DisplayFormats } from '../company-formats/core/displayFormats.js';
import { personVars, sendTemplatedMail } from '../email/email.templateStore.js';
import type { EmailTemplateKey } from '../email/email.templates.js';
import { crmUrl } from '../notifications/morningSummary.links.js';
import { formatDay, truncate } from '../notifications/notification.format.js';
import { notify, type NotificationInput, type NotificationKind } from '../notifications/notification.producer.js';
import { DEV_PROJECT_TESTING_STATUSES } from './devProject.constants.js';
import { loadBuiltInRule, storedRecord, type LoadedBuiltInRule } from '../workflows/workflow.inSave.js';

/**
 * Bell notifications and emails of development projects (Jira CRM-310, owner's answers Q14 / Q15). After a committed
 * action the service calls `announceDevProject` with what happened; it works out who hears of it, rings their bell
 * (`dev_project_update`) and queues the `dev_project_update` email, never with the files. The reminder sweep
 * (`sweepDevProjectReminders`, part of the 15-minute reminder sweep) sends `dev_project_reminder`. Every row and email has
 * a dedupe key, so a retried action or sweep never tells anyone twice. Never throws: a failure is logged.
 *
 * Each is a built-in workflow rule (CRM-644; Admin › Automation › Workflows › Development Projects), which an admin
 * may turn off or narrow with conditions on the project: `devProject.notifyUpdates`, `devProject.testingReminder`
 * (setting: the working days a version waits) and `devProject.overdueReminder`.
 *
 * Who hears of what (the actor never hears of their own action, except the creator of a new project):
 *   created → creator and developer · question → creator · answer → who asked · requirements changed → developer ·
 *   developer changed → new and old developer · version sent → creator · test result → developer ·
 *   on hold / resumed / cancelled / closed / reopened → developer.
 */

export type DevProjectEvent =
    | { type: 'created' }
    | { type: 'question'; commentId: string; body: string }
    | { type: 'answered'; commentId: string; to: string; body: string }
    | { type: 'requirements_changed'; at: string }
    | { type: 'developer_changed'; at: string; from: string }
    | { type: 'version_sent'; versionId: string; versionNumber: number; isFinal: boolean; comment: string }
    | { type: 'tested'; versionId: string; versionNumber: number; result: string; notes: string }
    | { type: 'on_hold'; at: string; reason: string }
    | { type: 'resumed'; at: string }
    | { type: 'cancelled'; at: string; reason: string }
    | { type: 'closed'; at: string }
    | { type: 'reopened'; at: string; reason: string };

/** What a message is worked out from. */
export interface ProjectFacts {
    id: string;
    projectNumber: string;
    organizationName: string;
    assignedTo: string;
    createdBy: string;
    expectedCloseDate: string;
}

export interface Person {
    username: string;
    email: string | null;
    fullName: string;
    firstName: string | null;
}

export interface PlannedMessage {
    to: string;
    title: string;
    details: string;
}

const EXCERPT = 300;
const key = (username: string) => username.trim().toLowerCase();
const same = (a: string, b: string) => key(a) !== '' && key(a) === key(b);

/** The recipients and texts of an event (pure). `name` gives a username's display name. */
export function planDevProjectEvent(event: DevProjectEvent, project: ProjectFacts, actor: string, name: (username: string) => string): PlannedMessage[] {
    const num = project.projectNumber;
    const who = name(actor);
    const developer = project.assignedTo;
    const creator = project.createdBy;
    const excerpt = (text: string) => truncate(text.trim(), EXCERPT);
    const out: PlannedMessage[] = [];
    const add = (to: string, title: string, details: string, allowActor = false) => {
        if (!to || (!allowActor && same(to, actor)) || out.some((m) => same(m.to, to))) return;
        out.push({ to, title, details });
    };

    switch (event.type) {
        case 'created': {
            const details = `${who} created ${num} for ${project.organizationName}, with ${name(developer)} as the developer.`;
            add(creator, `New development project ${num}`, details, true);
            add(developer, `New development project ${num} for you`, details, true);
            break;
        }
        case 'question':
            add(creator, `${who} asked a question on ${num}`, excerpt(event.body));
            break;
        case 'answered':
            add(event.to, `${who} answered your question on ${num}`, excerpt(event.body));
            break;
        case 'requirements_changed':
            add(developer, `The requirements of ${num} changed`, `${who} changed the Customization Requirement Checklist. Open the project to see it.`);
            break;
        case 'developer_changed':
            add(developer, `${num} is now assigned to you`, `${who} made you the developer of ${num} for ${project.organizationName}.`);
            add(event.from, `${num} moved to another developer`, `${who} made ${name(developer)} the developer of ${num}.`);
            break;
        case 'version_sent':
            add(
                creator,
                `Version ${event.versionNumber}${event.isFinal ? ' (final)' : ''} of ${num} is ready to test`,
                `${who} sent Version ${event.versionNumber}: ${excerpt(event.comment)}`,
            );
            break;
        case 'tested':
            add(
                developer,
                event.result === 'Passed' ? `Version ${event.versionNumber} of ${num} passed` : `Version ${event.versionNumber} of ${num} has issues`,
                event.notes ? `${who}: ${excerpt(event.notes)}` : `${who} tested it: ${event.result}.`,
            );
            break;
        case 'on_hold':
            add(developer, `${num} is on hold`, `${who} put it on hold: ${excerpt(event.reason)}`);
            break;
        case 'resumed':
            add(developer, `${num} is resumed`, `${who} resumed the project. Work can go on.`);
            break;
        case 'cancelled':
            add(developer, `${num} was cancelled`, `${who} cancelled it: ${excerpt(event.reason)}`);
            break;
        case 'closed':
            add(developer, `${num} is closed`, `${who} closed ${num} for ${project.organizationName}. Thank you for the work.`);
            break;
        case 'reopened':
            add(developer, `${num} is reopened for rework`, `${who} reopened it: ${excerpt(event.reason)}`);
            break;
    }
    return out;
}

/** The part of a dedupe key that tells one occurrence of an event from another. */
export function eventKey(event: DevProjectEvent): string {
    switch (event.type) {
        case 'created':
            return 'created';
        case 'question':
        case 'answered':
            return `${event.type}:${event.commentId}`;
        case 'version_sent':
        case 'tested':
            return `${event.type}:${event.versionId}`;
        default:
            return `${event.type}:${event.at}`;
    }
}

const PERSON_SELECT = { username: true, email: true, fullName: true, firstName: true } as const;

async function activePeople(usernames: string[]): Promise<Map<string, Person>> {
    const wanted = [...new Set(usernames.filter(Boolean))];
    if (!wanted.length) return new Map();
    const rows = await prisma.user.findMany({ where: { username: { in: wanted }, isActive: true, isGroupUser: false }, select: PERSON_SELECT });
    return new Map(rows.map((r) => [key(r.username), r]));
}

async function displayNames(usernames: string[]): Promise<(username: string) => string> {
    const wanted = [...new Set(usernames.filter(Boolean))];
    const rows = wanted.length ? await prisma.user.findMany({ where: { username: { in: wanted } }, select: { username: true, fullName: true } }) : [];
    const names = new Map(rows.map((r) => [key(r.username), r.fullName || r.username]));
    return (username) => (username ? (names.get(key(username)) ?? username) : '');
}

const PROJECT_SELECT = { id: true, projectNumber: true, organizationName: true, assignedTo: true, createdBy: true, expectedCloseDate: true, isDeleted: true } as const;

const factsOf = (row: { id: string; projectNumber: string; organizationName: string; assignedTo: string; createdBy: string; expectedCloseDate: Date | null }): ProjectFacts => ({
    id: row.id,
    projectNumber: row.projectNumber,
    organizationName: row.organizationName,
    assignedTo: row.assignedTo,
    createdBy: row.createdBy,
    expectedCloseDate: toDateOnly(row.expectedCloseDate),
});

/** Working days a version waits for its test before the creator is reminded, unless the built-in rule says otherwise. */
export const TESTING_REMINDER_WORKING_DAYS = 2;

/** Whether the built-in rule lets this project through: it is on and the project meets the conditions an admin added. */
const ruleApplies = async (rule: LoadedBuiltInRule, projectId: string) =>
    rule.applies({ record: async () => (await storedRecord(prisma, 'DevelopmentProject', projectId)) ?? {} });

/**
 * Rings the bells and queues the emails of planned messages (people who left or have no email get the bell only).
 * Returns how many people it told.
 */
async function deliver(
    kind: NotificationKind,
    template: EmailTemplateKey,
    project: ProjectFacts,
    messages: PlannedMessage[],
    dedupe: (username: string) => string,
    actor: string,
    formats: DisplayFormats,
    name: (username: string) => string,
): Promise<number> {
    if (!messages.length) return 0;
    const people = await activePeople(messages.map((m) => m.to));
    const live = messages.filter((m) => people.has(key(m.to)));
    if (!live.length) return 0;
    const rows: NotificationInput[] = live.map((m) => ({
        username: people.get(key(m.to))!.username,
        kind,
        title: m.title,
        body: m.details,
        entityModule: 'development-projects',
        entityId: project.id,
        actor,
        dedupeKey: dedupe(m.to),
    }));
    await notify(rows);
    const projectUrl = crmUrl(ENV.MAIL.APP_PUBLIC_URL, `/development-projects/${encodeURIComponent(project.id)}`);
    const shared = {
        projectNumber: project.projectNumber,
        organizationName: project.organizationName,
        developerName: name(project.assignedTo),
        expectedCloseDate: project.expectedCloseDate ? formatDay(project.expectedCloseDate, formats) : '',
        projectUrl,
    };
    for (const m of live) {
        const person = people.get(key(m.to))!;
        if (!person.email) continue;
        try {
            await sendTemplatedMail(template, {
                to: person.email,
                toUsername: person.username,
                vars: { ...personVars(person), ...shared, title: m.title, details: m.details },
                dedupeKey: dedupe(m.to),
                deliver: 'queue',
            });
        } catch (err) {
            logger.warn({ projectId: project.id, to: person.username, err: (err as Error).message }, 'Development project email could not be queued');
        }
    }
    return live.length;
}

async function loadFormats(): Promise<DisplayFormats> {
    try {
        return await companyFormatsService.load();
    } catch {
        return DEFAULT_DISPLAY_FORMATS;
    }
}

/** Tells the people a project concerns what happened on it (after the action committed). Never throws. */
export async function announceDevProject(projectId: string, event: DevProjectEvent, actor: string): Promise<void> {
    try {
        const row = await prisma.developmentProject.findUnique({ where: { id: projectId }, select: PROJECT_SELECT });
        if (!row || row.isDeleted) return;
        const rule = await loadBuiltInRule(prisma, 'devProject.notifyUpdates');
        const run = rule ? await ruleApplies(rule, projectId) : null;
        if (!run) return;
        const project = factsOf(row);
        const people = [actor, project.assignedTo, project.createdBy, ...(event.type === 'developer_changed' ? [event.from] : []), ...(event.type === 'answered' ? [event.to] : [])];
        const name = await displayNames(people);
        const messages = planDevProjectEvent(event, project, actor, name);
        const occurrence = eventKey(event);
        const told = await deliver('dev_project_update', 'dev_project_update', project, messages, (to) => `dev_project:${project.id}:${occurrence}:${key(to)}`, actor, await loadFormats(), name);
        if (told > 0) await run.log(prisma, row, `${told} ${told === 1 ? 'person' : 'people'} notified (${event.type.replace(/_/g, ' ')})`, { username: actor });
    } catch (err) {
        logger.warn({ projectId, event: event.type, err: (err as Error).message }, 'Development project notifications failed');
    }
}

// ── Reminders (part of the 15-minute reminder sweep) ─────────────────────────

/** Most versions / projects one sweep reminds about. */
export const DEV_PROJECT_REMINDER_CAP = 500;
/** Statuses that need no overdue reminder: delivered, ended or paused. */
const NO_OVERDUE_STATUSES = ['Deployed', 'Project Closed', 'Cancelled', 'On Hold'];

/** Dedupe keys of the reminders: once per waiting version; once per working day for an overdue project. */
export const testingReminderKey = (versionId: string, username: string) => `dev_project_testing:${versionId}:${key(username)}`;
export const overdueReminderKey = (projectId: string, day: string, username: string) => `dev_project_overdue:${projectId}:${day}:${key(username)}`;

/**
 * Sends the reminders due now: a version Waiting for its test for 2 working days or more (to the creator, once), and
 * a running project past its Expected Close Date (to the creator and the developer, once each working day). Returns
 * how many projects were reminded about. The reminders write no run row: the sweep reads the same projects again.
 */
export async function sweepDevProjectReminders(now = new Date()): Promise<number> {
    const [testing, overdueRule] = await Promise.all([loadBuiltInRule(prisma, 'devProject.testingReminder'), loadBuiltInRule(prisma, 'devProject.overdueReminder')]);
    if (!testing && !overdueRule) return 0;
    const calendar = await businessCalendar(now);
    const today = zonedDayOf(now, calendar.timeZone);
    if (!isBusinessDay(calendar, today)) return 0;
    const formats = await loadFormats();
    let reminded = 0;

    if (testing) {
        const days = typeof testing.settings.days === 'number' ? testing.settings.days : TESTING_REMINDER_WORKING_DAYS;
        const waiting = await prisma.developmentProjectVersion.findMany({
            where: { result: 'Waiting', project: { isDeleted: false, status: { in: [...DEV_PROJECT_TESTING_STATUSES] } } },
            select: { id: true, versionNumber: true, createdAt: true, project: { select: PROJECT_SELECT } },
            orderBy: { createdAt: 'asc' },
            take: DEV_PROJECT_REMINDER_CAP,
        });
        for (const version of waiting) {
            if (businessDaysBetween(calendar, zonedDayOf(version.createdAt, calendar.timeZone), today) < days) continue;
            if (!(await ruleApplies(testing, version.project.id))) continue;
            const project = factsOf(version.project);
            const name = await displayNames([project.assignedTo, project.createdBy]);
            const message: PlannedMessage = {
                to: project.createdBy,
                title: `Version ${version.versionNumber} of ${project.projectNumber} waits for its test`,
                details: `${name(project.assignedTo)} sent Version ${version.versionNumber} ${days} or more working ${days === 1 ? 'day' : 'days'} ago and it is not tested yet.`,
            };
            await deliver('dev_project_reminder', 'dev_project_reminder', project, [message], (to) => testingReminderKey(version.id, to), 'system', formats, name);
            reminded += 1;
        }
    }

    if (overdueRule) {
        const overdue = await prisma.developmentProject.findMany({
            where: { isDeleted: false, expectedCloseDate: { lt: new Date(`${today}T00:00:00.000Z`) }, status: { notIn: NO_OVERDUE_STATUSES } },
            select: PROJECT_SELECT,
            orderBy: { expectedCloseDate: 'asc' },
            take: DEV_PROJECT_REMINDER_CAP,
        });
        for (const row of overdue) {
            if (!(await ruleApplies(overdueRule, row.id))) continue;
            const project = factsOf(row);
            const name = await displayNames([project.assignedTo, project.createdBy]);
            const closeDay = formatDay(project.expectedCloseDate, formats);
            const messages = [project.createdBy, project.assignedTo]
                .filter((to, i, all) => all.findIndex((other) => same(other, to)) === i)
                .map((to) => ({ to, title: `${project.projectNumber} is past its Expected Close Date`, details: `${project.projectNumber} for ${project.organizationName} was expected to close on ${closeDay} and is still running.` }));
            await deliver('dev_project_reminder', 'dev_project_reminder', project, messages, (to) => overdueReminderKey(project.id, today, to), 'system', formats, name);
            reminded += 1;
        }
    }
    return reminded;
}
