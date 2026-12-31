import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { FOLLOW_UP_ORIGIN } from '../activities/activity.access.js';
import { followUpSlotInstant } from '../activities/activity.calendar.js';
import { NOTE_TYPE, PLANNED_STATUS } from '../activities/activity.schedule.js';
import type { JudgedContract } from '../customer-360/customer360.contracts.js';
import { everyCustomer } from '../customer-360/customer360.facts.js';
import { byUrgency, contractsPending, openQuotations, pausingStatuses, sentDays, waitsForCustomer } from '../customer-360/customer360.pending.js';
import { followupTypes } from '../customer-360/customer360.scope.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import { assignedToOf } from '../dashboards/dashboard.run.js';
import type { Clock, Configs } from '../dashboards/screens/screen.context.js';
import { standingOf } from '../dashboards/screens/screen.tickets.js';
import { DEV_PROJECT_PAUSED_STATUSES, DEV_PROJECT_TESTING_STATUSES } from '../development-projects/devProject.constants.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { activityDay, businessDaySql, dayText } from '../pulse/pulse.work.js';
import { loadQuoteStageConfig } from '../quotations/quotation.stageRules.js';
import { utcOffsetMinutes } from '../shared/listQuery/reportSql.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { lower } from './employee360.people.js';
import type { WorkCounts, WorkKind, WorkModule } from './employee360.types.js';

/**
 * What everybody has to do (CRM-745): the same things a customer's 360 says we owe (customer360.pending.ts), of all records,
 * by whom they wait on. Something is open work once it is late or due within `AHEAD_DAYS`, or when it has no date; a ticket or a
 * project that waits for the customer isn't anybody's meanwhile.
 *
 * It is counted for the person, not for who looks: names of records are added afterwards, for who may open them
 * (employee360.names.ts).
 *
 * It is read two ways (CRM-762). Of everybody it is only counted, by the database: how many alike things each person has
 * (`everyCount`). Thing by thing it is read for the people asked for, usually the one whose page it is (`itemsOf`). Activities,
 * follow-ups and tickets are the many: each of them says once which records count, for both readings. The API used to read every
 * open thing of the company and to keep the list in the cache, 22 MB of it for 100,000 things.
 *
 * The database tells the day of a moment by the business time zone's offset of now, as Pulse does (`businessDaySql`): exact for a
 * zone without daylight saving, such as India's.
 */

/** What is due later than this isn't open work yet. */
const AHEAD_DAYS = 30;
/** A quotation that wasn't sent within this many days won't be any more. */
const UNSENT_DAYS = 90;

export interface OpenItem {
    module: WorkModule;
    id: string;
    kind: WorkKind;
    /** Usernames in lower case. An older record can name several. */
    owners: string[];
    organizationId: string | null;
    /** The business day it is due; null without a date. */
    day: string | null;
    /** The moment, when it has one. */
    at: string | null;
    /** When it ends, of an activity with a time. */
    until: string | null;
    late: boolean;
    /** The icon of its Followup Type; null for what has none. */
    type: string | null;
    /** A later one of a repeating activity: it comes after the next. */
    repeats: boolean;
    /** `renewal`: the open deal its quotation can be made from. */
    deal: JudgedContract['renewalDeal'];
}

/** Alike things, counted: of the same kind and owners, and late or due on the same day. */
export interface OpenCount extends Pick<OpenItem, 'kind' | 'owners' | 'late' | 'repeats'> {
    /** The business day they are due; null without a date, and for what is late: that it is late is all that counts of it. */
    day: string | null;
    count: number;
}

/** What is read: the open work that is due by `until`, or has no date. */
interface Reading {
    clock: Clock;
    configs: Configs;
    until: string;
}

/** What is read of some people: `assignedTo` is every Assigned To that names one of them, also among several (`assignedToOf`). */
interface OfPeople extends Reading {
    assignedTo: readonly string[];
}

const NOTHING = { at: null, until: null, late: false, type: null, repeats: false, deal: null } as const;
const keyOf = ({ module, id, kind }: Pick<OpenItem, 'module' | 'id' | 'kind'>) => `${module}:${id}:${kind}`;

/** Rows the database counted: `day` is `''` for what is late. */
const counted = (kind: WorkKind, { owner, day, count, repeats = false }: { owner: string; day: string; count: number; repeats?: boolean }): OpenCount => ({ kind, owners: splitOwners(owner), late: day === '', day: day || null, repeats, count });

// ── Planned activities ───────────────────────────────────────────────────────

