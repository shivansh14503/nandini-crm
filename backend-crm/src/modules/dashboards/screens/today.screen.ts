import { prisma } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import { toDateOnly } from '../../../utils/mappers.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { activityScopeWhere } from '../../activities/activity.access.js';
import { calendarFeed, overlaps, type CalendarItem } from '../../activities/activity.calendar.js';
import { COMPLETED_STATUS } from '../../activities/activity.schedule.js';
import { calendarQuerySchema } from '../../activities/activity.validator.js';
import { ticketScopeWhere } from '../../helpdesk-teams/helpdeskTeam.access.js';
import { contractsEndingWhere } from '../../notifications/morningSummary.service.js';
import { buildAccessScopeWhere, canAccessRecord, canDo } from '../../shared/accessControl.js';
import { TICKET_CLOSED_STATUSES } from '../../tickets/ticket.validator.js';
import { loadOwnGoals } from '../dashboard.goals.js';
import { approvalsWaiting, libraryContext, type MyDayRow } from '../dashboard.myDay.js';
import { askedBy, cachedScreen, type Asked, type Clock } from './screen.context.js';
import { goalStanding } from './screen.goals.js';
import { asFollowup, overdueItems, type OverdueItem } from './screen.overdue.js';
import { loadPeople } from './screen.people.js';
import { presentRows, withState, type PresentableModule } from './screen.rows.js';
import type { OwnGoalDto, QueueRowDto, RecordRowDto, RowModule, TodayScreenDto } from './screen.types.js';
import { standingOf, type OpenTicket } from './support.screen.js';

/**
 * The Today screen: what needs the signed-in person, in the order to work through it. Always their own work.
 *
 * - **late**: what was due before today, and tickets past their deadline, the longest late first;
 * - **today**: what the calendar holds for the day, by time;
 * - **waiting**: approvals, their other open tickets, and their contracts that end soon.
 *
 * Each part keeps the rule of the page it comes from: overdue work is the morning email's (screen.overdue.ts), the day is
 * the calendar's feed, a ticket stands as on the Support screen and the approvals are "Waiting on me" of the Approvals
 * page (dashboard.myDay.ts). The queue is put in order from the bare facts (`lineUp`, pure), and only the rows that are
 * listed are then read in full.
 */

/** Rows listed of each group; `more` counts the rest. */
export const QUEUE_ROWS = 60;
/** The days after today that `week` counts. */
const WEEK_DAYS = 7;

// ── The queue ────────────────────────────────────────────────────────────────

type Standing = Pick<QueueRowDto, 'state' | 'tone' | 'at' | 'day'>;
/** What a ticket is judged by. */
type TicketFacts = Pick<OpenTicket, 'id' | 'dueDate' | 'sla'>;
/** Whose a lead or opportunity is: it decides who may record its follow-up. */
type RecordOwners = Pick<OverdueItem, 'owner' | 'createdBy'>;

/** A place in the queue: which record, and how it stands. */
export interface QueueEntry extends Standing, Pick<QueueRowDto, 'group' | 'module' | 'id'> {
    /** Set when the record is listed for its follow-up (`asFollowup`). */
    followup?: Pick<OverdueItem, 'module' | 'type'> & RecordOwners;
}

/** What the queue is made of. */
export interface QueueParts {
    /** Overdue work: how much there is, and the items read. */
    overdue: { total: number; items: readonly OverdueItem[] };
    /** Their open tickets. */
    tickets: readonly TicketFacts[];
    /** The calendar's items of today, in its order. */
    today: readonly CalendarItem[];
    /** The leads and opportunities behind today's follow-ups that the viewer may list, by `refOf`. */
    followups: ReadonlyMap<string, RecordOwners>;
    /** How many approvals wait for them, and the first ones. */
    approvals: { count: number; rows: readonly Pick<MyDayRow, 'recordId' | 'at'>[] };
    /** Their contracts that end soon, the soonest first. */
    contracts: readonly { id: string; endDate: Date | null }[];
}

