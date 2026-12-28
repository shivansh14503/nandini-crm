import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { toDateOnly } from '../../utils/mappers.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { FOLLOW_UP_ORIGIN } from '../activities/activity.access.js';
import { followUpSlotInstant } from '../activities/activity.calendar.js';
import { NOTE_TYPE, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import type { Clock, Configs } from '../dashboards/screens/screen.context.js';
import type { People } from '../dashboards/screens/screen.people.js';
import { rupeesOf } from '../dashboards/screens/screen.rows.js';
import { standingOf, type TicketTimes } from '../dashboards/screens/screen.tickets.js';
import { DEV_PROJECT_PAUSED_STATUSES, DEV_PROJECT_TESTING_STATUSES } from '../development-projects/devProject.constants.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { closedQuoteStages, loadQuoteStageConfig, startingQuoteStage, type QuoteStageConfig } from '../quotations/quotation.stageRules.js';
import { canDo } from '../shared/accessControl.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';
import { canEditRecord, type EditableRow } from '../shared/recordEditAccess.js';
import { activeSlaPolicies } from '../sla/sla.policies.js';
import { TICKET_CLOSED_STATUSES, TICKET_WAITING_STATUS } from '../tickets/ticket.validator.js';
import type { DealOffer, JudgedContract } from './customer360.contracts.js';
import { dealTitle, NAMING_LINES, NAMING_REQUIREMENT, projectTitle } from './customer360.names.js';
import { activitiesOf, followupTypes, opens, recordsOf, ticketsOf, type Customer } from './customer360.scope.js';
import type { Contact360, Ours360, Theirs360 } from './customer360.types.js';

/**
 * What is pending on both sides of a customer: what we have to do for them, and what they have to do before we can go on. Each
 * thing stands on one side only: a ticket or a project that waits for the customer isn't ours to do meanwhile.
 */

/** What is due later than this isn't pending yet. */
const AHEAD_DAYS = 30;
/** A quotation is chased this long after its Valid Until, and one that wasn't sent this long after it was made. */
const CHASED_DAYS = 30;
const UNSENT_DAYS = 90;
/** Agreed visits are asked for once this few days of the contract are left, or as soon as one is behind an even spread. */
const VISITS_CLOSE_DAYS = 60;

/** Something of ours as found, its owner as stored. `deal`: what a renewal can be quoted from. */
export type FoundOurs = Omit<Ours360, 'owner' | 'action' | 'opportunityId' | 'remindedAt'> & { ownerText: string; deal: Pick<DealOffer, 'id' | 'assignedTo' | 'createdBy'> | null };
/** Something of theirs as found. `record`: whose the record is, for whether the viewer may email from it; null when nobody can. */
export type FoundTheirs = Omit<Theirs360, 'email'> & { record: EditableRow | null };

const NOTHING = { title: null, count: null, amount: null, type: null, contact: null, day: null, at: null, late: false, deal: null } as const;

/** The late things first, the longest late on top; then by when they are due, those without a date last (pure). */
export const byUrgency = (a: Pick<Ours360, 'late' | 'day' | 'at'>, b: Pick<Ours360, 'late' | 'day' | 'at'>): number =>
    Number(b.late) - Number(a.late) || (a.day ?? '9999').localeCompare(b.day ?? '9999') || (a.at ?? '9999').localeCompare(b.at ?? '9999');

/** The renewals to quote and the visits to make (pure). */
export function contractsPending(contracts: readonly JudgedContract[], today: string): FoundOurs[] {
    return contracts.flatMap((contract): FoundOurs[] => {
        const { id, title, assignedTo: ownerText, quoteBy, renewalDeal: deal, visits, visitsLeft, from, to, through, daysLeft } = contract;
        const base = { ...NOTHING, module: 'contracts' as const, id, title, ownerText };
        const quote: FoundOurs[] = quoteBy && quoteBy <= addDays(today, AHEAD_DAYS) ? [{ ...base, kind: 'renewal', day: quoteBy, late: quoteBy < today, deal }] : [];
        const behind = visits && from && to ? visits.agreed * (through ?? 0) - (visits.agreed - visitsLeft) >= 1 : false;
        const visit: FoundOurs[] = visitsLeft > 0 && (behind || (daysLeft !== null && daysLeft <= VISITS_CLOSE_DAYS)) ? [{ ...base, kind: 'visits', count: visitsLeft, day: to }] : [];
        return [...quote, ...visit];
    });
}

/** What is read of an open ticket. */
const TICKET = { id: true, ticketSubject: true, problemReported: true, ticketStatus: true, dueDate: true, sla: true, contact: true, contactId: true, assignedTo: true, createdBy: true, teamId: true, updatedAt: true } as const satisfies Prisma.TicketSelect;
type OpenTicket = Prisma.TicketGetPayload<{ select: typeof TICKET }>;

const lower = (value: string) => value.trim().toLowerCase();

/** Whether a ticket waits for the customer (pure): its SLA clock is stopped, or its status is one that stops a clock (`pausing`). */
export const waitsForCustomer = ({ sla, ticketStatus }: { sla: Pick<NonNullable<TicketTimes['sla']>, 'pausedAt'> | null; ticketStatus: string }, pausing: ReadonlySet<string>): boolean => Boolean(sla?.pausedAt) || pausing.has(lower(ticketStatus));

/** The things of one module, each on the side it waits on. */
export interface BothSides {
    ours: FoundOurs[];
    theirs: FoundTheirs[];
}

/** The statuses that say a ticket waits for the customer, in lower case: the built-in one, and those the SLA policies stop their clock in. */
export const pausingStatuses = async (): Promise<Set<string>> => new Set([TICKET_WAITING_STATUS, ...(await activeSlaPolicies(prisma)).flatMap(({ pauseStatuses }) => pauseStatuses)].map(lower));

/** The open tickets, each on the side it waits on. */
export async function openTickets(customer: Customer): Promise<BothSides | null> {
    if (!opens(customer, 'tickets')) return null;
    const { now, timeZone } = customer.clock;
    const [rows, pausing] = await Promise.all([prisma.ticket.findMany({ where: { ...ticketsOf(customer), ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } }, select: TICKET }), pausingStatuses()]);
    const title = ({ ticketSubject, problemReported }: OpenTicket) => ticketSubject?.trim() || problemReported.trim() || null;
    const waiting = rows.filter((row) => waitsForCustomer(row, pausing));
    return {
        ours: rows
            .filter((row) => !waiting.includes(row))
            .map((row) => {
                const { at, state } = standingOf(row, now, timeZone);
                return { ...NOTHING, module: 'tickets', id: row.id, kind: 'ticket', title: title(row), day: zonedDayOf(new Date(at), timeZone), at, late: state === 'late', ownerText: row.assignedTo };
            }),
        theirs: waiting.map((row) => ({
            module: 'tickets',
            id: row.id,
            kind: 'ticket',
            title: title(row),
            count: null,
            amount: null,
            contact: { id: row.contactId, name: row.contact },
            since: zonedDayOf(row.sla?.pausedAt ?? row.updatedAt, timeZone),
            record: row,
        })),
    };
}