/** `alias` is a planned activity that begins before `before`. A deal's or a lead's follow-up is on the record, which knows the date. */
function plannedSql(alias: string, before: Date): Prisma.Sql {
    const a = Prisma.raw(`[${alias}]`);
    return Prisma.sql`${a}.[isDeleted] = 0 AND ${a}.[status] = ${PLANNED_STATUS} AND ${a}.[followupType] <> ${NOTE_TYPE} AND ${a}.[origin] <> ${FOLLOW_UP_ORIGIN} AND ${a}.[startAt] < ${before}`;
}

/** The moment after `until`: what begins from then on isn't read. */
const endOf = ({ clock, until }: Pick<Reading, 'clock' | 'until'>): Date => zonedStartOfDay(addDays(until, 1), clock.timeZone);

/** The last day an activity is on. One that ends at midnight was over the day before. */
const lastDayOf = (startAt: Date, endAt: Date | null, timeZone: string): string => zonedDayOf(endAt && endAt > startAt ? new Date(endAt.getTime() - 1) : startAt, timeZone);

/**
 * A later one of a repeating activity is told by an earlier one of its series that is planned as well, whoever has that one:
 * looked up for each of the few activities of the people asked for, and ranked within the series when everybody's are counted.
 */
async function activityItems({ clock, configs, until, assignedTo }: OfPeople): Promise<OpenItem[]> {
    const { day: today, timeZone } = clock;
    const { iconOf } = followupTypes(configs);
    const before = endOf({ clock, until });
    const rows = await prisma.$queryRaw<{ id: string; followupType: string; startAt: Date; endAt: Date | null; allDay: boolean; organizationId: string | null; assignedTo: string; repeats: boolean }[]>(Prisma.sql`
        SELECT [a].[id], [a].[followupType], [a].[startAt], [a].[endAt], [a].[allDay], [a].[organizationId], [a].[assignedTo],
            CAST(CASE WHEN [a].[seriesId] IS NOT NULL AND EXISTS (
                SELECT 1 FROM [dbo].[Activity] AS [e]
                WHERE [e].[seriesId] = [a].[seriesId] AND ${plannedSql('e', before)} AND ([e].[startAt] < [a].[startAt] OR ([e].[startAt] = [a].[startAt] AND [e].[id] < [a].[id]))
            ) THEN 1 ELSE 0 END AS BIT) AS [repeats]
        FROM [dbo].[Activity] AS [a]
        WHERE ${plannedSql('a', before)} AND [a].[assignedTo] IN (${Prisma.join([...assignedTo])})`);
    return rows.map(({ id, followupType, startAt, endAt, allDay, organizationId, assignedTo, repeats }): OpenItem => {
        const day = lastDayOf(startAt, endAt, timeZone);
        const timed = !allDay && zonedDayOf(startAt, timeZone) === day;
        return { ...NOTHING, module: 'activities', id, kind: 'activity', owners: splitOwners(assignedTo), organizationId, day, at: timed ? startAt.toISOString() : null, until: timed && endAt ? endAt.toISOString() : null, late: day < today, type: iconOf(followupType), repeats };
    });
}

async function activityCounts({ clock, until }: Reading): Promise<OpenCount[]> {
    const rows = await prisma.$queryRaw<{ owner: string; repeats: boolean; day: string; count: number }[]>(Prisma.sql`
        SELECT [o].[owner], [o].[repeats], ISNULL(${dayText('o')}, '') AS [day], COUNT(*) AS [count]
        FROM (
            SELECT [w].[owner], [w].[repeats], CASE WHEN [w].[day] >= ${clock.day} THEN [w].[day] END AS [day]
            FROM (
                SELECT [a].[assignedTo] AS [owner], ${activityDay(clock)} AS [day],
                    CAST(CASE WHEN [a].[seriesId] IS NOT NULL AND ROW_NUMBER() OVER (PARTITION BY [a].[seriesId] ORDER BY [a].[startAt], [a].[id]) > 1 THEN 1 ELSE 0 END AS BIT) AS [repeats]
                FROM [dbo].[Activity] AS [a]
                WHERE ${plannedSql('a', endOf({ clock, until }))}
            ) AS [w]
        ) AS [o]
        GROUP BY [o].[owner], [o].[repeats], [o].[day]`);
    return rows.map((row) => counted('activity', row));
}

// ── The next follow-up of every open lead and deal ───────────────────────────