export interface Queue extends Pick<TodayScreenDto, 'late' | 'today' | 'more'> {
    /** The rows to list, in order. */
    entries: QueueEntry[];
    tickets: NonNullable<TodayScreenDto['tickets']>;
}

/** A record by module and id, in lower case: the database doesn't tell letter cases apart either. */
const refOf = ({ module, id }: { module: RowModule; id: string }) => `${module}:${id}`.toLowerCase();

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** By moment (ISO instants sort as text), a whole day before any time. */
const byMoment = (a: Standing, b: Standing) => compare(a.at ?? '', b.at ?? '');

/** Finished on the calendar. Only an activity can be: a lead's or a deal's own status says something else. */
const isFinished = (item: CalendarItem) => item.module === 'activities' && item.status === COMPLETED_STATUS;

/** The calendar's items of one business day, in its order; one that spans days is on each of them. Pure. */
export function itemsOn(items: readonly CalendarItem[], day: string, timeZone: string): CalendarItem[] {
    const [from, to] = [zonedStartOfDay(day, timeZone), zonedStartOfDay(addDays(day, 1), timeZone)];
    return items.filter((item) => overlaps(new Date(item.start), item.end ? new Date(item.end) : null, from, to));
}

/** What is still open on each of the seven days after today. Pure. */
export function weekAhead(items: readonly CalendarItem[], { day, timeZone }: Clock): TodayScreenDto['week'] {
    const open = items.filter((item) => !isFinished(item));
    return Array.from({ length: WEEK_DAYS }, (_, i) => addDays(day, i + 1)).map((ahead) => ({ day: ahead, count: itemsOn(open, ahead, timeZone).length }));
}

/**
 * How an item of today stands: late once its time has passed, which a whole day's hasn't before midnight. Its moment is
 * its start. One that began on an earlier day has no start today: it holds the whole day, and once over it goes by its end.
 */
function itemStanding(item: CalendarItem, { now, day }: Clock, dayStart: Date): Standing {
    const start = new Date(item.start);
    // The calendar itself never calls a contract's reminder overdue.
    const late = !item.allDay && (item.overdue || (item.source === 'contractRenewal' && start < now));
    const at = item.allDay ? null : start >= dayStart ? item.start : late ? item.end : null;
    return { state: isFinished(item) ? 'done' : late ? 'late' : 'due', tone: late ? 'warn' : 'plain', at, day: at ? null : day };
}

const FOLLOWUP_MODULE: Readonly<Partial<Record<CalendarItem['source'], 'leads' | 'opportunities'>>> = { leadFollowup: 'leads', opportunityFollowup: 'opportunities' };

/**
 * Today's items by time, whole days first, and what is done after what is left. A follow-up is listed as its lead or
 * opportunity, or as the activity it is when the viewer is only invited to it and may not list the record. Each item
 * comes with the ways to list it, the wanted one first (`lineUp` takes the first that is free).
 */
function todayWays({ today, followups }: QueueParts, clock: Clock): QueueEntry[][] {
    const dayStart = zonedStartOfDay(clock.day, clock.timeZone);
    return today
        .map((item) => {
            const itself: QueueEntry = { group: 'today', module: item.module, id: item.recordId, ...itemStanding(item, clock, dayStart) };
            const module = FOLLOWUP_MODULE[item.source];
            const owners = module && followups.get(refOf({ module, id: item.relatedId }));
            if (!owners) return [itself];
            const asRecord: QueueEntry = { ...itself, module, id: item.relatedId, followup: { module, type: item.followupType, ...owners } };
            return isFinished(item) ? [asRecord, itself] : [asRecord];
        })
        .sort(([a], [b]) => Number(a.state === 'done') - Number(b.state === 'done') || byMoment(a, b));
}

