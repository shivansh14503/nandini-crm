import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { toDateOnly } from '../../utils/mappers.js';
import { addDays, daysBetween, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { CONTRACT_EXPIRED_STATUS } from '../activities/activity.calendar.js';
import { COMPLETED_STATUS, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { loadRenewalDaysBefore } from '../contracts/contract.renewal.js';
import type { Configs } from '../dashboards/screens/screen.context.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { followupTypes, ofCustomer, type Customer } from './customer360.scope.js';
import type { Contract360, Numbers360, Visits360 } from './customer360.types.js';

/**
 * The contracts of a customer: which run, what they bring in a year, how many of the agreed visits were made, and whether the
 * next one was quoted before they end. Judged by the dates; one that was set to Expired is over for good and left out, as on
 * the Renewals screen.
 */

/** How long after its End Date a contract that wasn't renewed is still worth asking about, as on the Renewals screen. */
export const ENDED_DAYS = 90;
/** A contract that ends within this many days, and isn't quoted, asks for attention. */
export const ENDS_SOON_DAYS = 30;
/** A quotation this long before the End Date is about the next contract. */
const QUOTED_AHEAD_DAYS = 90;
/** A contract longer than this runs over a year: 13 months are still sold as one. */
const ONE_YEAR_DAYS = 400;
const DAYS_PER_MONTH = 365.25 / 12;

const key = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

/** What is read of a contract. Dates are `YYYY-MM-DD`, '' without one. */
export interface ContractFacts {
    id: string;
    assignedTo: string;
    createdBy: string;
    title: string;
    serial: string;
    value: number | null;
    from: string;
    to: string;
    allocatedVisits: number | null;
}

/** What a contract is worth in a year (pure): its value, or that of twelve months when it runs over longer. */
export function yearlyValue({ value, from, to }: Pick<ContractFacts, 'value' | 'from' | 'to'>): number | null {
    if (value === null) return null;
    const days = from && to ? daysBetween(from, to) + 1 : 0;
    return days > ONE_YEAR_DAYS ? Math.round((value / Math.round(days / DAYS_PER_MONTH)) * 12) : value;
}

export function stateOf({ from, to }: Pick<ContractFacts, 'from' | 'to'>, today: string): Contract360['state'] {
    if (to && to < today) return 'ended';
    return from && from > today ? 'upcoming' : 'running';
}

/** Whether `next` carries on what `contract` is about (pure): the same title, on the same serial where both name one, ending later. */
export const follows = (next: ContractFacts, contract: ContractFacts): boolean =>
    next.id !== contract.id && key(next.title) === key(contract.title) && next.to > contract.to && (!next.serial || !contract.serial || key(next.serial) === key(contract.serial));

/** A quotation or a deal, by the day it was made and what it is for: contract titles and product names in lower case. */
export interface Offer {
    id: string;
    day: string;
    about: ReadonlySet<string>;
}
/** A deal, with whose it is: not everybody may quote from it. */
export interface DealOffer extends Offer, Pick<ContractFacts, 'assignedTo' | 'createdBy'> {}

/** The offers that are about the next contract (pure): made as this one ends, or later, for a product that makes this contract. */
export const offersFor = <T extends Offer>({ title, to }: Pick<ContractFacts, 'title' | 'to'>, offers: readonly T[]): T[] =>
    to ? offers.filter(({ day, about }) => day >= addDays(to, -QUOTED_AHEAD_DAYS) && about.has(key(title))) : [];

/** A visit made or planned: to which contract it is linked, if to one, and its business day. */
export interface Visit {
    contractId: string | null;
    day: string;
}

/**
 * How many visits each contract used (pure). A visit linked to a contract is that one's; any other counts for the contract
 * with agreed visits it falls in, the one that ends first when it falls in several.
 */
export function visitsPerContract(contracts: readonly ContractFacts[], visits: readonly Visit[]): Map<string, number> {
    const agreed = contracts.filter(({ allocatedVisits }) => allocatedVisits).sort((a, b) => (a.to || '9999').localeCompare(b.to || '9999'));
    const used = new Map(agreed.map(({ id }) => [id, 0]));
    for (const { contractId, day } of visits) {
        const id = contractId && used.has(contractId) ? contractId : agreed.find(({ from, to }) => (!from || from <= day) && (!to || day <= to))?.id;
        if (id && (!contractId || contractId === id)) used.set(id, used.get(id)! + 1);
    }
    return used;
}

/** A contract with whose it is, and what the pending list needs besides. */
export interface JudgedContract extends Contract360, Pick<ContractFacts, 'assignedTo' | 'createdBy'> {
    /** The business day the next one is to be quoted by; null when nobody has to. */
    quoteBy: string | null;
    /** An open deal the quotation can be made from. */
    renewalDeal: DealOffer | null;
    /** Agreed visits that are neither made nor planned. */
    visitsLeft: number;
}

export interface ContractsRead {
    contracts: readonly ContractFacts[];
    quotes: readonly Offer[];
    deals: readonly DealOffer[];
    made: readonly Visit[];
    planned: readonly Visit[];
    /** How many days before the End Date the next one is to be quoted (Renewal Rules). */
    daysBefore: number;
}

/** The contracts of a customer as things stand on `today` (pure): the running ones and those that start later, then the ones that ended lately and weren't renewed; first the one that ends first. */
export function judgeContracts({ contracts, quotes, deals, made, planned, daysBefore }: ContractsRead, today: string): JudgedContract[] {
    const [used, coming] = [visitsPerContract(contracts, made), visitsPerContract(contracts, planned)];
    return contracts
        .flatMap((contract): JudgedContract[] => {
            const { id, title, serial, from, to, allocatedVisits } = contract;
            const state = stateOf(contract, today);
            const renewed = Boolean(to) && contracts.some((next) => follows(next, contract));
            if (state === 'ended' && (renewed || !to || to < addDays(today, -ENDED_DAYS))) return [];
            const quoted = !renewed && offersFor(contract, quotes).length > 0;
            const settled = renewed || quoted;
            const daysLeft = to ? daysBetween(today, to) : null;
            const visits: Visits360 | null = allocatedVisits ? { used: used.get(id) ?? 0, agreed: allocatedVisits } : null;
            return [
                {
                    id,
                    assignedTo: contract.assignedTo,
                    createdBy: contract.createdBy,
                    title,
                    serial: serial || null,
                    yearly: yearlyValue(contract),
                    from: from || null,
                    to: to || null,
                    state,
                    daysLeft,
                    through: from && to && state !== 'upcoming' ? Math.min(1, (daysBetween(from, today) + 1) / (daysBetween(from, to) + 1)) : null,
                    warn: !settled && daysLeft !== null && daysLeft <= ENDS_SOON_DAYS,
                    quoted,
                    visits,
                    quoteBy: to && !settled && state !== 'upcoming' ? addDays(to, -daysBefore) : null,
                    renewalDeal: offersFor(contract, deals)[0] ?? null,
                    visitsLeft: visits && state === 'running' ? Math.max(0, visits.agreed - visits.used - (coming.get(id) ?? 0)) : 0,
                },
            ];
        })
        .sort((a, b) => Number(a.state === 'ended') - Number(b.state === 'ended') || (a.to ?? '9999').localeCompare(b.to ?? '9999') || a.title.localeCompare(b.title));
}

const LINE_ABOUT = { productName: true, product: { select: { contractTitle: true } } } as const satisfies Prisma.QuotationLineItemSelect;
const aboutOf = (lines: readonly { productName: string; product: { contractTitle: string | null } | null }[]): Set<string> =>
    new Set(lines.flatMap(({ productName, product }) => [key(productName), key(product?.contractTitle)]).filter(Boolean));

/** The oldest day a quotation can still be about a contract of the list. */
const offersFrom = (today: string) => addDays(today, -ENDED_DAYS - QUOTED_AHEAD_DAYS);

/** All contracts of a customer, judged against all that was quoted, planned and done for them. The caller leaves out what the viewer may not open. */
export async function loadContracts(customer: Pick<Customer, 'id' | 'clock'>, configs: Configs): Promise<JudgedContract[]> {
    const { clock } = customer;
    const { visits } = followupTypes(configs);
    const dayOf = (moment: Date) => zonedDayOf(moment, clock.timeZone);
    const all = ofCustomer(customer);
    const [rows, quotes, deals, visited, daysBefore] = await Promise.all([
        prisma.contract.findMany({
            where: { ...all, status: { not: CONTRACT_EXPIRED_STATUS } },
            select: { id: true, assignedTo: true, createdBy: true, contractTitle: true, tallySerialNo: true, contractValue: true, startDate: true, endDate: true, allocatedVisits: true },
        }),
        prisma.quotation.findMany({
            where: { ...all, quotationDate: { gte: new Date(`${offersFrom(clock.day)}T00:00:00Z`) } },
            select: { id: true, quotationDate: true, lineItems: { select: LINE_ABOUT } },
        }),
        prisma.opportunity.findMany({
            where: { ...all, salesStage: { notIn: [...CLOSED_SALES_STAGES] }, createdAt: { gte: zonedStartOfDay(offersFrom(clock.day), clock.timeZone) } },
            select: { id: true, assignedTo: true, createdBy: true, createdAt: true, lineItems: { select: LINE_ABOUT } },
            orderBy: { createdAt: 'desc' },
        }),
        visits.length
            ? prisma.activity.findMany({
                  where: { ...all, followupType: { in: visits }, status: { in: [COMPLETED_STATUS, PLANNED_STATUS] } },
                  select: { status: true, startAt: true, createdAt: true, relatedModule: true, relatedId: true },
              })
            : [],
        loadRenewalDaysBefore(prisma),
    ]);
    const visitsOf = (status: string): Visit[] =>
        visited.filter((row) => row.status === status).map((row) => ({ contractId: row.relatedModule === 'contracts' ? row.relatedId : null, day: dayOf(row.startAt ?? row.createdAt) }));
    return judgeContracts(
        {
            contracts: rows.map((row) => ({
                id: row.id,
                assignedTo: row.assignedTo,
                createdBy: row.createdBy,
                title: row.contractTitle,
                serial: row.tallySerialNo?.trim() ?? '',
                value: row.contractValue === null ? null : Number(row.contractValue),
                from: toDateOnly(row.startDate),
                to: toDateOnly(row.endDate),
                allocatedVisits: row.allocatedVisits,
            })),
            quotes: quotes.map((row) => ({ id: row.id, day: toDateOnly(row.quotationDate), about: aboutOf(row.lineItems) })),
            deals: deals.map(({ id, assignedTo, createdBy, createdAt, lineItems }) => ({ id, assignedTo, createdBy, day: dayOf(createdAt), about: aboutOf(lineItems) })),
            made: visitsOf(COMPLETED_STATUS),
            planned: visitsOf(PLANNED_STATUS),
            daysBefore,
        },
        clock.day,
    );
}

/** The running contracts added up (pure). */
export function contractNumbers(contracts: readonly Contract360[], money: boolean): NonNullable<Numbers360['contracts']> {
    const running = contracts.filter(({ state }) => state === 'running');
    const visits = running.flatMap((contract) => contract.visits ?? []);
    return {
        running: running.length,
        yearly: money ? running.reduce((sum, { yearly }) => sum + (yearly ?? 0), 0) : null,
        visits: visits.length ? { used: visits.reduce((sum, { used }) => sum + used, 0), agreed: visits.reduce((sum, { agreed }) => sum + agreed, 0) } : null,
    };
}

/** A contract as the page gets it; without what it is worth for a role that doesn't open the money. */
export const contractDto = ({ id, title, serial, yearly, from, to, state, daysLeft, through, warn, quoted, visits }: JudgedContract, money: boolean): Contract360 => ({
    id,
    title,
    serial,
    yearly: money ? yearly : null,
    from,
    to,
    state,
    daysLeft,
    through,
    warn,
    quoted,
    visits,
});
