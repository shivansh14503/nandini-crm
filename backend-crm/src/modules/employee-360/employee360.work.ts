import { prisma } from '../../config/prisma.js';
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
import type { Clock, Configs } from '../dashboards/screens/screen.context.js';
import { standingOf } from '../dashboards/screens/screen.tickets.js';
import { DEV_PROJECT_PAUSED_STATUSES, DEV_PROJECT_TESTING_STATUSES } from '../development-projects/devProject.constants.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { loadQuoteStageConfig } from '../quotations/quotation.stageRules.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import type { WorkCounts, WorkKind, WorkModule } from './employee360.types.js';

/**
 * What everybody has to do (CRM-745): the same things a customer's 360 says we owe (customer360.pending.ts), of all records,
 * by whom they wait on. Something is open work once it is late or due within `AHEAD_DAYS`, or when it has no date; a ticket or a
 * project that waits for the customer isn't anybody's meanwhile.
 *
 * It is counted for the person, not for who looks: names of records are added afterwards, for who may open them
 * (employee360.names.ts).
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

const NOTHING = { at: null, until: null, late: false, type: null, repeats: false, deal: null } as const;
const keyOf = ({ module, id, kind }: Pick<OpenItem, 'module' | 'id' | 'kind'>) => `${module}:${id}:${kind}`;

/** The last day an activity is on. One that ends at midnight was over the day before. */
const lastDayOf = (startAt: Date, endAt: Date | null, timeZone: string): string => zonedDayOf(endAt && endAt > startAt ? new Date(endAt.getTime() - 1) : startAt, timeZone);

/** Planned activities. A deal's or a lead's follow-up is on the record, which knows the date. */
async function activities({ day: today, timeZone }: Clock, configs: Configs, until: string): Promise<OpenItem[]> {
    const { iconOf } = followupTypes(configs);
    const rows = await prisma.activity.findMany({
        where: { isDeleted: false, status: PLANNED_STATUS, followupType: { not: NOTE_TYPE }, origin: { not: FOLLOW_UP_ORIGIN }, startAt: { lt: zonedStartOfDay(addDays(until, 1), timeZone) } },
        select: { id: true, followupType: true, startAt: true, endAt: true, allDay: true, seriesId: true, organizationId: true, assignedTo: true },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    const seen = new Set<string>();
    return rows.flatMap(({ id, followupType, startAt, endAt, allDay, seriesId, organizationId, assignedTo }): OpenItem[] => {
        if (!startAt) return [];
        const repeats = seriesId !== null && seen.has(seriesId);
        if (seriesId) seen.add(seriesId);
        const day = lastDayOf(startAt, endAt, timeZone);
        const timed = !allDay && zonedDayOf(startAt, timeZone) === day;
        return [{ ...NOTHING, module: 'activities', id, kind: 'activity', owners: splitOwners(assignedTo), organizationId, day, at: timed ? startAt.toISOString() : null, until: timed && endAt ? endAt.toISOString() : null, late: day < today, type: iconOf(followupType), repeats }];
    });
}

/** The next follow-up of every open lead and deal. */
async function followUps({ day: today, timeZone }: Clock, configs: Configs, until: string): Promise<OpenItem[]> {
    const { iconOf } = followupTypes(configs);
    const { closingStatuses } = await loadRatingConfig(prisma);
    const due = { isDeleted: false, nextFollowupDate: { lte: fromDateOnly(until) } };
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

async function tickets({ now, timeZone }: Clock): Promise<OpenItem[]> {
    const open = { isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } };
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

/** The days open work reaches to. */
export const aheadDay = (today: string) => addDays(today, AHEAD_DAYS);

/** Everybody who opens a page looks at one reading: it is of all people, and who sees which is told apart afterwards. A write to any record drops it. */
const CACHE_SECONDS = 30;

/** Everything open that is due by `until`, or has no date: the late things first. Contracts and projects are the ones known today. */
export const everyItem = (clock: Clock, configs: Configs, until = aheadDay(clock.day)): Promise<OpenItem[]> =>
    cacheService.getOrSetGuarded(CACHE_KEYS.dashboard(`open-work:${clock.day}:${until}`), CACHE_SECONDS, async () => {
        const found = await Promise.all([activities(clock, configs, until), followUps(clock, configs, until), tickets(clock), renewals(clock, configs), unsent(clock), projects(clock)]);
        return found.flat().sort((a, b) => byUrgency(a, b) || keyOf(a).localeCompare(keyOf(b)));
    });

// ── Pure ─────────────────────────────────────────────────────────────────────

/** By person, in lower case. A shared record is work for each of its owners. */
export function itemsByOwner(items: readonly OpenItem[]): Map<string, OpenItem[]> {
    return new Map([...Map.groupBy(items.flatMap((item) => item.owners.map((owner) => ({ owner, item }))), ({ owner }) => owner)].map(([owner, theirs]) => [owner, theirs.map(({ item }) => item)]));
}

/** What of a person's things is open work now: of a repeating activity only the next. */
export const openNow = (items: readonly OpenItem[], today: string): OpenItem[] => items.filter(({ repeats, day, kind }) => !repeats && (day === null || kind === 'ticket' || day <= aheadDay(today)));

/** The Sunday of the week `day` is in. */
export const weekEnd = (day: string): string => addDays(day, (7 - new Date(`${day}T00:00:00Z`).getUTCDay()) % 7);

export function countsOf(items: readonly Pick<OpenItem, 'late' | 'day'>[], today: string): WorkCounts {
    const sunday = weekEnd(today);
    const count = (test: (item: Pick<OpenItem, 'late' | 'day'>) => boolean) => items.filter(test).length;
    return { all: items.length, late: count(({ late }) => late), today: count(({ late, day }) => !late && day === today), week: count(({ late, day }) => !late && day !== null && day >= today && day <= sunday) };
}

/** Whether somebody else can do it at all: it has one owner, and isn't a version its creator has to test. */
export const passesOn = ({ owners, kind }: Pick<OpenItem, 'owners' | 'kind'>): boolean => owners.length === 1 && kind !== 'testing';

/** What falls due while somebody is away: on those days, and once they have begun also what is late. */
export const dueWithin = (items: readonly OpenItem[], { from, to }: { from: string; to: string }, today: string): OpenItem[] =>
    items.filter(({ late, day }) => (late ? from <= today : day !== null && day >= from && day <= to));