/** The overdue work and the late tickets, the longest late first: by the day each was due, then as today's items. */
function lateFirst({ overdue }: QueueParts, tickets: readonly QueueEntry[], { day, timeZone }: Clock): QueueEntry[] {
    const items = overdue.items.map((item) => ({
        due: item.day,
        entry: {
            group: 'late',
            module: item.module,
            id: item.id,
            state: 'late',
            tone: 'bad',
            at: item.at?.toISOString() ?? null,
            day: item.at ? null : item.day,
            followup: item.module === 'activities' ? undefined : { module: item.module, type: item.type, owner: item.owner, createdBy: item.createdBy },
        } satisfies QueueEntry,
    }));
    return [...items, ...tickets.map((entry) => ({ due: entry.at ? zonedDayOf(new Date(entry.at), timeZone) : day, entry }))]
        .sort((a, b) => compare(a.due, b.due) || byMoment(a.entry, b.entry) || a.entry.id.localeCompare(b.entry.id))
        .map(({ entry }) => entry);
}

/**
 * The queue in its order, and what is counted on it (pure). A record is listed once, in the first group it belongs to: a
 * contract whose reminder is today also ends soon. A follow-up that was done today on a record listed already (the next
 * one is due today too) shows as the activity it was.
 */
export function lineUp(parts: QueueParts, clock: Clock): Queue {
    const { overdue, today, approvals, contracts } = parts;
    const tickets = parts.tickets.map((ticket): QueueEntry => {
        const standing = standingOf(ticket, clock.now, clock.timeZone);
        return { group: standing.state === 'late' ? 'late' : 'waiting', module: 'tickets', id: ticket.id, ...standing, day: null };
    });
    const lateTickets = tickets.filter(({ group }) => group === 'late');
    const waiting: QueueEntry[] = [
        ...approvals.rows.map(({ recordId, at }): QueueEntry => ({ group: 'waiting', module: 'approvals', id: recordId, state: 'waits', tone: 'plain', at, day: null })),
        ...tickets.filter(({ group }) => group === 'waiting').sort((a, b) => Number(a.state === 'paused') - Number(b.state === 'paused') || byMoment(a, b) || a.id.localeCompare(b.id)),
        ...contracts.map(({ id, endDate }): QueueEntry => ({ group: 'waiting', module: 'contracts', id, state: 'ends', tone: 'warn', at: null, day: toDateOnly(endDate) })),
    ];
    // `unread` rows are counted and never listed.
    const groups = [
        { ways: lateFirst(parts, lateTickets, clock).map((entry) => [entry]), unread: overdue.total - overdue.items.length },
        { ways: todayWays(parts, clock), unread: 0 },
        { ways: waiting.map((entry) => [entry]), unread: approvals.count - approvals.rows.length },
    ];

    const listed = new Set<string>();
    /** Takes the record for this entry; false when an earlier one has it. */
    const claim = (entry: QueueEntry) => {
        const free = !listed.has(refOf(entry));
        listed.add(refOf(entry));
        return free;
    };
    const entries: QueueEntry[] = [];
    let more = 0;
    for (const { ways, unread } of groups) {
        const rows = ways.flatMap((way) => way.find(claim) ?? []);
        entries.push(...rows.slice(0, QUEUE_ROWS));
        // A record that came in between the count and the list must not make this negative.
        more += Math.max(0, rows.length - QUEUE_ROWS) + Math.max(0, unread);
    }
    return {
        entries,
        more,
        late: overdue.total + lateTickets.length,
        today: { done: today.filter(isFinished).length, total: today.length },
        tickets: { open: tickets.length, late: lateTickets.length },
    };
}

// ── What it is made of ───────────────────────────────────────────────────────

/** The calendar from today to the end of the week ahead: the viewer's own items, and the ones they are invited to. */
async function calendarAhead({ user, clock: { now, day, timeZone } }: Asked): Promise<CalendarItem[]> {
    const [from, to] = [zonedStartOfDay(day, timeZone), zonedStartOfDay(addDays(day, WEEK_DAYS + 1), timeZone)];
    return (await calendarFeed(calendarQuerySchema.parse({ from: from.toISOString(), to: to.toISOString() }), user, now)).items;
}

