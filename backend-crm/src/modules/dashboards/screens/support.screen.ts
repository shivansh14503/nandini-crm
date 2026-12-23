import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { businessCalendar } from '../../business-hours/businessHours.service.js';
import { openIntervalsOn, SEARCH_DAYS, type BusinessCalendar } from '../../business-hours/businessTime.js';
import { ticketScopeSql } from '../../helpdesk-teams/helpdeskTeam.access.js';
import { holidayService } from '../../holidays/holiday.service.js';
import { col, safeJson } from '../../shared/listQuery/criteriaSql.js';
import { clockState, type SlaStamps, type SlaTimer } from '../../sla/sla.core.js';
import { TICKET_CLOSED_STATUSES } from '../../tickets/ticket.validator.js';
import { ticketRow } from '../dashboard.myDay.js';
import {
    askedBy,
    askedPeriod,
    assertLists,
    cachedScreen,
    dayOfSql,
    labelsOf,
    loadConfigs,
    onDaysSql,
    optionsOf,
    ownersSql,
    screenSchema,
    seesWorkOf,
    type Asked,
    type Clock,
} from './screen.context.js';
import { loadPeople, type People } from './screen.people.js';
import { figureOf, seriesOf, type ScreenPeriod } from './screen.period.js';
import { presentRows, withState } from './screen.rows.js';
import { findRows, type RecordSet, type SetAsked } from './screen.sets.js';
import { firstDayOf, partedSql, rankRows, splitOwners, tally } from './screen.tally.js';
import type { BucketDto, DaysDto, MedianDto, RankRowDto, RecordRowDto, SeriesDto, SupportScreenDto, TicketLoadDto } from './screen.types.js';

/**
 * The Support screen: are customers waiting too long? The open tickets by the time they have left, who has them, how
 * long answering and resolving take, and whether more comes in than goes out.
 *
 * How the open tickets stand is judged in code (`standingOf`), once for the tiles, the list, the people and the records
 * panel. What happened in the period is one set each (`openedRows`, `closedRows`, `timedRows`; screen.tally.ts says what
 * a set is): the figures count it and the records panel lists it (`SUPPORT_SETS`).
 */

/** The tickets of the screen: the ones the viewer lists, those of their helpdesk teams included, of the picked people. */
const seenTickets = ({ user, owners }: Asked): Prisma.Sql => Prisma.sql`[t].[isDeleted] = 0 AND ${ticketScopeSql(user, 't', 'list')} AND ${ownersSql(owners, 't')}`;

const CLOSED = Prisma.join([...TICKET_CLOSED_STATUSES]);

/** What a ticket is broken down and narrowed by, under the names of `RECORD_FIELDS`. */
const FIELDS = Prisma.raw('[t].[assignedTo] AS [owner], [t].[natureOfCall] AS [nature], [t].[organizationName] AS [organization], [t].[ticketPriority] AS [priority]');

type Timer = SlaTimer & SlaStamps;

/** A ticket's SLA timer, whole: judged by a part of it, a clock could look met that wasn't. */
const TIMER_COLUMNS = Object.keys({
    startedAt: true,
    pausedAt: true,
    pausedMinutes: true,
    responseDueAt: true,
    responseWarnAt: true,
    respondedAt: true,
    resolveDueAt: true,
    resolveWarnAt: true,
    resolvedAt: true,
    responseWarnedAt: true,
    responseBreachedAt: true,
    resolveWarnedAt: true,
    resolveBreachedAt: true,
} satisfies Record<keyof Timer, true>);
const timerSql = (alias: string): Prisma.Sql => Prisma.join(TIMER_COLUMNS.map((column) => col(alias, column)));

// ── Open tickets ─────────────────────────────────────────────────────────────

export interface OpenTicket {
    id: string;
    /** Assigned To as stored; '' while nobody has it. */
    owner: string;
    nature: string | null;
    organization: string;
    priority: string | null;
    /** Its Due Date: a business wall clock stored as if UTC. */
    dueDate: Date;
    /** Null while no SLA policy covers it. */
    sla: Timer | null;
}

/** How an open ticket stands. `at` is the moment it goes by: the deadline of its running SLA clock, else its Due Date. */
export interface Standing {
    state: 'late' | 'due' | 'paused';
    tone: RecordRowDto['tone'];
    at: string;
}
export type JudgedTicket = OpenTicket & Standing;