/** The last day an activity is on. One that ends at midnight was over the day before. */
const lastDayOf = ({ startAt, endAt }: { startAt: Date; endAt: Date | null }, timeZone: string): string => zonedDayOf(endAt && endAt > startAt ? new Date(endAt.getTime() - 1) : startAt, timeZone);

/** Planned activities, of a repeating one the next; and the follow-ups of open deals. */
async function followUps(customer: Customer, configs: Configs): Promise<FoundOurs[]> {
    const { day: today, timeZone } = customer.clock;
    const until = addDays(today, AHEAD_DAYS);
    const { iconOf } = followupTypes(configs);
    const [activities, deals] = await Promise.all([
        opens(customer, 'activities')
            ? prisma.activity.findMany({
                  // A deal's follow-up is on the deal, which knows the date.
                  where: { AND: [activitiesOf(customer), { status: PLANNED_STATUS, followupType: { not: NOTE_TYPE }, origin: { not: FOLLOW_UP_ORIGIN }, startAt: { lt: zonedStartOfDay(addDays(until, 1), timeZone) } }] },
                  select: { id: true, subject: true, followupType: true, startAt: true, endAt: true, allDay: true, seriesId: true, contact: true, assignedTo: true },
                  orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
              })
            : [],
        opens(customer, 'opportunities')
            ? prisma.opportunity.findMany({
                  where: { ...recordsOf(customer, 'opportunities'), salesStage: { notIn: [...CLOSED_SALES_STAGES] }, nextFollowupDate: { lte: new Date(`${until}T00:00:00Z`) } },
                  select: { id: true, nextFollowupDate: true, nextFollowupTime: true, followupType: true, contact: true, assignedTo: true, productCategoryJson: true, lineItems: NAMING_LINES },
              })
            : [],
    ]);
    const seen = new Set<string>();
    const next = activities.filter(({ seriesId }) => !seriesId || (!seen.has(seriesId) && seen.add(seriesId)));
    return [
        ...next.flatMap((row): FoundOurs[] => {
            if (!row.startAt) return [];
            const day = lastDayOf({ startAt: row.startAt, endAt: row.endAt }, timeZone);
            const at = row.allDay || zonedDayOf(row.startAt, timeZone) !== day ? null : row.startAt.toISOString();
            return [{ ...NOTHING, module: 'activities', id: row.id, kind: 'activity', title: row.subject, type: iconOf(row.followupType), contact: row.contact, day, at, late: day < today, ownerText: row.assignedTo }];
        }),
        ...deals.map((row): FoundOurs => {
            const slot = followUpSlotInstant(row.nextFollowupDate!, row.nextFollowupTime, timeZone);
            const day = toDateOnly(row.nextFollowupDate);
            return {
                ...NOTHING,
                module: 'opportunities',
                id: row.id,
                kind: 'followup',
                title: dealTitle(row),
                type: iconOf(row.followupType),
                contact: row.contact,
                day,
                at: slot.allDay ? null : slot.start.toISOString(),
                late: day < today,
                ownerText: row.assignedTo,
            };
        }),
    ];
}