/** The leads and opportunities behind the follow-ups of `items`, those the viewer may list. */
async function followupRecords(items: readonly CalendarItem[], user: AuthUser): Promise<Map<string, RecordOwners>> {
    const idsOf = (source: CalendarItem['source']) => [...new Set(items.filter((item) => item.source === source).map((item) => item.relatedId))];
    const [leadIds, dealIds] = [idsOf('leadFollowup'), idsOf('opportunityFollowup')];
    const select = { id: true, assignedTo: true, createdBy: true } as const;
    const [leads, deals] = await Promise.all([
        leadIds.length ? prisma.lead.findMany({ where: { AND: [{ isDeleted: false, id: { in: leadIds } }, buildAccessScopeWhere(user, 'assignedTo', 'leads', 'list')] }, select }) : [],
        dealIds.length ? prisma.opportunity.findMany({ where: { AND: [{ isDeleted: false, id: { in: dealIds } }, buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'list')] }, select }) : [],
    ]);
    const byRef = (module: RowModule) => (row: (typeof leads)[number]) => [refOf({ module, id: row.id }), { owner: row.assignedTo, createdBy: row.createdBy }] as const;
    return new Map([...leads.map(byRef('leads')), ...deals.map(byRef('opportunities'))]);
}

/** The viewer's open tickets; null when their role doesn't list tickets. */
async function openTickets(user: AuthUser): Promise<TicketFacts[] | null> {
    if (!canDo(user, 'tickets', 'list')) return null;
    return prisma.ticket.findMany({
        where: { AND: [{ isDeleted: false, assignedTo: user.username, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } }, ticketScopeWhere(user, 'list')] },
        select: { id: true, dueDate: true, sla: true },
    });
}

/** The viewer's contracts that end in the next 30 days; null when their role doesn't list contracts. */
async function endingContracts({ user, clock }: Asked): Promise<{ id: string; endDate: Date | null }[] | null> {
    if (!canDo(user, 'contracts', 'list')) return null;
    return prisma.contract.findMany({ where: contractsEndingWhere(user, clock.day), select: { id: true, endDate: true }, orderBy: [{ endDate: 'asc' }, { id: 'asc' }] });
}

/** This month's goals of the viewer, on the pace the Team screen holds them to. */
async function ownGoals({ user, clock: { day } }: Asked): Promise<OwnGoalDto[]> {
    const { rows } = await loadOwnGoals(user, day);
    return rows.flatMap(({ key, label, money, goal, actual }) => {
        const standing = goalStanding([{ username: user.username.toLowerCase(), key, month: day.slice(0, 7), target: goal }], () => actual, day);
        return standing ? [{ key, label, money, ...standing }] : [];
    });
}

/** The viewer has no record of their own that the queue could ever list. */
async function ownsNothing(user: AuthUser): Promise<boolean> {
    const own = { isDeleted: false, assignedTo: user.username };
    const select = { id: true } as const;
    const found = await Promise.all([
        prisma.activity.findFirst({ where: { AND: [own, activityScopeWhere(user, 'list')] }, select }),
        prisma.lead.findFirst({ where: { AND: [own, buildAccessScopeWhere(user, 'assignedTo', 'leads', 'list')] }, select }),
        prisma.opportunity.findFirst({ where: { AND: [own, buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'list')] }, select }),
        prisma.ticket.findFirst({ where: { AND: [own, ticketScopeWhere(user, 'list')] }, select }),
        prisma.contract.findFirst({ where: { AND: [own, buildAccessScopeWhere(user, 'assignedTo', 'contracts', 'list')] }, select }),
    ]);
    return found.every((row) => row === null);
}

// ── Rows ─────────────────────────────────────────────────────────────────────