async function followUpItems({ clock: { day: today, timeZone }, configs, until, assignedTo }: OfPeople): Promise<OpenItem[]> {
    const { iconOf } = followupTypes(configs);
    const { closingStatuses } = await loadRatingConfig(prisma);
    const due = { isDeleted: false, nextFollowupDate: { lte: fromDateOnly(until) }, assignedTo: { in: [...assignedTo] } };
    const select = { id: true, nextFollowupDate: true, nextFollowupTime: true, followupType: true, assignedTo: true } as const;
    const [leads, deals] = await Promise.all([
        prisma.lead.findMany({ where: { ...due, status: { notIn: [...closingStatuses] } }, select }),
        prisma.opportunity.findMany({ where: { ...due, salesStage: { notIn: [...CLOSED_SALES_STAGES] } }, select: { ...select, organizationId: true } }),
    ]);
    const itemOf =
        (module: 'leads' | 'opportunities') =>
        ({ id, organizationId = null, nextFollowupDate, nextFollowupTime, followupType, assignedTo }: (typeof leads)[number] & { organizationId?: string | null }): OpenItem => {
            const slot = followUpSlotInstant(nextFollowupDate!, nextFollowupTime, timeZone);
            const day = toDateOnly(nextFollowupDate);
            return { ...NOTHING, module, id, kind: 'followup', owners: splitOwners(assignedTo), organizationId, day, at: slot.allDay ? null : slot.start.toISOString(), late: day < today, type: iconOf(followupType) };
        };
    return [...leads.map(itemOf('leads')), ...deals.map(itemOf('opportunities'))];
}

async function followUpCounts({ clock: { day: today }, until }: Reading): Promise<OpenCount[]> {
    const { closingStatuses } = await loadRatingConfig(prisma);
    const open = (table: 'Lead' | 'Opportunity', stage: 'status' | 'salesStage', closed: readonly string[]) => Prisma.sql`
            SELECT [r].[assignedTo] AS [owner], CASE WHEN [r].[nextFollowupDate] >= ${today} THEN [r].[nextFollowupDate] END AS [day]
            FROM ${Prisma.raw(`[dbo].[${table}]`)} AS [r]
            WHERE [r].[isDeleted] = 0 AND [r].[nextFollowupDate] <= ${until} AND ${Prisma.raw(`[r].[${stage}]`)} NOT IN (${Prisma.join([...closed])})`;
    const rows = await prisma.$queryRaw<{ owner: string; day: string; count: number }[]>(Prisma.sql`
        SELECT [o].[owner], ISNULL(${dayText('o')}, '') AS [day], COUNT(*) AS [count]
        FROM (${open('Lead', 'status', [...closingStatuses])} UNION ALL ${open('Opportunity', 'salesStage', CLOSED_SALES_STAGES)}) AS [o]
        GROUP BY [o].[owner], [o].[day]`);
    return rows.map((row) => counted('followup', row));
}

// ── Open tickets ─────────────────────────────────────────────────────────────

const OPEN_TICKET = { isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } };

async function ticketItems({ clock: { now, timeZone }, assignedTo }: OfPeople): Promise<OpenItem[]> {
    const open = { ...OPEN_TICKET, assignedTo: { in: [...assignedTo] } };
    // The clocks by themselves: as a relation every ticket would be named in a parameter, and SQL Server takes 2,100.
    const [rows, clocks, pausing] = await Promise.all([
        prisma.ticket.findMany({ where: open, select: { id: true, ticketStatus: true, dueDate: true, organizationId: true, assignedTo: true } }),
        prisma.ticketSla.findMany({ where: { ticket: open } }),
        pausingStatuses(),
    ]);
    const clockOf = new Map(clocks.map((sla) => [sla.ticketId, sla]));
    return rows.flatMap(({ id, ticketStatus, dueDate, organizationId, assignedTo }): OpenItem[] => {
        const ticket = { ticketStatus, dueDate, sla: clockOf.get(id) ?? null };
        if (waitsForCustomer(ticket, pausing)) return [];
        const { at, state } = standingOf(ticket, now, timeZone);
        return [{ ...NOTHING, module: 'tickets', id, kind: 'ticket', owners: splitOwners(assignedTo), organizationId, day: zonedDayOf(new Date(at), timeZone), at, late: state === 'late' }];
    });
}

/**
 * The same in SQL, as `standingOf` judges a ticket whose clock runs: it goes by the SLA clock it waits on (the first answer, then
 * the solution), else by its Due Date, a business wall clock, and is late once that moment has passed.
 */