/** The projects that run: with whom the next step is, or with the customer while they have questions to answer. */
async function projects(customer: Customer): Promise<BothSides> {
    if (!opens(customer, 'development-projects')) return { ours: [], theirs: [] };
    const { day: today, timeZone } = customer.clock;
    const rows = await prisma.developmentProject.findMany({
        where: { ...recordsOf(customer, 'development-projects'), status: { notIn: [...DEV_PROJECT_PAUSED_STATUSES] } },
        select: {
            id: true,
            status: true,
            expectedCloseDate: true,
            contact: true,
            contactId: true,
            assignedTo: true,
            createdBy: true,
            requirements: NAMING_REQUIREMENT,
            comments: { where: { isQuestion: true, answeredAt: null }, select: { createdAt: true }, orderBy: { createdAt: 'asc' } },
        },
    });
    const asked = rows.filter(({ comments }) => comments.length > 0);
    return {
        ours: rows
            .filter((row) => !asked.includes(row))
            .map((row) => {
                const testing = (DEV_PROJECT_TESTING_STATUSES as readonly string[]).includes(row.status);
                const day = toDateOnly(row.expectedCloseDate) || null;
                return { ...NOTHING, module: 'development-projects', id: row.id, kind: testing ? 'testing' : 'project', title: projectTitle(row), day, late: Boolean(day && day < today), ownerText: testing ? row.createdBy : row.assignedTo };
            }),
        theirs: asked.map((row) => ({
            module: 'development-projects',
            id: row.id,
            kind: 'answers',
            title: projectTitle(row),
            count: row.comments.length,
            amount: null,
            contact: { id: row.contactId, name: row.contact },
            since: zonedDayOf(row.comments[0].createdAt, timeZone),
            // An email isn't written from a project.
            record: null,
        })),
    };
}

/** Quotations that can still be answered: neither decided nor on hold, valid until lately, and their deal still open. */
export const openQuotations = (config: QuoteStageConfig, today: string): Prisma.QuotationWhereInput => {
    const onHold = config.byRule.get('on_hold');
    return {
        quoteStage: { notIn: [...closedQuoteStages(config), ...(onHold ? [onHold] : [])] },
        validUntil: { gte: new Date(`${addDays(today, -CHASED_DAYS)}T00:00:00Z`) },
        OR: [{ opportunityId: null }, { opportunityRecord: { salesStage: { notIn: [...CLOSED_SALES_STAGES] } } }],
    };
};

type QuotationSent = Pick<Prisma.QuotationGetPayload<object>, 'id' | 'quoteStage' | 'quotationDate'>;

/**
 * Since which business day the customer has a quotation; null for one that wasn't sent. It counts as sent once it was emailed from
 * the CRM, or left its first stage: then it goes by its Quotation Date.
 */
export async function sentDays(rows: readonly QuotationSent[], config: QuoteStageConfig, { timeZone }: Pick<Clock, 'timeZone'>): Promise<(row: QuotationSent) => string | null> {
    const emails = rows.length
        ? await prisma.$queryRaw<{ id: string; at: Date }[]>(Prisma.sql`
            SELECT [e].[recordId] AS [id], MAX([e].[createdAt]) AS [at] FROM [dbo].[RecordEmail] AS [e]
            WHERE [e].[module] = 'quotations' AND ${inJsonList(Prisma.sql`[e].[recordId]`, rows.map(({ id }) => id))} GROUP BY [e].[recordId]`)
        : [];
    const emailed = new Map(emails.map(({ id, at }) => [id, zonedDayOf(at, timeZone)]));
    const first = lower(startingQuoteStage(config));
    return ({ id, quoteStage, quotationDate }) => emailed.get(id) ?? (lower(quoteStage) === first ? null : toDateOnly(quotationDate));
}