const RECORD_MODULES: readonly PresentableModule[] = ['activities', 'contracts', 'leads', 'opportunities', 'tickets'];

/** Approvals as rows: each waits for the viewer, whoever asked for it. */
async function approvalRows(approvals: readonly MyDayRow[], { user, clock }: Asked): Promise<RecordRowDto[]> {
    if (approvals.length === 0) return [];
    const owner = (await loadPeople([user.username], clock.day)).get(user.username);
    return approvals.map(({ recordId, title, subtitle }) => ({
        key: `approvals:${recordId}`,
        module: 'approvals',
        id: recordId,
        title,
        detail: subtitle || null,
        type: null,
        owner,
        amount: null,
        at: null,
        day: null,
        state: null,
        tone: 'plain',
        contact: null,
        actions: ['review'],
    }));
}

/**
 * An activity the viewer sees only because they are invited comes without the number to call: it is a customer's, and
 * the invitation doesn't open that customer's record to them.
 */
const invitedOnly = (user: AuthUser, row: RecordRowDto) => row.module === 'activities' && !canAccessRecord(user, { assignedTo: row.owner?.username }, 'activities', 'list');

/** The listed entries as rows, in their order. What is done has nothing left to do from its row. */
async function presentQueue(entries: readonly QueueEntry[], approvals: readonly MyDayRow[], asked: Asked): Promise<QueueRowDto[]> {
    const { user, clock } = asked;
    const idsOf = (module: RowModule) => entries.filter((entry) => entry.module === module).map(({ id }) => id);
    const rows = (await Promise.all([...RECORD_MODULES.map((module) => presentRows(module, idsOf(module), user, clock)), approvalRows(approvals, asked)])).flat();
    const rowOf = new Map(rows.map((row) => [refOf(row), row]));
    return entries.flatMap(({ group, module, id, followup, ...standing }): QueueRowDto[] => {
        const found = rowOf.get(refOf({ module, id }));
        if (!found) return [];
        const row = withState(followup ? asFollowup(found, followup, user) : found, standing);
        return [{ ...row, group, contact: invitedOnly(user, row) ? null : row.contact, actions: standing.state === 'done' ? [] : row.actions }];
    });
}

// ── The screen ───────────────────────────────────────────────────────────────

const NO_APPROVALS = { count: 0, rows: [] };

async function readToday(asked: Asked): Promise<TodayScreenDto> {
    const { user, clock } = asked;
    const [overdue, tickets, items, approvals, contracts, goals] = await Promise.all([
        overdueItems(asked),
        openTickets(user),
        calendarAhead(asked),
        libraryContext().then((context) => (context.approvals ? approvalsWaiting(user) : null)),
        endingContracts(asked),
        ownGoals(asked),
    ]);
    const today = itemsOn(items, clock.day, clock.timeZone);
    const followups = await followupRecords(today, user);
    const queue = lineUp({ overdue, tickets: tickets ?? [], today, followups, approvals: approvals ?? NO_APPROVALS, contracts: contracts ?? [] }, clock);
    const week = weekAhead(items, clock);
    const isClear = queue.entries.length === 0 && week.every(({ count }) => count === 0);
    const [rows, empty] = await Promise.all([presentQueue(queue.entries, approvals?.rows ?? [], asked), isClear && ownsNothing(user)]);
    return {
        asOf: clock.now.toISOString(),
        day: clock.day,
        empty,
        late: queue.late,
        today: queue.today,
        tickets: tickets && queue.tickets,
        approvals: approvals?.count ?? null,
        renewals: contracts?.length ?? null,
        queue: rows,
        more: queue.more,
        goals,
        week,
    };
}

/** The viewer's Today. What the page is narrowed to doesn't matter here: the screen is about the person who looks. */
export async function loadToday(_body: unknown, user: AuthUser, now = new Date()): Promise<TodayScreenDto> {
    const asked = askedBy(user, { kind: 'me' }, now);
    return cachedScreen('today', asked, null, () => readToday(asked));
}