async function ticketCounts({ clock: { now, timeZone } }: Reading): Promise<OpenCount[]> {
    const wallNow = new Date(now.getTime() + utcOffsetMinutes(timeZone, now) * 60_000);
    const [rows, pausing] = await Promise.all([
        prisma.$queryRaw<{ owner: string; status: string; day: string; count: number }[]>(Prisma.sql`
            SELECT [o].[owner], [o].[status], ISNULL(${dayText('o')}, '') AS [day], COUNT(*) AS [count]
            FROM (
                SELECT [t].[assignedTo] AS [owner], [t].[ticketStatus] AS [status],
                    CASE WHEN [c].[dueAt] <= ${now} OR ([c].[dueAt] IS NULL AND [t].[dueDate] <= ${wallNow}) THEN NULL
                         WHEN [c].[dueAt] IS NULL THEN CAST([t].[dueDate] AS DATE)
                         ELSE ${businessDaySql(Prisma.sql`[c].[dueAt]`, timeZone)} END AS [day]
                FROM [dbo].[Ticket] AS [t]
                LEFT JOIN [dbo].[TicketSla] AS [s] ON [s].[ticketId] = [t].[id]
                CROSS APPLY (SELECT CASE WHEN [s].[responseDueAt] IS NOT NULL AND [s].[respondedAt] IS NULL THEN [s].[responseDueAt]
                                         WHEN [s].[resolveDueAt] IS NOT NULL AND [s].[resolvedAt] IS NULL THEN [s].[resolveDueAt] END AS [dueAt]) AS [c]
                WHERE [t].[isDeleted] = 0 AND [t].[ticketStatus] NOT IN (${Prisma.join([...TICKET_CLOSED_STATUSES])}) AND [s].[pausedAt] IS NULL
            ) AS [o]
            GROUP BY [o].[owner], [o].[status], [o].[day]`),
        pausingStatuses(),
    ]);
    // A stopped clock is left out above; a status that stops one is told here, by the rule the tickets themselves go by.
    return rows.filter(({ status }) => !waitsForCustomer({ sla: null, ticketStatus: status }, pausing)).map((row) => counted('ticket', row));
}

// ── The few: renewals, quotations and projects ───────────────────────────────

/** Contracts whose next one has to be quoted. */
async function renewals(clock: Clock, configs: Configs): Promise<OpenItem[]> {
    const { facts } = await everyCustomer(clock, configs);
    return facts.flatMap(({ id: organizationId, contracts }) =>
        contractsPending(contracts, clock.day)
            .filter(({ kind }) => kind === 'renewal')
            .map(({ id, day, late, ownerText }): OpenItem => ({ ...NOTHING, module: 'contracts', id, kind: 'renewal', owners: splitOwners(ownerText), organizationId, day, late, deal: contracts.find((contract) => contract.id === id)!.renewalDeal })),
    );
}

/** Quotations nobody sent yet. */
async function unsent(clock: Clock): Promise<OpenItem[]> {
    const config = await loadQuoteStageConfig(prisma);
    const rows = await prisma.quotation.findMany({
        where: { isDeleted: false, quotationDate: { gte: fromDateOnly(addDays(clock.day, -UNSENT_DAYS)) }, AND: [openQuotations(config, clock.day)] },
        select: { id: true, quoteStage: true, quotationDate: true, organizationId: true, assignedTo: true },
    });
    const sentDay = await sentDays(rows, config, clock);
    return rows.filter((row) => sentDay(row) === null).map(({ id, organizationId, assignedTo }): OpenItem => ({ ...NOTHING, module: 'quotations', id, kind: 'quote', owners: splitOwners(assignedTo), organizationId, day: null }));
}

/** The projects that run, with whom the next step is: the developer, or who tests the version. */
async function projects({ day: today }: Clock): Promise<OpenItem[]> {
    const rows = await prisma.developmentProject.findMany({
        where: { isDeleted: false, status: { notIn: [...DEV_PROJECT_PAUSED_STATUSES] }, comments: { none: { isQuestion: true, answeredAt: null } } },
        select: { id: true, status: true, expectedCloseDate: true, organizationId: true, assignedTo: true, createdBy: true },
    });
    return rows.map(({ id, status, expectedCloseDate, organizationId, assignedTo, createdBy }) => {
        const testing = (DEV_PROJECT_TESTING_STATUSES as readonly string[]).includes(status);
        const day = toDateOnly(expectedCloseDate) || null;
        return { ...NOTHING, module: 'development-projects', id, kind: testing ? 'testing' : 'project', owners: splitOwners(testing ? createdBy : assignedTo), organizationId, day, late: Boolean(day && day < today) };
    });
}

/** Everybody who opens a page looks at one reading: who sees which is told apart afterwards. A write to any record drops it. */
const CACHE_SECONDS = 30;

