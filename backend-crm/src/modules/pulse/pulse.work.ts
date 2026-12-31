import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { ACTIVITY_MAX_DURATION_DAYS, COMPLETED_STATUS, NOTE_TYPE, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { FOLLOW_UP_ORIGIN } from '../activities/activity.access.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import { standingOf } from '../dashboards/screens/screen.tickets.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';
import { dayTextSql, utcOffsetMinutes } from '../shared/listQuery/reportSql.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';

/**
 * Work with a date, and whether it was done by then (Pulse, CRM-688). What is open is what the dashboards count as overdue
 * or due: planned activities, the next follow-up of open leads and opportunities, and open tickets by the clock they wait
 * on. What is done: completed activities (a follow-up that was made is one) and closed tickets, on the day they were due.
 *
 * Counted for people, not for the viewer: who may see a person's Pulse sees how much they have to do, also where they can't
 * open the records. Read by the owner as stored, since an older record can name several (`splitOwners`).
 */

/** One person's work on one day. */
export interface WorkDay {
    /** Due on the day. */
    total: number;
    /** Of those, done by now. */
    done: number;
    /** Of those, done on the day or before it. */
    onTime: number;
}

export interface PersonWork {
    /** Open, and past its date. */
    late: number;
    /** By day; a day with nothing due is left out. */
    days: Map<string, WorkDay>;
}

/** How many of something one person did on one business day. */
export interface DayCount {
    username: string;
    day: string;
    count: number;
}

export interface WorkItem {
    module: 'activities' | 'leads' | 'opportunities' | 'tickets';
    id: string;
    /** The business day it is due. */
    due: string;
    /** The moment; null when it has only a day. */
    at: string | null;
    late: boolean;
    /** Its Followup Type; null for a ticket. */
    type: string | null;
}

/** The business day of a moment, as a DATE: quicker to count by than its text. */
export const businessDaySql = (moment: Prisma.Sql, timeZone: string): Prisma.Sql => Prisma.sql`CAST(DATEADD(MINUTE, ${Prisma.raw(String(utcOffsetMinutes(timeZone)))}, ${moment}) AS DATE)`;
/** The `[day]` of a counted row as `YYYY-MM-DD`. */
export const dayText = (alias: string): Prisma.Sql => dayTextSql(Prisma.raw(`[${alias}].[day]`), 'day', 0);

const closedTickets = Prisma.join([...TICKET_CLOSED_STATUSES]);

/** From more people than this on, everybody's rows are read: comparing each row with the names takes longer than counting it. */
const NAMED_OWNERS = 10;

/** Assigned To is one of `names`, or several people. For many names it is anybody: the caller tells whose the rows are. */
const ownedSql = (column: Prisma.Sql, names: readonly string[]): Prisma.Sql =>
    names.length > NAMED_OWNERS ? Prisma.sql`1 = 1` : Prisma.sql`(${column} IN (${Prisma.join([...names])}) OR ${column} LIKE '%,%')`;

/** The day an activity `[a]` is due: the one it ends on. One that ends at midnight was due the day before. */
export const activityDay = (clock: Clock): Prisma.Sql => businessDaySql(Prisma.sql`(CASE WHEN [a].[endAt] > [a].[startAt] THEN DATEADD(MILLISECOND, -1, [a].[endAt]) ELSE [a].[startAt] END)`, clock.timeZone);

/** Open work of `names` due up to `to`, tickets aside: `module, id, owner, day, at, type`. */
async function openRows(names: readonly string[], to: string, clock: Clock): Promise<Prisma.Sql> {
    const { closingStatuses } = await loadRatingConfig(prisma);
    // Only the activities that started by then: what starts later is due later.
    const before = zonedStartOfDay(addDays(to, 1), clock.timeZone);
    return Prisma.sql`
        SELECT 'activities' AS [module], [a].[id], [a].[assignedTo] AS [owner], ${activityDay(clock)} AS [day], CASE WHEN [a].[allDay] = 1 THEN NULL ELSE [a].[startAt] END AS [at], [a].[followupType] AS [type]
        FROM [dbo].[Activity] AS [a]
        WHERE [a].[isDeleted] = 0 AND [a].[status] = ${PLANNED_STATUS} AND [a].[followupType] <> ${NOTE_TYPE} AND [a].[origin] <> ${FOLLOW_UP_ORIGIN}
            AND [a].[startAt] < ${before} AND ${ownedSql(Prisma.sql`[a].[assignedTo]`, names)}
        UNION ALL
        SELECT 'leads', [r].[id], [r].[assignedTo], [r].[nextFollowupDate], NULL, [r].[followupType]
        FROM [dbo].[Lead] AS [r]
        WHERE [r].[isDeleted] = 0 AND [r].[nextFollowupDate] <= ${to} AND NOT ${inJsonList(Prisma.sql`[r].[status]`, [...closingStatuses])} AND ${ownedSql(Prisma.sql`[r].[assignedTo]`, names)}
        UNION ALL
        SELECT 'opportunities', [r].[id], [r].[assignedTo], [r].[nextFollowupDate], NULL, [r].[followupType]
        FROM [dbo].[Opportunity] AS [r]
        WHERE [r].[isDeleted] = 0 AND [r].[nextFollowupDate] <= ${to} AND NOT ${inJsonList(Prisma.sql`[r].[salesStage]`, CLOSED_SALES_STAGES)} AND ${ownedSql(Prisma.sql`[r].[assignedTo]`, names)}`;
}

const TICKET_STATUS_TO = Prisma.sql`ISNULL(LTRIM(RTRIM(JSON_VALUE(CASE WHEN ISJSON([l].[changesJson]) = 1 THEN [l].[changesJson] END, '$.ticketStatus.to'))), '')`;

/**
 * Finished work of `names` that was due from `from` to `to`: `owner, day, doneDay`. A ticket was due by its SLA's time to
 * solve it, else by its Due Date, and is done since it was last closed: its SLA clock knows when, else the audit log.
 */
function doneRows(names: readonly string[], from: string, to: string, clock: Clock): Prisma.Sql {
    const dayOf = (moment: Prisma.Sql) => businessDaySql(moment, clock.timeZone);
    const earliest = zonedStartOfDay(addDays(from, -ACTIVITY_MAX_DURATION_DAYS), clock.timeZone);
    const end = zonedStartOfDay(addDays(to, 1), clock.timeZone);
    return Prisma.sql`
        SELECT [d].[owner], [d].[day], [d].[doneDay] FROM (
            SELECT [a].[assignedTo] AS [owner], ${activityDay(clock)} AS [day], ${dayOf(Prisma.sql`ISNULL([a].[completedAt], [a].[startAt])`)} AS [doneDay]
            FROM [dbo].[Activity] AS [a]
            WHERE [a].[isDeleted] = 0 AND [a].[status] = ${COMPLETED_STATUS} AND [a].[followupType] <> ${NOTE_TYPE}
                AND [a].[startAt] >= ${earliest} AND [a].[startAt] < ${end} AND ${ownedSql(Prisma.sql`[a].[assignedTo]`, names)}
            UNION ALL
            SELECT [t].[assignedTo], [due].[day], ${dayOf(Prisma.sql`COALESCE([s].[resolvedAt], [closed].[at], [t].[updatedAt])`)}
            FROM [dbo].[Ticket] AS [t]
            LEFT JOIN [dbo].[TicketSla] AS [s] ON [s].[ticketId] = [t].[id]
            CROSS APPLY (SELECT CASE WHEN [s].[resolveDueAt] IS NULL THEN CAST([t].[dueDate] AS DATE) ELSE ${dayOf(Prisma.sql`[s].[resolveDueAt]`)} END AS [day]) AS [due]
            OUTER APPLY (
                SELECT TOP 1 [l].[createdAt] AS [at] FROM [dbo].[AuditLog] AS [l]
                WHERE [s].[resolvedAt] IS NULL AND [l].[entityType] = 'Ticket' AND [l].[entityId] = [t].[id] AND [l].[changedFields] LIKE '%|ticketStatus|%' AND ${TICKET_STATUS_TO} IN (${closedTickets})
                ORDER BY [l].[id] DESC
            ) AS [closed]
            WHERE [t].[isDeleted] = 0 AND [t].[ticketStatus] IN (${closedTickets}) AND ${ownedSql(Prisma.sql`[t].[assignedTo]`, names)}
        ) AS [d]
        WHERE [d].[day] >= ${from} AND [d].[day] <= ${to}`;
}

/** Open tickets of `names`, with the moment each goes by. */
async function openTickets(names: readonly string[], clock: Clock): Promise<{ id: string; owner: string; day: string; at: string; late: boolean }[]> {
    const rows = await prisma.ticket.findMany({
        where: { isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] }, OR: [{ assignedTo: { in: [...names] } }, { assignedTo: { contains: ',' } }] },
        select: { id: true, assignedTo: true, dueDate: true, sla: true },
    });
    return rows.map((row) => {
        const { at, state } = standingOf(row, clock.now, clock.timeZone);
        return { id: row.id, owner: row.assignedTo, day: zonedDayOf(new Date(at), clock.timeZone), at, late: state === 'late' };
    });
}