/** A ticket is due soon this long before its moment, or from the SLA's own warning point when that comes first. */
const SOON_MS = 24 * 3_600_000;

/** How an open ticket stands at `now` (pure). Late is what My Day calls late. */
export function standingOf({ id, dueDate, sla }: Pick<OpenTicket, 'id' | 'dueDate' | 'sla'>, now: Date, timeZone: string): Standing {
    const { row, late } = ticketRow({ id, ticketNumber: '', ticketSubject: null, organizationName: '', dueDate, sla: sla && { ...sla, policyName: '' } }, now, timeZone);
    // Never null: every ticket has a Due Date.
    const at = row.at!;
    if (late) return { state: 'late', tone: 'bad', at };
    if (sla?.pausedAt) return { state: 'paused', tone: 'plain', at };
    return { state: 'due', tone: row.tone === 'warning' || Date.parse(at) - now.getTime() <= SOON_MS ? 'warn' : 'plain', at };
}

const PLACE: Readonly<Record<Standing['state'], number>> = { late: 0, due: 1, paused: 2 };

/** Late tickets first, the longest late on top, then the ones with the least time left; stopped clocks last (pure). */
export const byUrgency = (a: JudgedTicket, b: JudgedTicket): number => PLACE[a.state] - PLACE[b.state] || Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id);

const isOpen = () => true;
const isLate = ({ state }: JudgedTicket) => state === 'late';
const isSoon = ({ tone }: JudgedTicket) => tone === 'warn';
const isUnassigned = ({ owner }: JudgedTicket) => splitOwners(owner).length === 0;

/** Every open ticket of the screen, judged and in order. */
async function readOpen(asked: Asked): Promise<JudgedTicket[]> {
    const { now, timeZone } = asked.clock;
    const rows = await prisma.$queryRaw<(Omit<OpenTicket, 'sla'> & Omit<Timer, 'startedAt'> & { startedAt: Date | null })[]>(Prisma.sql`
        SELECT [t].[id], ${FIELDS}, [t].[dueDate], ${timerSql('s')}
        FROM [dbo].[Ticket] AS [t]
        LEFT JOIN [dbo].[TicketSla] AS [s] ON [s].[ticketId] = [t].[id]
        WHERE ${seenTickets(asked)} AND [t].[ticketStatus] NOT IN (${CLOSED})`);
    return rows
        .map(({ startedAt, ...row }): JudgedTicket => {
            const ticket: OpenTicket = { ...row, sla: startedAt && { ...row, startedAt } };
            return { ...ticket, ...standingOf(ticket, now, timeZone) };
        })
        .sort(byUrgency);
}

const QUEUE_ROWS = 10;

/** The first tickets of each filter of the list, together in the list's own order (pure). */
export function queueOf(ordered: readonly JudgedTicket[]): JudgedTicket[] {
    const first = new Set([isOpen, isLate, isSoon, isUnassigned].flatMap((filter) => ordered.filter(filter).slice(0, QUEUE_ROWS)));
    return ordered.filter((ticket) => first.has(ticket));
}

/**
 * How many open tickets each person has (pure), the most late first; what nobody has comes last. A shared ticket counts
 * for each of its owners. Only people whose tickets the viewer sees in full (`sees`): one ticket of somebody else's
 * would read as all they have.
 */
export function loadOf(tickets: readonly JudgedTicket[], get: People['get'], sees: (username: string) => boolean): TicketLoadDto[] {
    const rows = new Map<string, TicketLoadDto>();
    for (const ticket of tickets) {
        for (const name of isUnassigned(ticket) ? [''] : splitOwners(ticket.owner).filter(sees)) {
            const row = rows.get(name) ?? { person: name ? get(name) : null, open: 0, late: 0, soon: 0 };
            rows.set(name, { ...row, open: row.open + 1, late: row.late + Number(isLate(ticket)), soon: row.soon + Number(isSoon(ticket)) });
        }
    }
    const text = ({ person }: TicketLoadDto) => (person ? `${person.name} ${person.username}` : '');
    return [...rows.values()].sort(
        (a, b) => Number(a.person === null) - Number(b.person === null) || b.late - a.late || b.soon - a.soon || b.open - a.open || text(a).localeCompare(text(b)),
    );
}

// ── What happened in the period ──────────────────────────────────────────────

