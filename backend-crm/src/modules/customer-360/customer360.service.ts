import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { toDateOnly } from '../../utils/mappers.js';
import { zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { loadConfigs, periodDays } from '../dashboards/screens/screen.context.js';
import { loadPeople } from '../dashboards/screens/screen.people.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { organizationTallySerials, splitSerials } from '../opportunities/opportunity.tallySerials.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { remindersOf } from '../pulse/pulse.remind.js';
import { canAccessRecord, canDo } from '../shared/accessControl.js';
import { contractDto, contractNumbers, loadContracts } from './customer360.contracts.js';
import { findPending, openTickets, oursDto, theirsDto } from './customer360.pending.js';
import { contactsOf, findContacts } from './customer360.people.js';
import { isPartial, ofCustomer, openCustomer, opens, recordsOf, type Customer } from './customer360.scope.js';
import { lastTalks, talkOf } from './customer360.talk.js';
import { FIRST_ITEMS, loadTimeline, MOST_ITEMS } from './customer360.timeline.js';
import { TIMELINE_KINDS, type Contract360, type Customer360Dto, type Numbers360, type Serial360, type Timeline360Dto } from './customer360.types.js';

/**
 * Customer 360 (epic CRM-716): everything about one customer on the 360 tab of the organization. The organization opens it as it
 * opens its page. Each part is of the records the viewer may open (customer360.scope.ts); what is a fact about the customer
 * whoever looks (the last talk, whether a contract was renewed or quoted, its visits) is judged by all of them.
 */

/** Deals won ever and in the company's year, and the ones still open. */
async function money(customer: Customer): Promise<Pick<Numbers360, 'business' | 'deals'>> {
    if (!opens(customer, 'opportunities')) return { business: null, deals: null };
    const where = recordsOf(customer, 'opportunities');
    const won = { ...where, salesStage: CLOSED_WON_STAGE };
    const year = (await periodDays({ preset: 'this_year' }, customer.clock))!;
    const sum = { _sum: { grandTotal: true }, _count: { _all: true } } as const;
    const [all, lately, open] = await Promise.all([
        prisma.opportunity.aggregate({ where: won, ...sum }),
        prisma.opportunity.aggregate({ where: { ...won, closedWonAt: { gte: zonedStartOfDay(year.from, customer.clock.timeZone) } }, ...sum }),
        prisma.opportunity.aggregate({ where: { ...where, salesStage: { notIn: [...CLOSED_SALES_STAGES] } }, ...sum }),
    ]);
    const amount = ({ _sum }: typeof all) => Number(_sum.grandTotal ?? 0);
    return { business: { total: amount(all), thisYear: amount(lately), orders: all._count._all }, deals: { count: open._count._all, amount: amount(open) } };
}

/** The day they became a customer, by all of their deals and contracts: what was imported may be older than its organization. */
async function customerSince(customer: Customer): Promise<string | null> {
    const [won, contract] = await Promise.all([
        prisma.opportunity.aggregate({ where: { ...ofCustomer(customer), salesStage: CLOSED_WON_STAGE }, _min: { closedWonAt: true } }),
        prisma.contract.aggregate({ where: ofCustomer(customer), _min: { startDate: true } }),
    ]);
    const { closedWonAt } = won._min;
    const days = [closedWonAt && zonedDayOf(closedWonAt, customer.clock.timeZone), toDateOnly(contract._min.startDate)].filter((day): day is string => Boolean(day && day <= customer.clock.day));
    return days.sort()[0] ?? null;
}

/** The customer's Tally serials, each with the contracts on it and how many projects were made for it. */
async function serials(customer: Customer, contracts: readonly Contract360[]): Promise<Serial360[] | null> {
    if (!opens(customer, 'opportunities') && !opens(customer, 'contracts')) return null;
    const customized = opens(customer, 'development-projects');
    const [found, projects] = await Promise.all([
        organizationTallySerials(customer.id),
        customized ? prisma.developmentProject.findMany({ where: { ...recordsOf(customer, 'development-projects'), tallySerialNo: { not: null } }, select: { tallySerialNo: true } }) : [],
    ]);
    const customizations = projects.flatMap(({ tallySerialNo }) => splitSerials(tallySerialNo));
    return found.map(({ serialNo, productName }) => ({
        serialNo,
        product: productName || null,
        contracts: contracts.filter(({ serial, state }) => state !== 'upcoming' && splitSerials(serial).includes(serialNo)).map(({ id, title, to, warn }) => ({ id, title, to, warn })),
        customizations: customized ? customizations.filter((one) => one === serialNo).length : null,
    }));
}

/** GET /api/customer-360/:organizationId. */
export async function customer360(organizationId: string, user: AuthUser, now = new Date()): Promise<Customer360Dto> {
    const customer = await openCustomer(organizationId, user, now);
    const configs = await loadConfigs();
    const [judged, tickets, talks, contacts, amounts] = await Promise.all([loadContracts(customer, configs), openTickets(customer), lastTalks(customer, configs), findContacts(customer), money(customer)]);
    const mine = judged.filter((contract) => canAccessRecord(user, contract, 'contracts'));
    const pricesShown = opens(customer, 'opportunities');
    const contracts = mine.map((contract) => contractDto(contract, pricesShown));
    const [pending, held, since] = await Promise.all([findPending(customer, configs, mine, tickets), serials(customer, contracts), customerSince(customer)]);
    const [people, reminded] = await Promise.all([
        loadPeople([customer.assignedTo, ...pending.ours.map(({ ownerText }) => ownerText), talks.last?.owner, ...[...talks.byContact.values()].map(({ owner }) => owner)], customer.clock.day),
        remindersOf(pending.ours, now),
    ]);
    const known = contacts && contactsOf(contacts, talks.byContact, people, customer);
    return {
        asOf: now.toISOString(),
        day: customer.clock.day,
        since,
        owner: people.ownerOf(customer.assignedTo),
        partial: isPartial(customer),
        numbers: {
            ...amounts,
            contracts: opens(customer, 'contracts') ? contractNumbers(contracts, pricesShown) : null,
            tickets: tickets ? { open: tickets.ours.length + tickets.theirs.length, late: tickets.ours.filter(({ late }) => late).length } : null,
            talk: talkOf(talks.last, people, customer.clock),
        },
        pending: { ours: pending.ours.map((found) => oursDto(found, customer, people, reminded)), theirs: pending.theirs.map((found) => theirsDto(found, customer, known ?? [])) },
        contracts: opens(customer, 'contracts') ? contracts : null,
        serials: held,
        people: known,
        can: { addContact: canDo(user, 'contacts', 'create'), addDeal: canDo(user, 'opportunities', 'create'), plan: canDo(user, 'activities', 'create') },
    };
}

const timelineSchema = z.object({
    kind: z.enum(TIMELINE_KINDS).nullish(),
    offset: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(MOST_ITEMS).default(FIRST_ITEMS),
});

/** GET /api/customer-360/:organizationId/timeline. */
export async function customerTimeline(organizationId: string, query: unknown, user: AuthUser, now = new Date()): Promise<Timeline360Dto> {
    const { kind = null, offset, limit } = timelineSchema.parse(query ?? {});
    const customer = await openCustomer(organizationId, user, now);
    const [configs, tickets] = await Promise.all([loadConfigs(), openTickets(customer)]);
    const late = (tickets?.ours ?? []).filter((ticket) => ticket.late);
    return loadTimeline(customer, configs, late, { kind, offset, limit });
}
