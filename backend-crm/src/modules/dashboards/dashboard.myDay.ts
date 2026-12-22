import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { addDays, fakeUtcToInstant, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { activityScopeWhere } from '../activities/activity.access.js';
import {
    calendarFeed,
    LEAD_FOLLOWUP_SELECT,
    leadFollowupToCalendarItem,
    leadFollowupWhere,
    OPPORTUNITY_FOLLOWUP_SELECT,
    opportunityFollowupToCalendarItem,
    opportunityFollowupWhere,
    type CalendarItem,
} from '../activities/activity.calendar.js';
import { COMPLETED_STATUS } from '../activities/activity.schedule.js';
import { calendarQuerySchema } from '../activities/activity.validator.js';
import { loadApprovals } from '../approvals/approval.setting.js';
import { ticketScopeWhere } from '../helpdesk-teams/helpdeskTeam.access.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { contractsEndingWhere, overdueActivitiesWhere } from '../notifications/morningSummary.service.js';
import { userNames } from '../shared/userNames.js';
import { toTicketSlaDto, type SlaClockDto, type TicketSlaDto } from '../sla/sla.dto.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { builtInWidget, MY_DAY_KEYS, type LibraryContext, type MyDayKey } from './dashboard.builtins.js';

/**
 * My Day (dashboard redesign, Jira CRM-594): what waits for the signed-in user today, read once for the strip on top
 * of the Dashboard page and for the "My work" widgets of the library. Each section is a tile (its count, how many of
 * those need attention, the next moment something is due) and the rows behind it.
 *
 * The sections reuse the rules of the screens they summarize, so a number here matches the page it opens: today's
 * schedule is the calendar's feed of the day, overdue work and renewals are the morning summary's, the approvals are
 * the Approvals page's "Waiting on me", the tickets carry the SLA timer of the ticket list. Every query runs with
 * the user's own access.
 */

/** Rows a section lists; `count` still counts them all. */
export const MY_DAY_ROWS = 25;
/** How long one user's My Day is reused (every record write drops it sooner). */
export const MY_DAY_CACHE_SECONDS = 60;
/** A contract ending within this many days is marked as ending soon. */
export const RENEWAL_SOON_DAYS = 7;
/** Open tickets read to put the nearest SLA deadline first. */
const OPEN_TICKETS_SCAN = 200;

/** The page a row opens: a record's module, or the Approvals page. */
export type MyDayRowModule = 'activities' | 'leads' | 'opportunities' | 'contracts' | 'tickets' | 'approvals';
export type MyDayTone = 'default' | 'done' | 'warning' | 'danger';

export interface MyDayRow {
    /** Unique in its section. */
    key: string;
    module: MyDayRowModule;
    recordId: string;
    title: string;
    subtitle: string;
    /** The moment the row is about (a start, a deadline, since when it waits), ISO; null when it only has a day. */
    at: string | null;
    /** `YYYY-MM-DD` of an all-day or date-only row; null otherwise. */
    day: string | null;
    tone: MyDayTone;
    /** A short state shown as a chip ("SLA breached", "Overdue"); null for none. */
    tag: string | null;
}

export interface MyDaySection {
    key: MyDayKey;
    /** What is still open. */
    count: number;
    /** How many of those need attention now (late, breached, ending soon). */
    alert: number;
    /** The next moment something of the section is due, ISO; null when nothing is timed. */
    nextAt: string | null;
    rows: MyDayRow[];
}

export interface MyDayDto {
    /** The business day the sections are for, `YYYY-MM-DD`. */
    day: string;
    timeZone: string;
    sections: MyDaySection[];
}

type SectionBody = Omit<MyDaySection, 'key'>;

/** The business day a section is worked out for. */
export interface MyDayContext {
    now: Date;
    timeZone: string;
    day: string;
    dayStart: Date;
    dayEnd: Date;
}

export function dayContext(now: Date): MyDayContext {
    const timeZone = ENV.BUSINESS_TIMEZONE;
    const day = zonedDayOf(now, timeZone);
    return { now, timeZone, day, dayStart: zonedStartOfDay(day, timeZone), dayEnd: zonedStartOfDay(addDays(day, 1), timeZone) };
}

/** A row and whose it is (a username), for a widget that lists several people's. */
export type OwnedRow = MyDayRow & { owner: string };
const withoutOwner = ({ owner: _owner, ...row }: OwnedRow): MyDayRow => row;

export const joinParts = (...parts: (string | null | undefined)[]) => parts.map((part) => part?.trim()).filter(Boolean).join(' · ');

// ── Today's schedule ─────────────────────────────────────────────────────────

const SCHEDULE_KIND: Readonly<Partial<Record<CalendarItem['source'], string>>> = {
    leadFollowup: 'Lead follow-up',
    opportunityFollowup: 'Opportunity follow-up',
    contractRenewal: 'Contract renewal',
};

const isDone = (item: CalendarItem) => item.module === 'activities' && item.status === COMPLETED_STATUS;

function scheduleRow(item: CalendarItem): MyDayRow {
    return {
        key: item.key,
        module: item.module,
        recordId: item.recordId,
        title: item.title,
        subtitle: joinParts(SCHEDULE_KIND[item.source], item.followupType, item.module === 'activities' ? item.relatedTo : null),
        at: item.allDay ? null : item.start,
        day: item.allDay ? item.startDay : null,
        tone: isDone(item) ? 'done' : item.overdue ? 'danger' : 'default',
        tag: null,
    };
}

/** The day's calendar items as a section: what is left to do, how much of it is already late, and what comes next. Pure. */
export function scheduleSection(items: readonly CalendarItem[], now: Date): SectionBody {
    const open = items.filter((item) => !isDone(item));
    const next = open.find((item) => !item.allDay && Date.parse(item.start) >= now.getTime());
    // Past the cap, what was done gives way to what is left; the rows stay in the day's order.
    const shown = items.length > MY_DAY_ROWS ? new Set([...open, ...items.filter(isDone)].slice(0, MY_DAY_ROWS)) : null;
    return {
        count: open.length,
        alert: open.filter((item) => item.overdue).length,
        nextAt: next?.start ?? null,
        rows: items.filter((item) => !shown || shown.has(item)).map(scheduleRow),
    };
}

async function todaySchedule(user: AuthUser, ctx: MyDayContext): Promise<SectionBody> {
    const query = calendarQuerySchema.parse({ from: ctx.dayStart.toISOString(), to: ctx.dayEnd.toISOString() });
    const feed = await calendarFeed(query, user, ctx.now);
    return scheduleSection(feed.items, ctx.now);
}

// ── Overdue ──────────────────────────────────────────────────────────────────

const OVERDUE_ACTIVITY_SELECT = { id: true, subject: true, followupType: true, startAt: true, allDay: true, relatedTo: true, assignedTo: true } as const satisfies Prisma.ActivitySelect;

/**
 * What was due before today and is still open, oldest first: planned activities and the follow-ups of open leads and
 * opportunities, of `users` (null = everyone's the user can see).
 */
export async function missedWork(user: AuthUser, users: readonly string[] | null, ctx: MyDayContext): Promise<{ total: number; rows: OwnedRow[] }> {
    const before = { lt: fromDateOnly(ctx.day) };
    const activitiesWhere: Prisma.ActivityWhereInput = { AND: [overdueActivitiesWhere(users, ctx.dayStart), activityScopeWhere(user, 'list')] };
    const { closingStatuses } = await loadRatingConfig(prisma);
    const leadsWhere = leadFollowupWhere(user, { users }, closingStatuses, before);
    const opportunitiesWhere = opportunityFollowupWhere(user, { users }, before);
    const oldestFollowup = [{ nextFollowupDate: 'asc' as const }, { id: 'asc' as const }];

    const [activityTotal, activities, leadTotal, leads, opportunityTotal, opportunities] = await Promise.all([
        prisma.activity.count({ where: activitiesWhere }),
        prisma.activity.findMany({ where: activitiesWhere, select: OVERDUE_ACTIVITY_SELECT, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: MY_DAY_ROWS }),
        prisma.lead.count({ where: leadsWhere }),
        prisma.lead.findMany({ where: leadsWhere, select: LEAD_FOLLOWUP_SELECT, orderBy: oldestFollowup, take: MY_DAY_ROWS }),
        prisma.opportunity.count({ where: opportunitiesWhere }),
        prisma.opportunity.findMany({ where: opportunitiesWhere, select: OPPORTUNITY_FOLLOWUP_SELECT, orderBy: oldestFollowup, take: MY_DAY_ROWS }),
    ]);

    const rows: OwnedRow[] = [
        ...activities.map((row) => ({
            key: `activity:${row.id}`,
            module: 'activities' as const,
            recordId: row.id,
            title: row.subject,
            subtitle: joinParts(row.followupType, row.relatedTo),
            at: row.startAt && !row.allDay ? row.startAt.toISOString() : null,
            day: row.startAt && row.allDay ? zonedDayOf(row.startAt, ctx.timeZone) : null,
            tone: 'danger' as const,
            tag: null,
            owner: row.assignedTo,
        })),
        ...[
            ...leads.map((row) => leadFollowupToCalendarItem(row, ctx.timeZone, ctx.now)),
            ...opportunities.map((row) => opportunityFollowupToCalendarItem(row, ctx.timeZone, ctx.now)),
        ].map((item) => ({ ...scheduleRow(item), tone: 'danger' as const, owner: item.assignedTo })),
    ];
    return { total: activityTotal + leadTotal + opportunityTotal, rows: oldestFirst(rows).slice(0, MY_DAY_ROWS) };
}

async function overdueWork(user: AuthUser, ctx: MyDayContext): Promise<SectionBody> {
    const { total, rows } = await missedWork(user, [user.username], ctx);
    return { count: total, alert: total, nextAt: null, rows: rows.map(withoutOwner) };
}

/** The moment a row is about, for sorting: its instant, else the start of its day. */
const rowTime = (row: MyDayRow) => (row.at ? Date.parse(row.at) : row.day ? Date.parse(`${row.day}T00:00:00.000Z`) : Number.MAX_SAFE_INTEGER);

/** Rows by the moment they are about, then by key (stable between runs). Pure. */
export function oldestFirst<T extends MyDayRow>(rows: readonly T[]): T[] {
    return [...rows].sort((a, b) => rowTime(a) - rowTime(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ── Approvals waiting on me ──────────────────────────────────────────────────

export async function approvalsWaiting(user: AuthUser): Promise<SectionBody> {
    const where: Prisma.ApprovalRequestWhereInput = { status: 'pending', tasks: { some: { approver: user.username, status: 'waiting' } } };
    const [count, requests] = await Promise.all([
        prisma.approvalRequest.count({ where }),
        prisma.approvalRequest.findMany({
            where,
            select: { id: true, recordLabel: true, processName: true, submittedBy: true, stepStartedAt: true },
            orderBy: [{ stepStartedAt: 'asc' }, { id: 'asc' }],
            take: MY_DAY_ROWS,
        }),
    ]);
    const nameOf = await userNames(requests.map((request) => request.submittedBy));
    return {
        count,
        alert: 0,
        nextAt: null,
        rows: requests.map((request) => ({
            key: `approval:${request.id}`,
            module: 'approvals',
            recordId: request.id,
            title: request.recordLabel,
            subtitle: joinParts(request.processName, `from ${nameOf.get(request.submittedBy.toLowerCase()) ?? request.submittedBy}`),
            at: request.stepStartedAt.toISOString(),
            day: null,
            tone: 'default',
            tag: null,
        })),
    };
}

// ── My open tickets ──────────────────────────────────────────────────────────

export const TICKET_ROW_SELECT = { id: true, ticketNumber: true, ticketSubject: true, organizationName: true, dueDate: true, sla: true } as const satisfies Prisma.TicketSelect;

export interface MyTicketRow {
    id: string;
    ticketNumber: string;
    ticketSubject: string | null;
    organizationName: string;
    /** Fake-UTC wall clock (`Ticket.dueDate`). */
    dueDate: Date;
    sla: Parameters<typeof toTicketSlaDto>[0] | null;
}

const isRunning = (clock: SlaClockDto | null): clock is SlaClockDto & { dueAt: string } => Boolean(clock?.dueAt) && !clock?.doneAt;

/** The deadline of the SLA clock that is still running (first response, then resolution); null when none runs. */
function slaDeadline(sla: TicketSlaDto | null): string | null {
    if (!sla || sla.paused) return null;
    return isRunning(sla.response) ? sla.response.dueAt : isRunning(sla.resolve) ? sla.resolve.dueAt : null;
}

/** A ticket as a row: its moment is its running SLA deadline, else its own Due Date. Pure. */
export function ticketRow(ticket: MyTicketRow, now: Date, timeZone: string): { row: MyDayRow; late: boolean; upcoming: string | null } {
    const sla = ticket.sla ? toTicketSlaDto(ticket.sla, now) : null;
    const deadline = slaDeadline(sla);
    const at = deadline ?? fakeUtcToInstant(ticket.dueDate, timeZone).toISOString();
    const breached = sla?.state === 'breached';
    const late = breached || Date.parse(at) < now.getTime();
    return {
        row: {
            key: `ticket:${ticket.id}`,
            module: 'tickets',
            recordId: ticket.id,
            title: ticket.ticketSubject?.trim() || ticket.ticketNumber,
            subtitle: joinParts(ticket.ticketSubject?.trim() ? ticket.ticketNumber : null, ticket.organizationName),
            at,
            day: null,
            tone: late ? 'danger' : sla?.state === 'warning' ? 'warning' : 'default',
            tag: breached ? 'SLA breached' : late ? 'Overdue' : sla?.state === 'warning' ? 'SLA due soon' : sla?.paused ? 'SLA paused' : null,
        },
        late,
        upcoming: deadline && !late ? deadline : null,
    };
}

/**
 * The user's open tickets as a section: breached and late tickets first, then the nearest deadline. `alert` counts
 * those past their deadline. Pure.
 */
export function ticketSection(tickets: readonly MyTicketRow[], total: number, now: Date, timeZone: string): SectionBody {
    const all = tickets.map((ticket) => ticketRow(ticket, now, timeZone));
    const ordered = [...oldestFirst(all.filter((t) => t.late).map((t) => t.row)), ...oldestFirst(all.filter((t) => !t.late).map((t) => t.row))];
    const nextAt = all.reduce<string | null>((soonest, { upcoming }) => (upcoming && (!soonest || upcoming < soonest) ? upcoming : soonest), null);
    return {
        count: total,
        alert: all.filter((ticket) => ticket.late).length,
        nextAt,
        rows: ordered.slice(0, MY_DAY_ROWS),
    };
}

async function myTickets(user: AuthUser, ctx: MyDayContext): Promise<SectionBody> {
    const where: Prisma.TicketWhereInput = {
        AND: [{ isDeleted: false, assignedTo: user.username, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } }, ticketScopeWhere(user, 'list')],
    };
    const [total, tickets] = await Promise.all([
        prisma.ticket.count({ where }),
        prisma.ticket.findMany({
            where,
            select: TICKET_ROW_SELECT,
            orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
            take: OPEN_TICKETS_SCAN,
        }),
    ]);
    return ticketSection(tickets, total, ctx.now, ctx.timeZone);
}

// ── My contract renewals ─────────────────────────────────────────────────────

async function myRenewals(user: AuthUser, ctx: MyDayContext): Promise<SectionBody> {
    const where = contractsEndingWhere(user, ctx.day);
    const soonDay = addDays(ctx.day, RENEWAL_SOON_DAYS);
    const [count, soon, contracts] = await Promise.all([
        prisma.contract.count({ where }),
        prisma.contract.count({ where: { AND: [where, { endDate: { lte: fromDateOnly(soonDay) } }] } }),
        prisma.contract.findMany({
            where,
            select: { id: true, contractNumber: true, contractTitle: true, organizationName: true, endDate: true },
            orderBy: [{ endDate: 'asc' }, { id: 'asc' }],
            take: MY_DAY_ROWS,
        }),
    ]);
    return {
        count,
        alert: soon,
        nextAt: null,
        rows: contracts.map((contract) => {
            const day = toDateOnly(contract.endDate);
            const endsSoon = day !== '' && day <= soonDay;
            return {
                key: `contract:${contract.id}`,
                module: 'contracts',
                recordId: contract.id,
                title: contract.contractTitle,
                subtitle: joinParts(contract.contractNumber, contract.organizationName),
                at: null,
                day: day || null,
                tone: endsSoon ? 'warning' : 'default',
                tag: endsSoon ? 'Ends soon' : null,
            };
        }),
    };
}

// ── The day ──────────────────────────────────────────────────────────────────

const LOADERS: Readonly<Record<MyDayKey, (user: AuthUser, ctx: MyDayContext) => Promise<SectionBody>>> = {
    'today-schedule': todaySchedule,
    'overdue-work': overdueWork,
    'approvals-waiting': approvalsWaiting,
    'my-tickets': myTickets,
    'my-renewals': myRenewals,
};

/** What the library reads about the company. */
export async function libraryContext(): Promise<LibraryContext> {
    return { approvals: (await loadApprovals()).enabled };
}

const myDayCacheKey = (user: AuthUser, day: string) => CACHE_KEYS.dashboard(`my-day:${user.username.trim().toLowerCase()}:${user.role}:${day}`);

/** The user's My Day: the sections they may see, in the strip's order. */
export async function loadMyDay(user: AuthUser, now = new Date()): Promise<MyDayDto> {
    const ctx = dayContext(now);
    const { day, timeZone } = ctx;
    return cacheService.getOrSetGuarded(myDayCacheKey(user, day), MY_DAY_CACHE_SECONDS, async () => {
        const context = await libraryContext();
        const keys = MY_DAY_KEYS.filter((key) => builtInWidget(key)?.available(user, context));
        const sections = await Promise.all(keys.map(async (key) => ({ key, ...(await LOADERS[key](user, ctx)) })));
        return { day, timeZone, sections };
    });
}
