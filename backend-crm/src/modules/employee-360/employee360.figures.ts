import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, fakeUtcToInstant, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { COMPLETED_STATUS, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { followupTypes } from '../customer-360/customer360.scope.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import { onDaysSql, type Clock, type Configs } from '../dashboards/screens/screen.context.js';
import { everyDone, everyLead, everyWon } from '../dashboards/screens/screen.facts.js';
import { CLOSED_AT } from '../dashboards/screens/screen.tickets.js';
import { businessClock, calendarOver, medianOf } from '../dashboards/screens/support.screen.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { CLOSED_LOST_STAGE } from '../opportunities/opportunity.validator.js';
import { busyCounts } from '../pulse/pulse.busy.js';
import { businessDaySql, dayText, onTimeShare, workOf, type DayCount, type PersonWork, type WorkDay } from '../pulse/pulse.work.js';
import { col, inJsonList, safeJson } from '../shared/listQuery/criteriaSql.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import type { DoneKind, Topic } from './employee360.types.js';

/**
 * What everybody got done (CRM-745): deals won, new leads and activities by month as their goals count them, tickets solved,
 * calls and visits made, and what of their work was done on time. Of all records and all people, so somebody can be held
 * against the others of their team; the database counts, pure functions say what it means for one person.
 */

const SHARED_MS = 60_000;
/** Months in a chart, the running one included. */
const MONTHS = 6;
/** Deals are looked at over this many days, tickets over these: few of either are closed in a month. */
export const DEALS_DAYS = 365;
export const TOPIC_DAYS = 90;

// ── Months ───────────────────────────────────────────────────────────────────

/** The month `count` months after the one of `month`: `2026-12` − 1 → `2026-11`. */
export function monthAfter(month: string, count: number): string {
    const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The months of a chart, the oldest first. */
export const chartMonths = (today: string): string[] => Array.from({ length: MONTHS }, (_, i) => monthAfter(today.slice(0, 7), i - MONTHS + 1));

export interface MonthSpans {
    /** The running month up to today. */
    now: { from: string; to: string };
    /** The month before, and as much of it as there has been of this one. */
    before: { from: string; to: string };
    beforeSoFar: { from: string; to: string };
}

export function monthSpans(today: string): MonthSpans {
    const from = `${today.slice(0, 7)}-01`;
    const start = `${monthAfter(today.slice(0, 7), -1)}-01`;
    const end = addDays(from, -1);
    const sameDay = `${start.slice(0, 8)}${today.slice(8)}`;
    return { now: { from, to: today }, before: { from: start, to: end }, beforeSoFar: { from: start, to: sameDay < end ? sameDay : end } };
}

// ── By owner ─────────────────────────────────────────────────────────────────

/** Rows of an owner as stored, added up for each person it names (in lower case). */
function byPerson<Row extends { owner: string }, T>(rows: readonly Row[], add: (to: T | undefined, row: Row) => T): Map<string, T> {
    const people = new Map<string, T>();
    for (const row of rows) for (const name of splitOwners(row.owner)) people.set(name, add(people.get(name), row));
    return people;
}

// ── What was brought in ──────────────────────────────────────────────────────

export const BROUGHT_IN = ['won', 'leads', 'activities'] as const;
export type BroughtIn = (typeof BROUGHT_IN)[number];
/** By `month:figure`; `won` in rupees. */
export type PersonMonths = ReadonlyMap<string, number>;

const months = sharedRead<Map<string, Map<string, number>>>(SHARED_MS);

/** What everybody brought in over the months of a chart. */
export const everyMonth = (clock: Clock): Promise<Map<string, PersonMonths>> =>
    months(clock.day, async () => {
        const days = { from: `${chartMonths(clock.day)[0]}-01`, to: clock.day };
        const sets: Readonly<Record<BroughtIn, [Prisma.Sql, Prisma.Sql]>> = { won: [everyWon(days, clock), Prisma.sql`SUM([r].[amount])`], leads: [everyLead(days, clock), Prisma.sql`COUNT(*)`], activities: [everyDone(days, clock), Prisma.sql`COUNT(*)`] };
        const parts = BROUGHT_IN.map((key) => Prisma.sql`SELECT ${key} AS [key], [r].[owner], LEFT([r].[day], 7) AS [month], ${sets[key][1]} AS [total] FROM (${sets[key][0]}) AS [r] GROUP BY [r].[owner], LEFT([r].[day], 7)`);
        const rows = await prisma.$queryRaw<{ key: BroughtIn; owner: string; month: string; total: Prisma.Decimal | number | null }[]>(Prisma.join(parts, ' UNION ALL '));
        return byPerson(rows, (to: Map<string, number> | undefined, { key, month, total }) => {
            const theirs = to ?? new Map<string, number>();
            const at = `${month}:${key}`;
            return theirs.set(at, (theirs.get(at) ?? 0) + Number(total ?? 0));
        });
    });

export const inMonth = (theirs: PersonMonths | undefined, month: string, key: BroughtIn): number => theirs?.get(`${month}:${key}`) ?? 0;

// ── On time ──────────────────────────────────────────────────────────────────

const onTime = sharedRead<Map<string, PersonWork>>(SHARED_MS);

/** The work of `names` that was due since the first of last month (pulse.work.ts), day by day. */
export const everyDueDay = (names: readonly string[], clock: Clock): Promise<Map<string, PersonWork>> =>
    onTime(JSON.stringify([clock.day, names]), () => workOf(names, monthSpans(clock.day).before.from, clock.day, clock));

/** Whether any work of theirs was due since the first of last month. */
export const hadWork = (work: PersonWork | undefined): boolean => (work?.days.size ?? 0) > 0;

/** How much was done by its day, in %: this month up to yesterday, and last month. Null when nothing was due. */
export interface OnTime {
    now: number | null;
    before: number | null;
    /** How many things were due this month: a few say little about somebody. */
    due: number;
}

function onTimeIn(days: readonly (readonly [day: string, its: WorkDay])[], today: string): OnTime {
    const { now, before } = monthSpans(today);
    const within = ({ from, to }: { from: string; to: string }) => days.flatMap(([day, its]) => (day >= from && day <= to && day < today ? [its] : []));
    const month = within(now);
    return { now: onTimeShare(month), before: onTimeShare(within(before)), due: month.reduce((sum, { total }) => sum + total, 0) };
}

export const onTimeOf = (work: PersonWork | undefined, today: string): OnTime => onTimeIn([...(work?.days ?? [])], today);
/** The same for several people together. */
export const onTimeTogether = (work: readonly (PersonWork | undefined)[], today: string): OnTime => onTimeIn(work.flatMap((theirs) => [...(theirs?.days ?? [])]), today);

// ── Calls, meetings, visits, tasks ───────────────────────────────────────────

export interface PersonDone {
    /** By kind: this month so far, and as much of last month. */
    counts: Record<DoneKind, { now: number; before: number }>;
    /** Visits of this month, whole: made, and planned besides. */
    visits: { made: number; due: number };
}

const NO_DONE = (): PersonDone => ({ counts: { calls: { now: 0, before: 0 }, meetings: { now: 0, before: 0 }, visits: { now: 0, before: 0 }, tasks: { now: 0, before: 0 } }, visits: { made: 0, due: 0 } });
const DONE_OF = { call: 'calls', meeting: 'meetings', visit: 'visits', task: 'tasks' } as const satisfies Record<string, DoneKind>;

const done = sharedRead<Map<string, PersonDone>>(SHARED_MS);

/** Activities of `types`, by person and day: of a status, by the moment `at`. */
const activityDays = (types: readonly string[], statuses: readonly string[], at: Prisma.Sql, days: { from: string; to: string }, clock: Clock): Promise<(DayCount & { status: string })[]> =>
    types.length === 0
        ? Promise.resolve([])
        : prisma.$queryRaw(Prisma.sql`
            SELECT [d].[username], [d].[status], ${dayText('d')} AS [day], COUNT(*) AS [count]
            FROM (
                SELECT [a].[assignedTo] AS [username], [a].[status], ${businessDaySql(at, clock.timeZone)} AS [day]
                FROM [dbo].[Activity] AS [a]
                WHERE [a].[isDeleted] = 0 AND ${inJsonList(col('a', 'status'), statuses)} AND ${inJsonList(col('a', 'followupType'), types)} AND ${onDaysSql(at, days, clock)}
            ) AS [d]
            GROUP BY [d].[username], [d].[status], [d].[day]`);

/** What everybody did this month and last, as Pulse counts calls, meetings and visits (pulse.busy.ts): those they were invited to as well. */
export const everyDoneThing = (clock: Clock, configs: Configs): Promise<Map<string, PersonDone>> =>
    done(clock.day, async () => {
        const { now, before, beforeSoFar } = monthSpans(clock.day);
        const { tasks, visits } = followupTypes(configs);
        const wholeMonth = { from: now.from, to: addDays(`${monthAfter(clock.day.slice(0, 7), 1)}-01`, -1) };
        const [busy, tasksDone, visitDays] = await Promise.all([
            busyCounts(zonedStartOfDay(before.from, clock.timeZone), zonedStartOfDay(addDays(clock.day, 1), clock.timeZone), clock.now, clock.timeZone),
            activityDays(tasks, [COMPLETED_STATUS], Prisma.sql`ISNULL([a].[completedAt], [a].[startAt])`, { from: before.from, to: clock.day }, clock),
            activityDays(visits, [COMPLETED_STATUS, PLANNED_STATUS], col('a', 'startAt'), wholeMonth, clock),
        ]);
        const people = new Map<string, PersonDone>();
        const of = (username: string) => splitOwners(username).map((name) => people.get(name) ?? people.set(name, NO_DONE()).get(name)!);
        for (const { username, day, count, kind } of [...busy, ...tasksDone.map((row) => ({ ...row, kind: 'task' as const }))]) {
            for (const { counts } of of(username)) {
                if (day >= now.from) counts[DONE_OF[kind]].now += count;
                else if (day <= beforeSoFar.to) counts[DONE_OF[kind]].before += count;
            }
        }
        for (const { username, status, count } of visitDays) {
            for (const { visits: theirs } of of(username)) {
                theirs.due += count;
                if (status === COMPLETED_STATUS) theirs.made += count;
            }
        }
        return people;
    });

// ── Deals won, by product ────────────────────────────────────────────────────

export interface ProductDeals {
    category: string;
    won: number;
    /** Won and lost. */
    closed: number;
}

const products = sharedRead<Map<string, ProductDeals[]>>(SHARED_MS);

const stageTo = Prisma.sql`ISNULL(LTRIM(RTRIM(JSON_VALUE(${safeJson(col('l', 'changesJson'))}, '$.salesStage.to'))), '')`;

/** The deals everybody closed in a year, by Product Category; one with several counts for each. A lost one was closed when it became so, as the audit log says. */
export const everyProduct = (clock: Clock): Promise<Map<string, ProductDeals[]>> =>
    products(clock.day, async () => {
        const days = { from: addDays(clock.day, -DEALS_DAYS), to: clock.day };
        const from = zonedStartOfDay(days.from, clock.timeZone);
        const rows = await prisma.$queryRaw<{ owner: string; category: string; won: number; closed: number }[]>(Prisma.sql`
            SELECT [d].[owner], LTRIM(RTRIM([j].[value])) COLLATE DATABASE_DEFAULT AS [category], SUM([d].[won]) AS [won], COUNT(*) AS [closed]
            FROM (
                SELECT [o].[assignedTo] AS [owner], [o].[productCategoryJson] AS [categories], 1 AS [won]
                FROM [dbo].[Opportunity] AS [o]
                WHERE [o].[isDeleted] = 0 AND [o].[salesStage] = ${CLOSED_WON_STAGE} AND ${onDaysSql(col('o', 'closedWonAt'), days, clock)}
                UNION ALL
                SELECT [o].[assignedTo], [o].[productCategoryJson], 0
                FROM [dbo].[Opportunity] AS [o]
                OUTER APPLY (
                    SELECT TOP 1 [l].[createdAt] AS [at] FROM [dbo].[AuditLog] AS [l]
                    WHERE [l].[entityType] = 'Opportunity' AND [l].[entityId] = [o].[id] AND [l].[changedFields] LIKE '%|salesStage|%' AND ${stageTo} = ${CLOSED_LOST_STAGE}
                    ORDER BY [l].[id] DESC
                ) AS [lost]
                WHERE [o].[isDeleted] = 0 AND [o].[salesStage] = ${CLOSED_LOST_STAGE} AND [o].[updatedAt] >= ${from} AND ISNULL([lost].[at], [o].[updatedAt]) >= ${from}
            ) AS [d]
            CROSS APPLY OPENJSON(${safeJson(Prisma.raw('[d].[categories]'))}) AS [j]
            WHERE LTRIM(RTRIM([j].[value])) <> ''
            GROUP BY [d].[owner], LTRIM(RTRIM([j].[value])) COLLATE DATABASE_DEFAULT`);
        return byPerson(rows, (to: ProductDeals[] | undefined, { category, won, closed }) => {
            const theirs = to ?? [];
            const known = theirs.find((one) => one.category.toLowerCase() === category.toLowerCase());
            if (!known) return [...theirs, { category, won, closed }];
            known.won += won;
            known.closed += closed;
            return theirs;
        });
    });

/** What of `deals` was won, in %; null without a closed deal. */
export const wonShare = (deals: readonly ProductDeals[]): number | null => {
    const closed = deals.reduce((sum, deal) => sum + deal.closed, 0);
    return closed ? Math.round((100 * deals.reduce((sum, deal) => sum + deal.won, 0)) / closed) : null;
};

// ── Tickets ──────────────────────────────────────────────────────────────────

export interface SolvedTicket {
    owners: string[];
    /** The business day it was closed. */
    day: string;
    late: boolean;
    /** Its Nature of Call as stored; '' without one. */
    topic: string;
    /** Business minutes from its opening, without the time it waited for the customer; null for one that was logged as solved. */
    minutes: number | null;
}

export interface Tickets {
    solved: SolvedTicket[];
    /** First replies of this month, each with the business minutes it took. */
    replies: { owners: string[]; minutes: number }[];
}

const tickets = sharedRead<Tickets>(SHARED_MS);

/** The tickets everybody solved over the months of a chart, and the first replies of this month. */
export const everyTicket = (clock: Clock): Promise<Tickets> =>
    tickets(clock.day, async () => {
        const { day: today, timeZone, now } = clock;
        const from = [`${chartMonths(today)[0]}-01`, addDays(today, -TOPIC_DAYS)].sort()[0];
        const [closed, replied] = await Promise.all([
            prisma.$queryRaw<{ owner: string; topic: string | null; openedAt: Date; dueDate: Date; at: Date; resolveDueAt: Date | null; pausedMinutes: number | null }[]>(Prisma.sql`
                SELECT [t].[assignedTo] AS [owner], [t].[natureOfCall] AS [topic], ISNULL([s].[startedAt], [t].[createdAt]) AS [openedAt], [t].[dueDate], [closed].[at], [s].[resolveDueAt], [s].[pausedMinutes]
                FROM [dbo].[Ticket] AS [t]
                ${CLOSED_AT}
                WHERE [t].[isDeleted] = 0 AND [t].[ticketStatus] IN (${Prisma.join([...TICKET_CLOSED_STATUSES])}) AND [t].[updatedAt] >= ${zonedStartOfDay(from, timeZone)}
                    AND ${onDaysSql(col('closed', 'at'), { from, to: today }, clock)}`),
            prisma.$queryRaw<{ owner: string; startedAt: Date; respondedAt: Date }[]>(Prisma.sql`
                SELECT [t].[assignedTo] AS [owner], [s].[startedAt], [s].[respondedAt]
                FROM [dbo].[TicketSla] AS [s]
                JOIN [dbo].[Ticket] AS [t] ON [t].[id] = [s].[ticketId] AND [t].[isDeleted] = 0
                WHERE [s].[respondedAt] > [s].[startedAt] AND ${onDaysSql(col('s', 'respondedAt'), monthSpans(today).now, clock)}`),
        ]);
        const first = [...closed.map(({ openedAt }) => openedAt), ...replied.map(({ startedAt }) => startedAt)].reduce((earliest, at) => (at < earliest ? at : earliest), now);
        const between = businessClock(await calendarOver(first, now), first, now);
        return {
            solved: closed.map(({ owner, topic, openedAt, dueDate, at, resolveDueAt, pausedMinutes }) => ({
                owners: splitOwners(owner),
                day: zonedDayOf(at, timeZone),
                late: at > (resolveDueAt ?? fakeUtcToInstant(dueDate, timeZone)),
                topic: topic?.trim() ?? '',
                minutes: at > openedAt ? Math.max(0, between(openedAt, at) - (pausedMinutes ?? 0)) : null,
            })),
            replies: replied.map(({ owner, startedAt, respondedAt }) => ({ owners: splitOwners(owner), minutes: between(startedAt, respondedAt) })),
        };
    });

/** Topics with fewer solved tickets say nothing about how long one takes. */
const TOPIC_AT_LEAST = 3;

/** How long somebody's tickets took by topic, the usual one (the median) beside that of the `others`; the topics with the most tickets first. */
export function topicsOf(solved: readonly SolvedTicket[], username: string, others: ReadonlySet<string>, labelOf: (topic: string) => string, from: string): Topic[] {
    const name = username.trim().toLowerCase();
    const timed = solved.filter(({ day, topic, minutes }) => day >= from && topic && minutes !== null);
    const usual = (its: readonly SolvedTicket[]) => (its.length >= TOPIC_AT_LEAST ? medianOf(its.map(({ minutes }) => minutes!)) : null);
    return [...Map.groupBy(timed, ({ topic }) => topic.toLowerCase())]
        .flatMap(([key, its]): Topic[] => {
            const theirs = its.filter(({ owners }) => owners.includes(name));
            const minutes = usual(theirs);
            return minutes === null ? [] : [{ key, label: labelOf(its[0].topic), solved: theirs.length, minutes, others: usual(its.filter(({ owners }) => owners.some((owner) => others.has(owner)))) }];
        })
        .sort((a, b) => b.solved - a.solved || a.label.localeCompare(b.label));
}

/** The usual wait for a first reply; null with none. */
export const usualReply = (replies: Tickets['replies'], names: ReadonlySet<string>): number | null => medianOf(replies.filter(({ owners }) => owners.some((owner) => names.has(owner))).map(({ minutes }) => minutes));