/** What was counted: rows with the same owner and day. */
export interface CountedWork {
    /** Assigned To as stored. */
    owner: string;
    /** The day it was due; '' = before the days asked for. */
    day: string;
    state: 'open' | 'late' | 'done' | 'onTime';
    count: number;
}

/** Adds counted rows up by person (username in lower case). Everybody in `names` is in the answer. Pure. */
export function addUpWork(names: readonly string[], rows: readonly CountedWork[]): Map<string, PersonWork> {
    const work = new Map<string, PersonWork>(names.map((name) => [name.trim().toLowerCase(), { late: 0, days: new Map() }]));
    for (const { owner, day, state, count } of rows) {
        for (const name of splitOwners(owner)) {
            const theirs = work.get(name);
            if (!theirs) continue;
            if (state === 'late') theirs.late += count;
            if (!day) continue;
            const on = theirs.days.get(day) ?? { total: 0, done: 0, onTime: 0 };
            on.total += count;
            if (state === 'done' || state === 'onTime') on.done += count;
            if (state === 'onTime') on.onTime += count;
            theirs.days.set(day, on);
        }
    }
    return work;
}

/** The work of `names` due from `from` to `to` day by day, and what is late now, whenever it was due. */
export async function workOf(names: readonly string[], from: string, to: string, clock: Clock): Promise<Map<string, PersonWork>> {
    if (names.length === 0) return new Map();
    const { day: today } = clock;
    // Everything open up to today is read for what is late; a day outside the days asked for counts for nothing else.
    const until = to > today ? to : today;
    const dayOf = (day: string) => (day >= from && day <= to ? day : '');
    const [open, done, tickets] = await Promise.all([
        prisma.$queryRaw<{ owner: string; day: string; count: number }[]>(Prisma.sql`
            SELECT [o].[owner], ISNULL(${dayText('o')}, '') AS [day], COUNT(*) AS [count]
            FROM (SELECT [w].[owner], CASE WHEN [w].[day] >= ${from} THEN [w].[day] END AS [day] FROM (${await openRows(names, until, clock)}) AS [w] WHERE [w].[day] <= ${until}) AS [o]
            GROUP BY [o].[owner], [o].[day]`),
        prisma.$queryRaw<{ owner: string; day: string; onTime: number; count: number }[]>(Prisma.sql`
            SELECT [f].[owner], ${dayText('f')} AS [day], [f].[onTime], COUNT(*) AS [count]
            FROM (SELECT [w].[owner], [w].[day], CASE WHEN [w].[doneDay] <= [w].[day] THEN 1 ELSE 0 END AS [onTime] FROM (${doneRows(names, from, to, clock)}) AS [w]) AS [f]
            GROUP BY [f].[owner], [f].[day], [f].[onTime]`),
        openTickets(names, clock),
    ]);
    return addUpWork(names, [
        // '' = before `from`, which is never after today.
        ...open.map((row): CountedWork => ({ owner: row.owner, day: dayOf(row.day), state: row.day < today ? 'late' : 'open', count: row.count })),
        ...done.map((row): CountedWork => ({ owner: row.owner, day: row.day, state: row.onTime ? 'onTime' : 'done', count: row.count })),
        ...tickets.map((row): CountedWork => ({ owner: row.owner, day: dayOf(row.day), state: row.late ? 'late' : 'open', count: 1 })),
    ]);
}