/** The columns of a set of tickets that goes by the moment `at`. */
const setColumns = (at: Prisma.Sql, clock: Clock): Prisma.Sql =>
    Prisma.sql`[t].[id], ${at} AS [at], ${dayOfSql(at, clock)} AS [day], CAST(NULL AS DECIMAL(18, 2)) AS [amount], ${FIELDS}`;

/** Tickets opened on `days`; null = ever. */
function openedRows(asked: Asked, days: DaysDto | null): Prisma.Sql {
    const at = col('t', 'createdAt');
    return Prisma.sql`
        SELECT ${setColumns(at, asked.clock)}
        FROM [dbo].[Ticket] AS [t]
        WHERE ${seenTickets(asked)} AND ${days ? onDaysSql(at, days, asked.clock) : Prisma.sql`1 = 1`}`;
}

/** One side of an audited change of the Ticket Status. */
const statusSql = (side: 'from' | 'to'): Prisma.Sql => Prisma.sql`ISNULL(LTRIM(RTRIM(JSON_VALUE(${safeJson(col('a', 'changesJson'))}, ${Prisma.raw(`'$.ticketStatus.${side}'`)}))), '')`;

/**
 * Tickets that are closed now, by the moment they last became so on `days`. The SLA clock knows that moment when it ran
 * until then. One that was started on a closed ticket (saved again once a policy covered it) only knows when that was,
 * so the audit log is asked, as for a ticket without a clock. A ticket that was imported closed has neither: it goes by
 * its creation.
 */
function closedRows(asked: Asked, days: DaysDto): Prisma.Sql {
    const at = col('closed', 'at');
    // Closing a ticket always moves updatedAt, so one untouched since before the days can't have closed on them.
    return Prisma.sql`
        SELECT ${setColumns(at, asked.clock)}
        FROM [dbo].[Ticket] AS [t]
        LEFT JOIN [dbo].[TicketSla] AS [s] ON [s].[ticketId] = [t].[id] AND [s].[resolvedAt] > [s].[startedAt]
        OUTER APPLY (
            SELECT TOP 1 [a].[createdAt] AS [at]
            FROM [dbo].[AuditLog] AS [a]
            WHERE [s].[ticketId] IS NULL AND [a].[entityType] = 'Ticket' AND [a].[entityId] = [t].[id] AND [a].[changedFields] LIKE '%|ticketStatus|%'
                AND ${statusSql('to')} IN (${CLOSED}) AND ${statusSql('from')} NOT IN (${CLOSED})
            ORDER BY [a].[id] DESC
        ) AS [moved]
        CROSS APPLY (SELECT COALESCE([s].[resolvedAt], [moved].[at], [t].[createdAt]) AS [at]) AS [closed]
        WHERE ${seenTickets(asked)} AND [t].[ticketStatus] IN (${CLOSED}) AND [t].[updatedAt] >= ${zonedStartOfDay(days.from, asked.clock.timeZone)}
            AND ${onDaysSql(at, days, asked.clock)}`;
}

/** The records of a set on each day. `tally` breaks a set down by a field as well, which the closed tickets don't need. */
async function perDay(rows: Prisma.Sql): Promise<Map<string, number>> {
    const found = await prisma.$queryRaw<{ day: string; count: number }[]>(Prisma.sql`SELECT [r].[day], COUNT(*) AS [count] FROM (${rows}) AS [r] GROUP BY [r].[day]`);
    return new Map(found.map(({ day, count }) => [day, count]));
}

/** Finished bars in a row that make a trend. */
const GROWING_BARS = 3;

/** Whether each of the last finished bars opened more tickets than it closed (pure). */
export function isGrowing(buckets: readonly Pick<BucketDto, 'state'>[], opened: SeriesDto['values'], closed: SeriesDto['values']): boolean {
    const last = buckets.flatMap(({ state }, i) => (state === 'done' ? [(opened[i] ?? 0) > (closed[i] ?? 0)] : [])).slice(-GROWING_BARS);
    return last.length === GROWING_BARS && last.every(Boolean);
}

/** Rows of a breakdown in the order of its dropdown (pure): values the dropdown lost after them, "Not set" last. */
export function inOptionOrder(rows: readonly RankRowDto[], options: readonly { value: string }[]): RankRowDto[] {
    const places = new Map(options.map(({ value }, i) => [value.trim().toLowerCase(), i]));
    const placeOf = ({ key }: RankRowDto) => (key ? (places.get(key.toLowerCase()) ?? options.length) : options.length + 1);
    return [...rows].sort((a, b) => placeOf(a) - placeOf(b));
}

