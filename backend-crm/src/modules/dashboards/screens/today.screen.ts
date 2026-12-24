import { z } from 'zod';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { addDays, daysBetween, zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { activityScopeWhere } from '../../activities/activity.access.js';
import { calendarFeed, overlaps, type CalendarItem } from '../../activities/activity.calendar.js';
import { COMPLETED_STATUS } from '../../activities/activity.schedule.js';
import type { CalendarSource } from '../../activities/activity.validator.js';
import { ticketScopeWhere } from '../../helpdesk-teams/helpdeskTeam.access.js';
import { DECLINED } from '../../notifications/notification.reminders.js';
import { ENDING_SOON_DAYS } from '../../notifications/morningSummary.sections.js';
import { buildAccessScopeWhere, canDo } from '../../shared/accessControl.js';
import { col, inJsonList } from '../../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../../shared/listQuery/listQuery.js';
import { TICKET_CLOSED_STATUSES } from '../../tickets/ticket.validator.js';
import { periodSchema, splitOwners } from '../dashboard.filters.js';
import { loadOwnGoals } from '../dashboard.goals.js';
import { contractStands, endingRows } from './renewals.screen.js';
import { waitingApprovals, type WaitingApprovals } from './screen.approvals.js';
import { askedBy, cachedScreen, countedOf, periodDays, screenSchema, type Asked, type Clock, type CountedModule } from './screen.context.js';
import { goalStanding } from './screen.goals.js';
import { asFollowup, lockedDeals, overdueItems, type OverdueItem, type OverdueModule } from './screen.overdue.js';
import { presentRows, withState } from './screen.rows.js';
import { standingOf, type TicketTimes } from './screen.tickets.js';
import { QUEUE_KINDS, type DaysDto, type OwnGoalDto, type QueueGroup, type QueueKind, type QueueRowDto, type RecordRowDto, type RowModule, type TodayScreenDto } from './screen.types.js';

/**
 * The Today screen: what needs the signed-in person, in the order to work through it. Always their own work.
 *
 * - **late**: what was due before today, and tickets past their deadline, the longest late first;
 * - **today**: what the calendar holds for the day, by time;
 * - **waiting**: approvals, their other open tickets, and their contracts that end soon.
 *
 * A dashlet can ask for other days. `today` is then what is planned for those, day by day: what the calendar holds, the
 * open tickets that are due on them and the contracts that end on them. What is late, and the approvals, belong to today: they
 * are in it only when today is one of the days. A dashlet can also ask for some kinds of work only (`QUEUE_KINDS`; the
 * others aren't read), and narrow the records of a module, where a follow-up counts by its lead or opportunity.
 *
 * Each part keeps the rule of the page it comes from: overdue work is the morning email's (screen.overdue.ts), the days are
 * the calendar's feed, a ticket stands as on the Support screen (screen.tickets.ts), a contract as on Renewals, and the
 * approvals are "Waiting on me" of the Approvals page (screen.approvals.ts). The queue is put in order from the bare facts
 * (`lineUp`, pure), and only the rows that are listed are then read in full.
 */

/** The modules whose records it is made of. */
const MODULES = ['activities', 'contracts', 'leads', 'opportunities', 'tickets'] as const satisfies readonly CountedModule[];
/** Rows listed of each group; `more` counts the rest. */
export const QUEUE_ROWS = 60;
/** The days after today that `week` counts, and the most it counts when other days are asked for. */
const WEEK_DAYS = 7;
const MOST_DAYS = 31;

/** Whose day it is doesn't have to be said, and whom the page is narrowed to doesn't matter: the screen is about the person who looks. */
const todaySchema = screenSchema.pick({ records: true, fresh: true }).extend({
    /** Other days than today. "All time" names none, so it is today as well. */
    period: periodSchema.nullish(),
    /** The kinds of work the queue holds; default all of them. */
    kinds: z.array(z.enum(QUEUE_KINDS)).min(1, { message: 'Pick at least one thing to show.' }).nullish(),
});

// ── The queue ────────────────────────────────────────────────────────────────

type Standing = Pick<QueueRowDto, 'state' | 'tone' | 'at' | 'day'>;
/** What a ticket is judged by. */
type TicketFacts = TicketTimes & { id: string };
/** Whose a lead or opportunity is: it decides who may record its follow-up. */
type RecordOwners = Pick<OverdueItem, 'owner' | 'createdBy'>;

/** A place in the queue: which record, and how it stands. */
export interface QueueEntry extends Standing, Pick<QueueRowDto, 'group' | 'module' | 'id'> {
    /** Set when the record is listed for its follow-up (`asFollowup`). */
    followup?: Pick<OverdueItem, 'module' | 'type'> & RecordOwners;
    /** Set on a contract that ends soon (`QueueRowDto.renewal`). */
    renewal?: boolean;
}

/** What the queue is made of. What was not asked for, and what belongs to today when today isn't one of the days, is empty. */
export interface QueueParts {
    /** Overdue work: how much there is, and the items read. */
    overdue: { total: number; items: readonly OverdueItem[] };
    /** Their open tickets. */
    tickets: readonly TicketFacts[];
    /** The calendar's items of the days, in its order. */
    today: readonly CalendarItem[];
    /** The leads and opportunities behind the follow-ups of those that the viewer may list, by `refOf`. */
    followups: ReadonlyMap<string, RecordOwners>;
    /** How many approvals wait for them, and the first ones. */
    approvals: { count: number; rows: readonly Pick<RecordRowDto, 'id' | 'at'>[] };
    /** Their contracts that end soon, or on the days asked for, the soonest first. */
    contracts: readonly { id: string; day: string }[];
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

/** The one day the screen is about until others are asked for. */
const onlyToday = ({ day }: Clock): DaysDto => ({ from: day, to: day });
const isOnlyToday = ({ from, to }: DaysDto, { day }: Clock) => from === day && to === day;
const holdsDay = ({ from, to }: DaysDto, day: string) => from <= day && day <= to;

/** Finished on the calendar. Only an activity can be: a lead's or a deal's own status says something else. */
const isFinished = (item: CalendarItem) => item.module === 'activities' && item.status === COMPLETED_STATUS;

/** The calendar's items of some business days, in its order; one that spans days is on each of them. Pure. */
export function itemsOn(items: readonly CalendarItem[], days: DaysDto, timeZone: string): CalendarItem[] {
    const [from, to] = [zonedStartOfDay(days.from, timeZone), zonedStartOfDay(addDays(days.to, 1), timeZone)];
    return items.filter((item) => overlaps(new Date(item.start), item.end ? new Date(item.end) : null, from, to));
}

/** What is on the viewer's calendar for them to do: their own items, and the invitations they didn't decline. Pure. */
export const notDeclined = (items: readonly CalendarItem[], username: string): CalendarItem[] =>
    items.filter((item) => item.myResponse !== DECLINED || splitOwners(item.assignedTo).includes(username.trim().toLowerCase()));

/** What is still open on each of the seven days after today; on each of `days` when others are asked for, a month of them at most. Pure. */
export function weekAhead(items: readonly CalendarItem[], clock: Clock, days: DaysDto = onlyToday(clock)): TodayScreenDto['week'] {
    const open = items.filter((item) => !isFinished(item));
    const [first, count] = isOnlyToday(days, clock) ? [addDays(clock.day, 1), WEEK_DAYS] : [days.from, Math.min(MOST_DAYS, daysBetween(days.from, days.to) + 1)];
    return Array.from({ length: count }, (_, i) => addDays(first, i)).map((day) => ({ day, count: itemsOn(open, { from: day, to: day }, clock.timeZone).length }));
}

/** Something planned: the day it is listed under, and the ways to list it, the wanted one first (`lineUp` takes the first that is free). */
interface Plan {
    on: string;
    ways: QueueEntry[];
}

/**
 * How an item stands on `days`, and the day it is listed under. It is late once its time has passed, which a whole day's
 * hasn't before midnight, and what was over before today is as bad as other overdue work. Its moment is its start. One that
 * began before the days has no start on them: it holds the first of them, and once over it goes by its end.
 */
function itemStanding(item: CalendarItem, { now, day: today, timeZone }: Clock, days: DaysDto): Standing & Pick<Plan, 'on'> {
    const start = new Date(item.start);
    const first = zonedDayOf(start, timeZone);
    // What ends at midnight ends on the day before it.
    const last = item.end && item.end > item.start ? zonedDayOf(new Date(Date.parse(item.end) - 1), timeZone) : first;
    // The calendar calls a whole day without an end overdue from its first midnight on, and a contract's reminder never.
    const late = item.allDay ? item.overdue && last < today : item.overdue || (item.source === 'contractRenewal' && start < now);
    const stands = { state: isFinished(item) ? 'done' : late ? 'late' : 'due', tone: !late ? 'plain' : last < today ? 'bad' : 'warn' } as const;
    if (!item.allDay && first >= days.from) return { ...stands, at: item.start, day: null, on: first };
    if (!item.allDay && late && last <= days.to) return { ...stands, at: item.end, day: null, on: last };
    const on = first > days.from ? first : days.from;
    return { ...stands, at: null, day: on, on };
}

const FOLLOWUP_MODULE: Readonly<Partial<Record<CalendarItem['source'], 'leads' | 'opportunities'>>> = { leadFollowup: 'leads', opportunityFollowup: 'opportunities' };

/** What went by its time unnoticed comes first, what is done last. */
const placeOf = ({ state }: Standing): number => (state === 'late' || state === 'ended' ? 0 : state === 'done' ? 2 : 1);

/** Day by day, and in each of them what is late, then the rest by time, whole days first, then what is done. */
const inTurn = ({ on, ways: [a] }: Plan, { on: day, ways: [b] }: Plan) => compare(on, day) || placeOf(a) - placeOf(b) || byMoment(a, b);

/**
 * The calendar's items as plans. A follow-up is listed as its lead or opportunity, or as the activity it is when the viewer is
 * only invited to it and may not list the record.
 */
const itemPlans = ({ today, followups }: QueueParts, clock: Clock, days: DaysDto): Plan[] =>
    today.map((item) => {
        const { on, ...standing } = itemStanding(item, clock, days);
        const itself: QueueEntry = { group: 'today', module: item.module, id: item.recordId, ...standing };
        const module = FOLLOWUP_MODULE[item.source];
        const owners = module && followups.get(refOf({ module, id: item.relatedId }));
        if (!owners) return { on, ways: [itself] };
        const asRecord: QueueEntry = { ...itself, module, id: item.relatedId, followup: { module, type: item.followupType, ...owners } };
        return { on, ways: isFinished(item) ? [asRecord, itself] : [asRecord] };
    });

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
 * Their open tickets as entries: late while today is one of the days; else planned for the day they are due. For today alone
 * those that aren't late wait, whenever they are due. A ticket that is due on none of the days is left out.
 */
function ticketPlans({ tickets }: QueueParts, clock: Clock, days: DaysDto): Plan[] {
    return tickets.flatMap((ticket): Plan[] => {
        const standing = standingOf(ticket, clock.now, clock.timeZone);
        const on = zonedDayOf(new Date(standing.at), clock.timeZone);
        const late = standing.state === 'late' && holdsDay(days, clock.day);
        if (!late && !isOnlyToday(days, clock) && !holdsDay(days, on)) return [];
        const group: QueueGroup = late ? 'late' : isOnlyToday(days, clock) ? 'waiting' : 'today';
        return [{ on, ways: [{ group, module: 'tickets', id: ticket.id, ...standing, day: null }] }];
    });
}

/** Their contracts as entries: for today alone what ends soon waits, else it is planned for the day it ends. */
const contractPlans = ({ contracts }: QueueParts, clock: Clock, days: DaysDto): Plan[] =>
    contracts.map(({ id, day }) => {
        const { state, tone } = contractStands({ day, amount: null }, clock.day);
        return { on: day, ways: [{ group: isOnlyToday(days, clock) ? 'waiting' : 'today', module: 'contracts', id, state, tone, at: null, day }] };
    });

/**
 * The queue of `days` in its order, and what is counted on it (pure). A record is listed once, in the first place it belongs
 * to: a contract whose reminder is today also ends soon. A follow-up that was done on a record whose next one is planned too
 * gives way to that one, and shows as the activity it was.
 */
export function lineUp(parts: QueueParts, clock: Clock, days: DaysDto = onlyToday(clock)): Queue {
    const { overdue, today, approvals, contracts } = parts;
    const [tickets, endings] = [ticketPlans(parts, clock, days), contractPlans(parts, clock, days)];
    const ofGroup = (plans: readonly Plan[], group: QueueGroup) => plans.filter(({ ways: [entry] }) => entry.group === group);
    const lateTickets = ofGroup(tickets, 'late').map(({ ways: [entry] }) => entry);

    const listed = new Set<string>();
    /** Takes the record for this entry; false when an earlier one has it. */
    const claim = (entry: QueueEntry) => {
        const free = !listed.has(refOf(entry));
        listed.add(refOf(entry));
        return free;
    };
    /** The plans that still have a way to be listed, each with that one. */
    const take = (plans: readonly Plan[]): Plan[] =>
        plans.flatMap(({ on, ways }) => {
            const way = ways.find(claim);
            return way ? [{ on, ways: [way] }] : [];
        });
    const alone = (entry: QueueEntry): Plan => ({ on: '', ways: [entry] });
    const isDone = ({ ways: [{ state }] }: Plan) => state === 'done';

    const late = take(lateFirst(parts, lateTickets, clock).map(alone));
    const planned = [...itemPlans(parts, clock, days), ...ofGroup(tickets, 'today'), ...ofGroup(endings, 'today')].sort(inTurn);
    const ofDays = take([...planned.filter((plan) => !isDone(plan)), ...planned.filter(isDone)]).sort(inTurn);
    const waiting = take([
        ...approvals.rows.map(({ id, at }) => alone({ group: 'waiting', module: 'approvals', id, state: 'waits', tone: 'plain', at, day: null })),
        ...ofGroup(tickets, 'waiting').sort(({ ways: [a] }, { ways: [b] }) => Number(a.state === 'paused') - Number(b.state === 'paused') || byMoment(a, b) || a.id.localeCompare(b.id)),
        ...ofGroup(endings, 'waiting'),
    ]);

    const renewals = new Set(contracts.map(({ id }) => refOf({ module: 'contracts', id })));
    const entries: QueueEntry[] = [];
    let more = 0;
    // `unread` rows are counted and never listed.
    for (const { plans, unread } of [
        { plans: late, unread: overdue.total - overdue.items.length },
        { plans: ofDays, unread: 0 },
        { plans: waiting, unread: approvals.count - approvals.rows.length },
    ]) {
        entries.push(...plans.slice(0, QUEUE_ROWS).map(({ ways: [entry] }) => (renewals.has(refOf(entry)) ? { ...entry, renewal: true } : entry)));
        // A record that came in between the count and the list must not make this negative.
        more += Math.max(0, plans.length - QUEUE_ROWS) + Math.max(0, unread);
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

/** Where each kind of work is found: among what was due before today, and on the calendar. Tickets and approvals are lists of their own. */
const OVERDUE_OF: Readonly<Partial<Record<QueueKind, readonly OverdueModule[]>>> = { activities: ['activities'], followups: ['leads', 'opportunities'] };
const CALENDAR_OF: Readonly<Partial<Record<QueueKind, readonly CalendarSource[]>>> = { activities: ['activity'], followups: ['leadFollowup', 'opportunityFollowup'], renewals: ['contractRenewal'] };
const wherever = <T>(places: Readonly<Partial<Record<QueueKind, readonly T[]>>>, kinds: readonly QueueKind[]): T[] => kinds.flatMap((kind) => places[kind] ?? []);

/** The record a calendar item counts by when its module is narrowed: a follow-up's is its lead or opportunity. */
function recordOf(item: CalendarItem): { module: CountedModule; id: string } {
    const module = FOLLOWUP_MODULE[item.source];
    return module ? { module, id: item.relatedId } : { module: item.module, id: item.recordId };
}

/** The items whose record counts under what was asked of its module. */
async function countedItems(asked: Asked, items: readonly CalendarItem[]): Promise<CalendarItem[]> {
    const records = items.map(recordOf);
    const counts = new Map(
        await Promise.all(
            MODULES.map(async (module) => {
                const ids = records.filter((record) => record.module === module).map(({ id }) => id);
                return [module as CountedModule, await countedOf(asked, module, ids)] as const;
            }),
        ),
    );
    return items.filter((_, i) => counts.get(records[i].module)!(records[i].id));
}

/** The calendar's items of `days` that count. The feed holds as many as the calendar draws, the first ones: more than any list here. */
async function readCalendar(asked: Asked, days: DaysDto, sources: CalendarSource[]): Promise<CalendarItem[]> {
    if (sources.length === 0) return [];
    const { user, clock } = asked;
    const [from, to] = [zonedStartOfDay(days.from, clock.timeZone), zonedStartOfDay(addDays(days.to, 1), clock.timeZone)];
    const { items } = await calendarFeed({ from: from.toISOString(), to: to.toISOString(), sources }, user, clock.now);
    return countedItems(asked, notDeclined(items, user.username));
}

const FOLLOWUP_TABLES = { leads: Prisma.raw('[dbo].[Lead]'), opportunities: Prisma.raw('[dbo].[Opportunity]') } as const;

/** The leads and opportunities behind the follow-ups of `items`, those the viewer may list. */
async function followupRecords(items: readonly CalendarItem[], user: AuthUser): Promise<Map<string, RecordOwners>> {
    const found = await Promise.all(
        (['leads', 'opportunities'] as const).map(async (module) => {
            const ids = [...new Set(items.filter((item) => FOLLOWUP_MODULE[item.source] === module).map((item) => item.relatedId))];
            if (ids.length === 0) return [];
            const rows = await prisma.$queryRaw<({ id: string } & RecordOwners)[]>(Prisma.sql`
                SELECT [r].[id], [r].[assignedTo] AS [owner], [r].[createdBy]
                FROM ${FOLLOWUP_TABLES[module]} AS [r]
                WHERE [r].[isDeleted] = 0 AND ${accessScopeSql(user, module, 'r', 'list')} AND ${inJsonList(col('r', 'id'), ids)}`);
            return rows.map(({ id, ...owners }) => [refOf({ module, id }), owners] as const);
        }),
    );
    return new Map(found.flat());
}

/** Prisma `where` for the viewer's own live records, the ones they share with somebody included. */
const theirs = ({ owners }: Asked) => ({ isDeleted: false, assignedTo: { in: owners ?? [] } });

/** Those of `rows` that count under what was asked of their module. */
async function counted<Row extends { id: string }>(asked: Asked, module: CountedModule, rows: readonly Row[]): Promise<Row[]> {
    const counts = await countedOf(
        asked,
        module,
        rows.map(({ id }) => id),
    );
    return rows.filter(({ id }) => counts(id));
}

/** The viewer's open tickets; null when their role doesn't list tickets. */
async function openTickets(asked: Asked): Promise<TicketFacts[] | null> {
    if (!canDo(asked.user, 'tickets', 'list')) return null;
    const rows = await prisma.ticket.findMany({
        where: { AND: [theirs(asked), { ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } }, ticketScopeWhere(asked.user, 'list')] },
        select: { id: true, dueDate: true, sla: true },
        orderBy: { id: 'asc' },
    });
    return counted(asked, 'tickets', rows);
}

/** The viewer's contracts that end on `days`, as Renewals counts them, the soonest first; null when their role doesn't list contracts. */
async function endingContracts(asked: Asked, days: DaysDto): Promise<QueueParts['contracts'] | null> {
    if (!canDo(asked.user, 'contracts', 'list')) return null;
    const rows = await prisma.$queryRaw<{ id: string; day: string }[]>(Prisma.sql`
        SELECT [r].[id], [r].[day] FROM (${endingRows({ ...asked, records: {} }, days)}) AS [r] ORDER BY [r].[day], [r].[id]`);
    return counted(asked, 'contracts', rows);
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
async function ownsNothing(asked: Asked): Promise<boolean> {
    const { user } = asked;
    const own = theirs(asked);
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

/** The listed entries as rows, in their order. What is done has nothing left to do from its row. */
async function presentQueue(entries: readonly QueueEntry[], approvals: readonly RecordRowDto[], asked: Asked): Promise<QueueRowDto[]> {
    const idsOf = (module: RowModule) => entries.filter((entry) => entry.module === module).map(({ id }) => id);
    const rows = (await Promise.all(MODULES.map((module) => presentRows(module, idsOf(module), asked)))).flat();
    const rowOf = new Map([...rows, ...approvals].map((row) => [refOf(row), row]));
    const locked = await lockedDeals(entries, asked.user);
    return entries.flatMap(({ group, module, id, followup, renewal, ...standing }): QueueRowDto[] => {
        const found = rowOf.get(refOf({ module, id }));
        if (!found) return [];
        const row = withState(followup ? asFollowup(found, followup, asked.user, locked) : found, standing);
        return [{ ...row, group, renewal: renewal === true, actions: standing.state === 'done' ? [] : row.actions }];
    });
}

// ── The screen ───────────────────────────────────────────────────────────────

const NO_APPROVALS: WaitingApprovals = { count: 0, rows: [] };

async function readToday(asked: Asked, days: DaysDto, kinds: readonly QueueKind[]): Promise<TodayScreenDto> {
    const { user, clock } = asked;
    const onlyNow = isOnlyToday(days, clock);
    const withToday = holdsDay(days, clock.day);
    const ahead = (count: number): DaysDto => ({ from: clock.day, to: addDays(clock.day, count) });
    const [overdue, tickets, items, approvals, contracts, goals] = await Promise.all([
        overdueItems(asked, withToday ? wherever(OVERDUE_OF, kinds) : []),
        kinds.includes('tickets') ? openTickets(asked) : null,
        readCalendar(asked, onlyNow ? ahead(WEEK_DAYS) : days, wherever(CALENDAR_OF, kinds)),
        withToday && kinds.includes('approvals') ? waitingApprovals(asked) : null,
        kinds.includes('renewals') ? endingContracts(asked, onlyNow ? ahead(ENDING_SOON_DAYS) : days) : null,
        ownGoals(asked),
    ]);
    const today = itemsOn(items, days, clock.timeZone);
    const followups = await followupRecords(today, user);
    const queue = lineUp({ overdue, tickets: tickets ?? [], today, followups, approvals: approvals ?? NO_APPROVALS, contracts: contracts ?? [] }, clock, days);
    const week = weekAhead(items, clock, days);
    const isClear = queue.entries.length === 0 && week.every(({ count }) => count === 0);
    const [rows, empty] = await Promise.all([presentQueue(queue.entries, approvals?.rows ?? [], asked), isClear && ownsNothing(asked)]);
    return {
        asOf: clock.now.toISOString(),
        day: clock.day,
        empty,
        days,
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

/** The viewer's Today, or other days of theirs. */
export async function loadToday(body: unknown, user: AuthUser, now = new Date()): Promise<TodayScreenDto> {
    const { period, kinds: picked, ...rest } = todaySchema.parse(body ?? {});
    const asked = await askedBy(user, { kind: 'me' }, now, { ...rest, modules: MODULES });
    const days = (period && (await periodDays(period, asked.clock))) ?? onlyToday(asked.clock);
    const kinds = QUEUE_KINDS.filter((kind) => picked?.includes(kind) ?? true);
    return cachedScreen('today', asked, [days, kinds], () => readToday(asked, days, kinds));
}