/**
 * The follow-ups people made on leads and opportunities between two moments, counted by person and business day: completed
 * activities of those records. Not by origin: a response recorded while the planned follow-up stays is logged as an activity
 * of its own.
 */
export function followUpCounts(from: Date, to: Date, timeZone: string): Promise<DayCount[]> {
    return prisma.$queryRaw<DayCount[]>(Prisma.sql`
        SELECT [d].[username], ${dayText('d')} AS [day], COUNT(*) AS [count]
        FROM (
            SELECT [a].[completedBy] AS [username], ${businessDaySql(Prisma.sql`[a].[completedAt]`, timeZone)} AS [day]
            FROM [dbo].[Activity] AS [a]
            WHERE [a].[isDeleted] = 0 AND [a].[relatedModule] IN ('leads', 'opportunities') AND [a].[followupType] <> ${NOTE_TYPE} AND [a].[status] = ${COMPLETED_STATUS}
                AND [a].[completedAt] >= ${from} AND [a].[completedAt] < ${to} AND [a].[completedBy] IS NOT NULL
        ) AS [d]
        GROUP BY [d].[username], [d].[day]`);
}

/** When one person made follow-ups between two moments: what `followUpCounts` counts. */
export async function followUpMoments(username: string, from: Date, to: Date): Promise<Date[]> {
    const rows = await prisma.activity.findMany({
        where: { isDeleted: false, relatedModule: { in: ['leads', 'opportunities'] }, followupType: { not: NOTE_TYPE }, status: COMPLETED_STATUS, completedBy: username, completedAt: { gte: from, lt: to } },
        select: { completedAt: true },
    });
    return rows.map((row) => row.completedAt!);
}