// ── How long customers wait ──────────────────────────────────────────────────

/** A customer waits for an answer and for a solution: the SLA clock that runs meanwhile, and when it stops. */
const WAITS = { response: { clock: 'response', until: 'respondedAt' }, resolution: { clock: 'resolve', until: 'resolvedAt' } } as const;
export type Wait = keyof typeof WAITS;

/**
 * Tickets whose wait ended on `days`, with their SLA timer. Left out: the ones already answered when the timer began
 * (logged after the call, or older than the policy). They would read as answered in no time.
 */
function timedRows(asked: Asked, wait: Wait, days: DaysDto): Prisma.Sql {
    const at = col('s', WAITS[wait].until);
    return Prisma.sql`
        SELECT ${setColumns(at, asked.clock)}, ${wait} AS [wait], ${timerSql('s')}
        FROM [dbo].[Ticket] AS [t]
        JOIN [dbo].[TicketSla] AS [s] ON [s].[ticketId] = [t].[id]
        WHERE ${seenTickets(asked)} AND ([s].[respondedAt] IS NULL OR [s].[respondedAt] > [s].[startedAt]) AND ${onDaysSql(at, days, asked.clock)}`;
}

/** The business minutes between two moments. */
export type BusinessMinutes = (from: Date, to: Date) => number;

/**
 * `businessMinutesBetween` for many tickets at once, on moments between `first` and `last` (pure). That one walks over
 * the days of every ticket, which holds up the server for a second or more on a year of tickets; here each day is opened
 * once and a ticket costs two look-ups.
 */
export function businessClock(calendar: BusinessCalendar, first: Date, last: Date): BusinessMinutes {
    const opened: { start: number; end: number; before: number }[] = [];
    let before = 0;
    const lastDay = zonedDayOf(last, calendar.timeZone);
    for (let day = zonedDayOf(first, calendar.timeZone); day <= lastDay; day = addDays(day, 1)) {
        for (const interval of openIntervalsOn(calendar, day)) {
            const [start, end] = [interval.start.getTime(), interval.end.getTime()];
            opened.push({ start, end, before });
            before += end - start;
        }
    }
    /** How long it had been open by `at`. */
    const openBy = (at: number): number => {
        let [low, high] = [0, opened.length];
        while (low < high) {
            const middle = (low + high) >> 1;
            if (opened[middle].start <= at) low = middle + 1;
            else high = middle;
        }
        if (low === 0) return 0;
        const { start, end, before: earlier } = opened[low - 1];
        return earlier + Math.min(at, end) - start;
    };
    return (from, to) => (to <= from ? 0 : Math.round((openBy(to.getTime()) - openBy(from.getTime())) / 60_000));
}

