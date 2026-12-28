import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { toDateOnly } from '../../utils/mappers.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import type { Clock, Configs } from '../dashboards/screens/screen.context.js';
import { standingOf } from '../dashboards/screens/screen.tickets.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { loadQuoteStageConfig } from '../quotations/quotation.stageRules.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { loadContracts, type JudgedContract } from './customer360.contracts.js';
import { openQuotations, pausingStatuses, sentDays, waitsForCustomer } from './customer360.pending.js';
import { talkDays } from './customer360.talk.js';

/**
 * The facts a customer's health is judged by (customer360.health.ts), of one organization or of all: read the same way, so the
 * 360 tab and the Customer health list never disagree. They are of all records, whoever looks.
 */

/** Whose a record is, for whether a viewer may open it. */
export interface Owned {
    assignedTo: string | null;
    createdBy: string;
}

export interface CustomerFacts extends Owned {
    id: string;
    name: string;
    /** The business day it was added to the CRM. */
    added: string;
    /** Its Account Status is Active. */
    active: boolean;
    /** A customer since: the first deal won, or the first day of the first contract. Null while they have neither. */
    since: string | null;
    /** The business day of the last deal won. */
    lastWon: string | null;
    contracts: readonly JudgedContract[];
    tickets: { open: number; late: number };
    /** The business day of the last talk with anybody there. */
    talk: string | null;
    /** Their main contact, with the business day of the last talk. */
    main: (Owned & { name: string; talk: string | null }) | null;
    /** Since which business day they have a quotation they haven't answered, the oldest. */
    quotedSince: string | null;
}

const LEFT_JOB = 'yes';
const earliest = (days: readonly (string | null)[]): string | null => days.filter((day): day is string => day !== null).sort()[0] ?? null;

/** The first and the last deal won of each organization, and the first day of its first contract. */
const businessDays = (only?: string) => {
    const whose = (alias: string) => (only === undefined ? Prisma.sql`1 = 1` : Prisma.sql`${Prisma.raw(`[${alias}].[organizationId]`)} = ${only}`);
    return prisma.$queryRaw<{ id: string; firstWon: Date | null; lastWon: Date | null; firstContract: Date | null }[]>(Prisma.sql`
        SELECT [b].[id], MIN([b].[won]) AS [firstWon], MAX([b].[won]) AS [lastWon], MIN([b].[start]) AS [firstContract]
        FROM (
            SELECT [o].[organizationId] AS [id], [o].[closedWonAt] AS [won], CAST(NULL AS DATETIME2) AS [start]
            FROM [dbo].[Opportunity] AS [o]
            WHERE [o].[isDeleted] = 0 AND [o].[salesStage] = ${CLOSED_WON_STAGE} AND [o].[closedWonAt] IS NOT NULL AND ${whose('o')}
            UNION ALL
            SELECT [c].[organizationId], NULL, CAST([c].[startDate] AS DATETIME2)
            FROM [dbo].[Contract] AS [c]
            WHERE [c].[isDeleted] = 0 AND [c].[startDate] IS NOT NULL AND ${whose('c')}
        ) AS [b]
        WHERE [b].[id] IS NOT NULL
        GROUP BY [b].[id]`);
};

/** The open tickets of each organization, and how many of them are late: not the ones that wait for the customer. */
export async function ticketCounts({ now, timeZone }: Clock, only?: string): Promise<Map<string, CustomerFacts['tickets']>> {
    const open = { organizationId: only ?? { not: null }, isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } };
    // The clocks by themselves: as a relation every ticket would be named in a parameter, and SQL Server takes 2,100.
    const [tickets, clocks, pausing] = await Promise.all([
        prisma.ticket.findMany({ where: open, select: { id: true, organizationId: true, ticketStatus: true, dueDate: true } }),
        prisma.ticketSla.findMany({ where: { ticket: open } }),
        pausingStatuses(),
    ]);
    const clockOf = new Map(clocks.map((sla) => [sla.ticketId, sla]));
    const counts = new Map<string, CustomerFacts['tickets']>();
    for (const { id, organizationId, ticketStatus, dueDate } of tickets) {
        const ticket = { ticketStatus, dueDate, sla: clockOf.get(id) ?? null };
        const late = !waitsForCustomer(ticket, pausing) && standingOf(ticket, now, timeZone).state === 'late';
        const before = counts.get(organizationId!) ?? { open: 0, late: 0 };
        counts.set(organizationId!, { open: before.open + 1, late: before.late + Number(late) });
    }
    return counts;
}