/** What one person still has to do today: what is late, the oldest first, then what is due today by its time. */
export async function openWorkOf(username: string, clock: Clock): Promise<WorkItem[]> {
    const { day: today } = clock;
    const mine = (owner: string) => splitOwners(owner).includes(username.trim().toLowerCase());
    const [rows, tickets] = await Promise.all([
        prisma.$queryRaw<{ module: 'activities' | 'leads' | 'opportunities'; id: string; owner: string; day: string; at: Date | null; type: string | null }[]>(
            Prisma.sql`SELECT [w].[module], [w].[id], [w].[owner], ${dayText('w')} AS [day], [w].[at], [w].[type] FROM (${await openRows([username], today, clock)}) AS [w] WHERE [w].[day] <= ${today}`,
        ),
        openTickets([username], clock),
    ]);
    const items: WorkItem[] = [
        ...rows.filter((row) => mine(row.owner)).map(({ module, id, day, at, type }): WorkItem => ({ module, id, due: day, at: at?.toISOString() ?? null, late: day < today, type })),
        ...tickets.filter((row) => mine(row.owner) && (row.late || row.day === today)).map(({ id, day, at, late }): WorkItem => ({ module: 'tickets', id, due: day, at, late, type: null })),
    ];
    return items.sort((a, b) => Number(b.late) - Number(a.late) || a.due.localeCompare(b.due) || (a.at ?? '~').localeCompare(b.at ?? '~') || a.id.localeCompare(b.id));
}

/** How a day's work went, in %; null when nothing was due. */
export const onTimeShare = (days: readonly (WorkDay | undefined)[]): number | null => {
    const total = days.reduce((sum, day) => sum + (day?.total ?? 0), 0);
    return total ? Math.round((100 * days.reduce((sum, day) => sum + (day?.onTime ?? 0), 0)) / total) : null;
};