/** The middle value, halfway between the two middle ones when they are even; null without any (pure). */
export function medianOf(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export interface TimedTicket extends SlaTimer, SlaStamps {
    wait: Wait;
    /** Ended in the period, or in the days it is compared with. */
    part: 'now' | 'before';
    /** When the wait ended. */
    at: Date;
}

/**
 * How long one of the waits took (pure). The time the clock stood still is taken off a resolution only: nothing says
 * how much of it came before the first answer.
 */
export function waitOf(wait: Wait, tickets: readonly TimedTicket[], minutes: BusinessMinutes, now: Date): MedianDto {
    const took = ({ startedAt, at, pausedMinutes }: TimedTicket) => Math.max(0, minutes(startedAt, at) - (wait === 'resolution' ? pausedMinutes : 0));
    const ended = (part: TimedTicket['part']) => tickets.filter((ticket) => ticket.wait === wait && ticket.part === part);
    const inPeriod = ended('now');
    return {
        value: medianOf(inPeriod.map(took)),
        previous: medianOf(ended('before').map(took)),
        count: inPeriod.length,
        inTime: inPeriod.filter((ticket) => clockState(ticket, ticket, WAITS[wait].clock, now) === 'met').length,
    };
}

/** The business calendar from `first` to `last`. `businessCalendar` reads a little over a year of holidays; a year held against the one before needs more. */
async function calendarOver(first: Date, last: Date): Promise<BusinessCalendar> {
    const calendar = await businessCalendar(first);
    const [read, lastDay] = [addDays(zonedDayOf(first, calendar.timeZone), SEARCH_DAYS), zonedDayOf(last, calendar.timeZone)];
    if (lastDay <= read) return calendar;
    const later = await holidayService.calendar(read, lastDay);
    return { ...calendar, holidays: new Set([...calendar.holidays, ...later.map(({ holidayDate }) => holidayDate)]) };
}

async function readWaits(asked: Asked, period: ScreenPeriod): Promise<Record<Wait, MedianDto>> {
    const rows = Prisma.join([timedRows(asked, 'response', period.reach), timedRows(asked, 'resolution', period.reach)], ' UNION ALL ');
    const tickets = await prisma.$queryRaw<TimedTicket[]>(Prisma.sql`
        SELECT [m].[wait], [m].[part], [m].[at], ${timerSql('m')}
        FROM ${partedSql(rows, period)} AS [m]
        WHERE [m].[part] <> 'rest'
        ORDER BY [m].[startedAt]`);
    const { now } = asked.clock;
    const first = tickets[0]?.startedAt ?? now;
    const last = tickets.reduce((latest, { at }) => (at > latest ? at : latest), first);
    const minutes = tickets.length ? businessClock(await calendarOver(first, last), first, last) : () => 0;
    return { response: waitOf('response', tickets, minutes, now), resolution: waitOf('resolution', tickets, minutes, now) };
}

// ── The screen ───────────────────────────────────────────────────────────────

/** Whether an SLA measures tickets, or once did, and whether the viewer lists any ticket at all, whoever's it is. */
async function readBasics(asked: Asked): Promise<{ timed: boolean; empty: boolean }> {
    const [found] = await prisma.$queryRaw<{ timed: number; any: number }[]>(Prisma.sql`
        SELECT CASE WHEN EXISTS (SELECT 1 FROM [dbo].[SlaPolicy] WHERE [isActive] = 1) OR EXISTS (SELECT 1 FROM [dbo].[TicketSla]) THEN 1 ELSE 0 END AS [timed],
            CASE WHEN EXISTS (SELECT 1 FROM [dbo].[Ticket] AS [t] WHERE ${seenTickets({ ...asked, owners: null })}) THEN 1 ELSE 0 END AS [any]`);
    return { timed: found.timed === 1, empty: found.any === 0 };
}

/** Open tickets as rows, in their order. */
async function presentOpen(tickets: readonly JudgedTicket[], { user, clock }: Asked): Promise<RecordRowDto[]> {
    const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
    return (await presentRows('tickets', [...byId.keys()], user, clock)).map((row) => {
        const { state, tone, at } = byId.get(row.id)!;
        return withState(row, { state, tone, at });
    });
}

/** Rows a breakdown sends. */
const BREAKDOWN_ROWS = 50;

async function readSupport(asked: Asked, period: ScreenPeriod): Promise<SupportScreenDto> {
    const { user, clock, owners } = asked;
    const [open, { counts, groups }, closed, waits, basics, configs] = await Promise.all([
        readOpen(asked),
        tally(openedRows(asked, period.reach), period, ['nature', 'organization', 'priority']),
        perDay(closedRows(asked, period.reach)),
        readWaits(asked, period),
        readBasics(asked),
        loadConfigs(),
    ]);
    const [queue, { get }] = await Promise.all([
        presentOpen(queueOf(open), asked),
        loadPeople(
            open.map(({ owner }) => owner),
            clock.day,
        ),
    ]);
    const compared = period.dto.previous !== null;
    const asStored = (value: string) => ({ label: value });
    const priority = labelsOf(configs, 'tickets', 'ticketPriority');
    const [openedSeries, closedSeries] = [seriesOf(period, counts), seriesOf(period, closed)];
    return {
        asOf: clock.now.toISOString(),
        day: clock.day,
        empty: basics.empty,
        period: period.dto,
        narrowed: owners !== null,
        open: open.length,
        late: open.filter(isLate).length,
        soon: open.filter(isSoon).length,
        unassigned: open.filter(isUnassigned).length,
        timed: basics.timed,
        response: waits.response,
        resolution: waits.resolution,
        queue,
        load: loadOf(open, get, seesWorkOf(user, 'tickets')),
        opened: { ...figureOf(period, counts), series: openedSeries },
        closed: { ...figureOf(period, closed), series: closedSeries },
        growing: isGrowing(period.dto.buckets, openedSeries.values, closedSeries.values),
        natures: rankRows(groups.nature, 'count', compared, asStored).slice(0, BREAKDOWN_ROWS),
        organizations: rankRows(groups.organization, 'count', compared, asStored).slice(0, BREAKDOWN_ROWS),
        priorities: inOptionOrder(
            rankRows(groups.priority, 'count', compared, (value) => ({ label: priority(value) })),
            optionsOf(configs, 'tickets', 'ticketPriority'),
        ).slice(0, BREAKDOWN_ROWS),
    };
}

/** How customers are looked after, as the user may see it. 403 for a role that doesn't list tickets, or a person the user may not pick. */
export async function loadSupport(body: unknown, user: AuthUser, now = new Date()): Promise<SupportScreenDto> {
    const { people, period: picked } = screenSchema.parse(body ?? {});
    assertLists(user, 'tickets');
    const asked = askedBy(user, people, now);
    // Kept by the period as it was picked: two dates of one's own can be the days of "This month" and still be compared with other days.
    return cachedScreen('support', asked, picked, async () => {
        const firstDay = picked.preset === 'all' ? await firstDayOf(openedRows(asked, null)) : null;
        return readSupport(asked, await askedPeriod(picked, asked.clock, firstDay));
    });
}

// ── The records behind the numbers ───────────────────────────────────────────

const TICKET_FIELDS = ['owner', 'nature', 'organization', 'priority'] as const;
interface TicketWhere {
    field: (typeof TICKET_FIELDS)[number];
    value: string;
}

/** What a list is narrowed to. 400 for something tickets don't have. */
const ticketWhere = (where: SetAsked['where']): TicketWhere[] =>
    where.map(({ field, value }) => {
        const known = TICKET_FIELDS.find((name) => name === field);
        if (!known) throw HttpError.badRequest('Tickets can’t be narrowed by that.');
        return { field: known, value };
    });

/** Whether an open ticket holds every value asked for (pure), as `holdsSql` says of the sets read in SQL. */
export const holdsAll = (ticket: Pick<OpenTicket, TicketWhere['field']>, where: readonly TicketWhere[]): boolean =>
    where.every(({ field, value }) => {
        const wanted = value.trim().toLowerCase();
        if (field !== 'owner') return (ticket[field] ?? '').trim().toLowerCase() === wanted;
        const owners = splitOwners(ticket.owner);
        return wanted ? owners.includes(wanted) : owners.length === 0;
    });

/** Open tickets as they stand now, whatever the period. */
const openSet = (filter: (ticket: JudgedTicket) => boolean): RecordSet => ({
    modules: ['tickets'],
    money: false,
    async list(asked) {
        const where = ticketWhere(asked.where);
        const tickets = (await readOpen(asked)).filter((ticket) => filter(ticket) && holdsAll(ticket, where));
        const from = (asked.page - 1) * asked.limit;
        return { count: tickets.length, amount: 0, rows: await presentOpen(tickets.slice(from, from + asked.limit), asked) };
    },
});

/** Tickets by the moment something happened to them in the period, or on the days pressed; the newest first. */
const momentSet = (rowsOf: (asked: Asked, days: DaysDto) => Prisma.Sql): RecordSet => ({
    modules: ['tickets'],
    money: false,
    async list(asked) {
        const { count, amount, found } = await findRows(rowsOf(asked, asked.days ?? asked.period.dto), { ...asked, where: ticketWhere(asked.where) }, 'newest');
        const atOf = new Map(found.map(({ id, at }) => [id, at?.toISOString() ?? null]));
        const rows = await presentRows('tickets', [...atOf.keys()], asked.user, asked.clock);
        return { count, amount, rows: rows.map((row) => ({ ...row, at: atOf.get(row.id) ?? null })) };
    },
});

export const SUPPORT_SETS: Record<
    'open-tickets' | 'late-tickets' | 'soon-tickets' | 'unassigned-tickets' | 'opened-tickets' | 'closed-tickets' | 'answered-tickets' | 'resolved-tickets',
    RecordSet
> = {
    'open-tickets': openSet(isOpen),
    'late-tickets': openSet(isLate),
    'soon-tickets': openSet(isSoon),
    'unassigned-tickets': openSet(isUnassigned),
    'opened-tickets': momentSet(openedRows),
    'closed-tickets': momentSet(closedRows),
    'answered-tickets': momentSet((asked, days) => timedRows(asked, 'response', days)),
    'resolved-tickets': momentSet((asked, days) => timedRows(asked, 'resolution', days)),
};