/** Since when each organization has the oldest quotation it hasn't answered. */
async function unanswered(clock: Clock, only?: string): Promise<Map<string, string>> {
    const config = await loadQuoteStageConfig(prisma);
    const rows = await prisma.quotation.findMany({
        where: { organizationId: only ?? { not: null }, isDeleted: false, ...openQuotations(config, clock.day) },
        select: { id: true, organizationId: true, quoteStage: true, quotationDate: true },
    });
    const sentDay = await sentDays(rows, config, clock);
    const since = new Map<string, string>();
    for (const row of rows) {
        const day = earliest([sentDay(row), since.get(row.organizationId!) ?? null]);
        if (day) since.set(row.organizationId!, day);
    }
    return since;
}

/** The facts of one organization, or of every one that ever bought something. */
export async function loadFacts(clock: Clock, configs: Configs, only?: string): Promise<CustomerFacts[]> {
    const dayOf = (moment: Date | null) => moment && zonedDayOf(moment, clock.timeZone);
    const [organizations, business, contracts, tickets, talks, mains, quoted] = await Promise.all([
        prisma.organization.findMany({ where: { ...(only === undefined ? {} : { id: only }), isDeleted: false }, select: { id: true, organizationName: true, assignedTo: true, createdBy: true, createdAt: true, accountStatus: true } }),
        businessDays(only),
        loadContracts(clock, configs, only),
        ticketCounts(clock, only),
        talkDays(clock, configs, only),
        prisma.contact.findMany({ where: { organizationId: only ?? { not: null }, isDeleted: false, isPrimaryContact: true, leftJob: { not: LEFT_JOB } }, select: { id: true, organizationId: true, name: true, assignedTo: true, createdBy: true }, orderBy: { createdAt: 'desc' } }),
        unanswered(clock, only),
    ]);
    const businessOf = new Map(business.map((row) => [row.id, row]));
    const mainOf = new Map(mains.map((contact) => [contact.organizationId!, contact]));
    return organizations.flatMap(({ id, organizationName, assignedTo, createdBy, createdAt, accountStatus }): CustomerFacts[] => {
        const bought = businessOf.get(id);
        if (!bought && only === undefined) return [];
        // A contract's Start Date has no time: it is stored as midnight UTC.
        const since = bought ? earliest([dayOf(bought.firstWon), toDateOnly(bought.firstContract) || null]) : null;
        const main = mainOf.get(id);
        return [
            {
                id,
                name: organizationName,
                assignedTo,
                createdBy,
                added: zonedDayOf(createdAt, clock.timeZone),
                active: accountStatus === 'Active',
                since: since && since <= clock.day ? since : null,
                lastWon: dayOf(bought?.lastWon ?? null),
                contracts: contracts.get(id) ?? [],
                tickets: tickets.get(id) ?? { open: 0, late: 0 },
                talk: talks.get(id)?.last ?? null,
                main: main ? { name: main.name, assignedTo: main.assignedTo, createdBy: main.createdBy, talk: talks.get(id)?.byContact.get(main.id) ?? null } : null,
                quotedSince: quoted.get(id) ?? null,
            },
        ];
    });
}

/** Everybody who opens the list looks at one reading: it is of all customers, and who sees which is told apart afterwards. */
const SHARED_MS = 30_000;
const shared = sharedRead<{ facts: CustomerFacts[]; at: Date }>(SHARED_MS);
export const everyCustomer = (clock: Clock, configs: Configs) => shared(clock.day, async () => ({ facts: await loadFacts(clock, configs), at: clock.now }));