/** The quotations that weren't sent, and those the customer has to answer. */
async function quotations(customer: Customer): Promise<BothSides> {
    if (!opens(customer, 'quotations')) return { ours: [], theirs: [] };
    const { day: today } = customer.clock;
    const config = await loadQuoteStageConfig(prisma);
    const rows = await prisma.quotation.findMany({
        where: { AND: [recordsOf(customer, 'quotations'), openQuotations(config, today)] },
        select: {
            id: true,
            quoteStage: true,
            quotationDate: true,
            grandTotal: true,
            currency: true,
            exchangeRate: true,
            contact: true,
            contactId: true,
            assignedTo: true,
            createdBy: true,
            productCategoryJson: true,
            lineItems: NAMING_LINES,
        },
    });
    const sentDay = await sentDays(rows, config, customer.clock);
    const about = (row: (typeof rows)[number]) => ({ module: 'quotations' as const, id: row.id, kind: 'quote' as const, title: dealTitle(row), amount: rupeesOf(row.grandTotal, row.currency, row.exchangeRate) });
    return {
        ours: rows.filter((row) => sentDay(row) === null && toDateOnly(row.quotationDate) >= addDays(today, -UNSENT_DAYS)).map((row) => ({ ...NOTHING, ...about(row), ownerText: row.assignedTo })),
        theirs: rows.flatMap((row) => {
            const since = sentDay(row);
            return since === null ? [] : [{ ...about(row), count: null, contact: { id: row.contactId, name: row.contact }, since, record: row }];
        }),
    };
}

/** Everything pending, found within what the viewer may open. `contracts` and `tickets` are read already. */
export async function findPending(customer: Customer, configs: Configs, contracts: readonly JudgedContract[], tickets: BothSides | null): Promise<{ ours: FoundOurs[]; theirs: FoundTheirs[] }> {
    const [followed, built, quoted] = await Promise.all([followUps(customer, configs), projects(customer), quotations(customer)]);
    return {
        ours: [...contractsPending(contracts, customer.clock.day), ...(tickets?.ours ?? []), ...followed, ...built.ours, ...quoted.ours].sort(byUrgency),
        theirs: [...quoted.theirs, ...built.theirs, ...(tickets?.theirs ?? [])].sort((a, b) => a.since.localeCompare(b.since)),
    };
}

/** Whether something is the viewer's own to do: it is theirs, or nobody's. */
export const isOwn = (username: string, ownerText: string): boolean => {
    const owners = splitOwners(ownerText);
    return owners.length === 0 || owners.some((name) => lower(name) === lower(username));
};

/** What the button of a row does for the viewer (pure but for their role). A quotation is made from a deal: the open one they may edit, or a new one. */
export function actionOf({ user }: Pick<Customer, 'user'>, { kind, ownerText, deal }: Pick<FoundOurs, 'kind' | 'ownerText' | 'deal'>): Ours360['action'] {
    if (kind === 'renewal' && canDo(user, 'quotations', 'create') && (deal ? canEditRecord(user, 'opportunities', deal) : canDo(user, 'opportunities', 'create'))) return 'quote';
    if (kind === 'visits' && canDo(user, 'activities', 'create')) return 'plan';
    return isOwn(user.username, ownerText) ? 'open' : 'remind';
}

export const oursDto = (found: FoundOurs, customer: Pick<Customer, 'user'>, people: Pick<People, 'ownerOf'>, reminded: ReadonlyMap<string, Date>): Ours360 => {
    const { ownerText, deal, ...row } = found;
    const action = actionOf(customer, found);
    return { ...row, action, opportunityId: action === 'quote' && deal ? deal.id : null, owner: people.ownerOf(ownerText), remindedAt: action === 'remind' ? (reminded.get(`${row.module}:${row.id}`)?.toISOString() ?? null) : null };
};

/** An email about it is written from its own record, or else from the contact it is with: whichever the viewer may write from. */
export const theirsDto = ({ record, ...row }: FoundTheirs, { user }: Pick<Customer, 'user'>, people: readonly Pick<Contact360, 'id' | 'canEmail'>[]): Theirs360 => {
    if (record && (row.module === 'tickets' || row.module === 'quotations') && canEditRecord(user, row.module, record)) return { ...row, email: { module: row.module, id: row.id } };
    const contact = people.find(({ id, canEmail }) => canEmail && id === row.contact?.id);
    return { ...row, email: contact ? { module: 'contacts', id: contact.id } : null };
};