/** The contracts, quotations and projects that are open work: the ones known today, of everybody, as both readings take them. */
const theFew = (clock: Clock, configs: Configs): Promise<OpenItem[]> =>
    cacheService.getOrSetGuarded(CACHE_KEYS.dashboard(`open-work:few:${clock.day}`), CACHE_SECONDS, async () => (await Promise.all([renewals(clock, configs), unsent(clock), projects(clock)])).flat());

// ── The two readings ─────────────────────────────────────────────────────────

/** The days open work reaches to. */
export const aheadDay = (today: string) => addDays(today, AHEAD_DAYS);

/** Everything open that is due by `until`, or has no date, of everybody: counted. */
export const everyCount = (clock: Clock, configs: Configs, until = aheadDay(clock.day)): Promise<OpenCount[]> =>
    cacheService.getOrSetGuarded(CACHE_KEYS.dashboard(`open-work:counts:${clock.day}:${until}`), CACHE_SECONDS, async () => {
        const reading = { clock, configs, until };
        const [many, few] = await Promise.all([Promise.all([activityCounts(reading), followUpCounts(reading), ticketCounts(reading)]), theFew(clock, configs)]);
        return [...many.flat(), ...few.map(({ kind, owners, late, day, repeats }): OpenCount => ({ kind, owners, late, day: late ? null : day, repeats, count: 1 }))];
    });

/** The same of `names`, thing by thing and by owner (in lower case): the late things first. */
export async function itemsOf(names: readonly string[], clock: Clock, configs: Configs, until = aheadDay(clock.day)): Promise<Map<string, OpenItem[]>> {
    const wanted = [...new Set(names.map(lower))].filter(Boolean).sort();
    if (wanted.length === 0) return new Map();
    const items = await cacheService.getOrSetGuarded(CACHE_KEYS.dashboard(`open-work:of:${clock.day}:${until}:${wanted.join(',')}`), CACHE_SECONDS, async () => {
        const of = { clock, configs, until, assignedTo: await assignedToOf(wanted) };
        const found = await Promise.all([activityItems(of), followUpItems(of), ticketItems(of), theFew(clock, configs)]);
        return found
            .flat()
            .filter(({ owners }) => owners.some((owner) => wanted.includes(owner)))
            .sort((a, b) => byUrgency(a, b) || keyOf(a).localeCompare(keyOf(b)));
    });
    return new Map([...byOwner(items)].filter(([owner]) => wanted.includes(owner)));
}

// ── Pure ─────────────────────────────────────────────────────────────────────

/** By person, in lower case. A shared record is work for each of its owners. */
export function byOwner<T extends Pick<OpenItem, 'owners'>>(things: readonly T[]): Map<string, T[]> {
    return new Map([...Map.groupBy(things.flatMap((thing) => thing.owners.map((owner) => ({ owner, thing }))), ({ owner }) => owner)].map(([owner, theirs]) => [owner, theirs.map(({ thing }) => thing)]));
}

/** How many things: a counted line stands for its count, a thing for itself. */
export const sizeOf = (things: readonly { count?: number }[]): number => things.reduce((sum, { count = 1 }) => sum + count, 0);

/** What of a person's things is open work now: of a repeating activity only the next. */
export function openNow<T extends Pick<OpenItem, 'repeats' | 'day' | 'kind'>>(things: readonly T[], today: string): T[] {
    const last = aheadDay(today);
    return things.filter(({ repeats, day, kind }) => !repeats && (day === null || kind === 'ticket' || day <= last));
}

/** The Sunday of the week `day` is in. */
export const weekEnd = (day: string): string => addDays(day, (7 - new Date(`${day}T00:00:00Z`).getUTCDay()) % 7);

export function countsOf(things: readonly (Pick<OpenItem, 'late' | 'day'> & { count?: number })[], today: string): WorkCounts {
    const sunday = weekEnd(today);
    const count = (test: (thing: Pick<OpenItem, 'late' | 'day'>) => boolean) => sizeOf(things.filter(test));
    return { all: sizeOf(things), late: count(({ late }) => late), today: count(({ late, day }) => !late && day === today), week: count(({ late, day }) => !late && day !== null && day >= today && day <= sunday) };
}

/** Whether somebody else can do it at all: it has one owner, and isn't a version its creator has to test. */
export const passesOn = ({ owners, kind }: Pick<OpenItem, 'owners' | 'kind'>): boolean => owners.length === 1 && kind !== 'testing';

/** What falls due while somebody is away: on those days, and once they have begun also what is late. */
export const dueWithin = <T extends Pick<OpenItem, 'late' | 'day'>>(things: readonly T[], { from, to }: { from: string; to: string }, today: string): T[] =>
    things.filter(({ late, day }) => (late ? from <= today : day !== null && day >= from && day <= to));
