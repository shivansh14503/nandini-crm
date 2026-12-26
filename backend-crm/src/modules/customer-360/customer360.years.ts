import { prisma } from '../../config/prisma.js';
import { zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { accessLevel } from '../shared/accessControl.js';
import { opens, recordsOf, ticketsOf, type Customer } from './customer360.scope.js';
import type { Year360, Years360 } from './customer360.types.js';

/** What a customer brought in and what they asked of us, by the company's years (Admin › Company Details, from April by default). */

const MOST_YEARS = 5;
const LAKH = 100_000;

/** A deal won: its business day, null for an old one without a date, and its Grand Total. */
export interface WonDeal {
    day: string | null;
    amount: number;
}

/** The deals won that the viewer may open; null when the role opens none. */
export async function wonDeals(customer: Customer): Promise<WonDeal[] | null> {
    if (!opens(customer, 'opportunities')) return null;
    const rows = await prisma.opportunity.findMany({ where: { ...recordsOf(customer, 'opportunities'), salesStage: CLOSED_WON_STAGE }, select: { closedWonAt: true, grandTotal: true } });
    return rows.map(({ closedWonAt, grandTotal }) => ({ day: closedWonAt && zonedDayOf(closedWonAt, customer.clock.timeZone), amount: Number(grandTotal) }));
}

/** Rupees are added as paise, so a long sum doesn't drift. */
export const sumOf = (deals: readonly WonDeal[]): number => deals.reduce((sum, { amount }) => sum + Math.round(amount * 100), 0) / 100;

/** The first days of the last five years, this one last (pure). `startMonth`: 1 to 12. */
export function yearStarts(today: string, startMonth: number): string[] {
    const month = String(startMonth).padStart(2, '0');
    const year = Number(today.slice(0, 4)) - Number(today.slice(5, 7) < month);
    return Array.from({ length: MOST_YEARS }, (_, i) => `${year - MOST_YEARS + 1 + i}-${month}-01`);
}

/** Each year's business and tickets, from the first year with any (pure). `opened`: the day of each ticket. */
export function byYear(starts: readonly string[], won: readonly WonDeal[] | null, opened: readonly string[] | null): Year360[] {
    const years = starts.map((from, i) => {
        const until = starts[i + 1];
        const within = (day: string | null) => day !== null && day >= from && (!until || day < until);
        return { from, business: won && sumOf(won.filter(({ day }) => within(day))), tickets: opened && opened.filter(within).length };
    });
    const first = years.findIndex(({ business, tickets }) => business || tickets);
    return first < 0 ? [] : years.slice(first);
}

/** Tickets for every ₹1 lakh won, this year and the one before (pure). */
export function perLakh(years: readonly Year360[]): Years360['perLakh'] {
    const ratio = (year: Year360 | undefined) => (year?.business && year.tickets !== null ? year.tickets / (year.business / LAKH) : null);
    const now = ratio(years.at(-1));
    return now === null ? null : { now, before: ratio(years.at(-2)) };
}

/** `starts`: `yearStarts` of today. */
export async function loadYears(customer: Customer, starts: readonly string[], won: readonly WonDeal[] | null): Promise<Years360 | null> {
    const { user, clock } = customer;
    const tickets = opens(customer, 'tickets')
        ? await prisma.ticket.findMany({ where: { ...ticketsOf(customer), createdAt: { gte: zonedStartOfDay(starts[0], clock.timeZone) } }, select: { createdAt: true } })
        : null;
    const list = byYear(starts, won, tickets && tickets.map(({ createdAt }) => zonedDayOf(createdAt, clock.timeZone)));
    // Some of the deals against all of the tickets would say nothing.
    const whole = accessLevel(user, 'opportunities', 'view') === 'all' && accessLevel(user, 'tickets', 'view') === 'all';
    return list.length ? { list, perLakh: whole ? perLakh(list) : null } : null;
}
