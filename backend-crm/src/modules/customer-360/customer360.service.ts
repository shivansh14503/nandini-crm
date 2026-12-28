import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { financialYearStartMonth } from '../company-settings/companySettings.service.js';
import { loadConfigs } from '../dashboards/screens/screen.context.js';
import { loadPeople } from '../dashboards/screens/screen.people.js';
import { organizationTallySerials, splitSerials } from '../opportunities/opportunity.tallySerials.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { remindersOf } from '../pulse/pulse.remind.js';
import { canAccessRecord, canDo } from '../shared/accessControl.js';
import { contractDto, contractNumbers } from './customer360.contracts.js';
import { loadFacts, type CustomerFacts } from './customer360.facts.js';
import { healthOf, reasonDto } from './customer360.health.js';
import { lastMonth } from './customer360.history.js';
import { loadNotBought } from './customer360.notBought.js';
import { findPending, openTickets, oursDto, theirsDto } from './customer360.pending.js';
import { contactsOf, findContacts } from './customer360.people.js';
import { isPartial, openCustomer, opens, recordsOf, type Customer } from './customer360.scope.js';
import { lastTalks, talkOf } from './customer360.talk.js';
import { FIRST_ITEMS, loadTimeline, MOST_ITEMS } from './customer360.timeline.js';
import { TIMELINE_KINDS, type Contract360, type Customer360Dto, type Health360, type Numbers360, type Serial360, type Timeline360Dto } from './customer360.types.js';
import { loadYears, sumOf, wonDeals, yearStarts, type WonDeal } from './customer360.years.js';

/**
 * Customer 360 (epic CRM-716): everything about one customer on the 360 tab of the organization. The organization opens it as it
 * opens its page. Each part is of the records the viewer may open (customer360.scope.ts); what is a fact about the customer
 * whoever looks (the last talk, whether a contract was renewed or quoted, its visits) is judged by all of them.
 */

/** The deals still open. */
async function openDeals(customer: Customer): Promise<Numbers360['deals']> {
    if (!opens(customer, 'opportunities')) return null;
    const { _sum, _count } = await prisma.opportunity.aggregate({
        where: { ...recordsOf(customer, 'opportunities'), salesStage: { notIn: [...CLOSED_SALES_STAGES] } },
        _sum: { grandTotal: true },
        _count: { _all: true },
    });
    return { count: _count._all, amount: Number(_sum.grandTotal ?? 0) };
}

/** Deals won ever, and since the company's year began on `from`. */
const businessOf = (won: readonly WonDeal[], from: string): Numbers360['business'] => ({ total: sumOf(won), thisYear: sumOf(won.filter(({ day }) => day !== null && day >= from)), orders: won.length });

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

/** The verdict, with what it was last month. */
async function healthDto(facts: CustomerFacts, { user, clock }: Customer): Promise<Health360 | null> {
    const health = healthOf(facts, clock.day);
    return health && { level: health.level, reasons: health.reasons.map((reason) => reasonDto(reason, user)), was: await lastMonth(facts.id, health.level, clock.day) };
}

/** GET /api/customer-360/:organizationId. */
export async function customer360(organizationId: string, user: AuthUser, now = new Date()): Promise<Customer360Dto> {
    const customer = await openCustomer(organizationId, user, now);
    const [configs, startMonth] = await Promise.all([loadConfigs(), financialYearStartMonth()]);
    const starts = yearStarts(customer.clock.day, startMonth);
    const [[facts], tickets, talks, contacts, won, deals] = await Promise.all([loadFacts(customer.clock, configs, organizationId), openTickets(customer), lastTalks(customer, configs), findContacts(customer), wonDeals(customer), openDeals(customer)]);
    // Deleted since it was opened.
    if (!facts) throw HttpError.notFound('Organization not found');
    const mine = facts.contracts.filter((contract) => canAccessRecord(user, contract, 'contracts'));
    const pricesShown = opens(customer, 'opportunities');
    const contracts = mine.map((contract) => contractDto(contract, pricesShown));
    const [pending, held, health, years, notBought] = await Promise.all([
        findPending(customer, configs, mine, tickets),
        serials(customer, contracts),
        healthDto(facts, customer),
        loadYears(customer, starts, won),
        loadNotBought(customer, configs),
    ]);
    const [people, reminded] = await Promise.all([
        loadPeople([customer.assignedTo, ...pending.ours.map(({ ownerText }) => ownerText), talks.last?.owner, ...[...talks.byContact.values()].map(({ owner }) => owner)], customer.clock.day),
        remindersOf(pending.ours, now),
    ]);
    const known = contacts && contactsOf(contacts, talks.byContact, people, customer);
    return {
        asOf: now.toISOString(),
        day: customer.clock.day,
        health,
        since: facts.since,
        owner: people.ownerOf(customer.assignedTo),
        partial: isPartial(customer),
        numbers: {
            business: won && businessOf(won, starts.at(-1)!),
            deals,
            contracts: opens(customer, 'contracts') ? contractNumbers(contracts, pricesShown) : null,
            tickets: tickets ? { open: tickets.ours.length + tickets.theirs.length, late: tickets.ours.filter(({ late }) => late).length } : null,
            talk: talkOf(talks.last, people, customer.clock),
        },
        pending: { ours: pending.ours.map((found) => oursDto(found, customer, people, reminded)), theirs: pending.theirs.map((found) => theirsDto(found, customer, known ?? [])) },
        contracts: opens(customer, 'contracts') ? contracts : null,
        serials: held,
        people: known,
        years: health?.level === 'new' ? null : years,
        notBought,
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
