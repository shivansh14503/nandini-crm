import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { toDateOnly } from '../../utils/mappers.js';
import { zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { COMPLETED_STATUS } from '../activities/activity.schedule.js';
import { activityAccessSql } from '../activities/activity.listQuery.js';
import type { Configs } from '../dashboards/screens/screen.context.js';
import { loadPeople } from '../dashboards/screens/screen.people.js';
import { rupeesOf } from '../dashboards/screens/screen.rows.js';
import { CLOSED_AT } from '../dashboards/screens/screen.tickets.js';
import { DEV_PROJECT_ENDED_STATUSES } from '../development-projects/devProject.constants.js';
import { loadEmailLogContext } from '../email-log/emailLog.ingest.js';
import { ticketScopeSql } from '../helpdesk-teams/helpdeskTeam.access.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { hasGlobalAccess } from '../shared/accessControl.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { WORKFLOW_ACTOR } from '../workflows/workflow.constants.js';
import { dealTitle, firstLine, NAMING_LINES, NAMING_REQUIREMENT, projectTitle } from './customer360.names.js';
import type { FoundOurs } from './customer360.pending.js';
import { followupTypes, opens, unreachedResponses, type Customer, type FollowupTypes } from './customer360.scope.js';
import { heldAtSql } from './customer360.talk.js';
import { TIMELINE_KINDS, type Module360, type Timeline360Dto, type TimelineEvent, type TimelineItem360, type TimelineKind } from './customer360.types.js';

/**
 * Everything that happened with a customer, the latest first: talks, emails, tickets, deals and projects, of each module the
 * records the viewer may open. First every event is found as a line of a few columns, so they can be put in order and counted;
 * then only the ones of the page asked for are read in full.
 */

/** Events kept of one customer, the latest: more than anybody scrolls through. */
const MOST_EVENTS = 5000;
export const FIRST_ITEMS = 12;
export const MOST_ITEMS = 100;
/** The same email, sent from the CRM and found again in the sender's mailbox, is this close together. */
const SAME_EMAIL_MS = 10 * 60_000;
const MOST_TEXT = 160;

/** One event as found. */
export interface Stub {
    event: TimelineEvent;
    /** The record it is about, which its line links to. */
    module: Module360;
    id: string;
    /** Where its words are: an email's or a version's own id; else the record's. */
    ref: string;
    /** Of an email: `sent` from the CRM, `logged` from a mailbox or `ticket`, written on one. */
    source: 'sent' | 'logged' | 'ticket' | null;
    at: Date;
    allDay: boolean;
    /** Of an activity: its Followup Type. Of an email: its subject. */
    about: string | null;
}

/** Which pill an event is under (pure); null = only under Everything. */
export function kindOf({ event, about }: Pick<Stub, 'event' | 'about'>, { talks, iconOf }: Pick<FollowupTypes, 'talks' | 'iconOf'>): TimelineKind | null {
    if (event === 'activity') return about !== null && talks.includes(about) ? 'talk' : iconOf(about) === 'email' ? 'email' : null;
    if (event === 'email') return 'email';
    if (event.startsWith('ticket')) return 'ticket';
    if (event.startsWith('project')) return 'project';
    return event === 'added' ? null : 'deal';
}

const subjectKey = (about: string | null) => (about ?? '').trim().toLowerCase();

/** The events in order, the latest first, each email once (pure): one logged for several records, or sent from the CRM and logged from the mailbox it went through. */
export function inOrder(stubs: readonly Stub[]): Stub[] {
    const sent = stubs.filter(({ source }) => source === 'sent');
    const seen = new Set<string>();
    return stubs
        .filter(({ source, ref, at, about }) => {
            if (source !== 'logged') return true;
            if (seen.has(ref) || sent.some((other) => subjectKey(other.about) === subjectKey(about) && Math.abs(other.at.getTime() - at.getTime()) <= SAME_EMAIL_MS)) return false;
            seen.add(ref);
            return true;
        })
        .sort((a, b) => b.at.getTime() - a.at.getTime() || a.ref.localeCompare(b.ref) || a.event.localeCompare(b.event));
}

// ── Finding them ─────────────────────────────────────────────────────────────

const moment = (column: string) => Prisma.raw(column);
/** One kind of event of one table: `[r]` is the record. */
const eventsOf = (event: TimelineEvent, module: Module360, table: string, at: Prisma.Sql, where: Prisma.Sql, { allDay = false, join = Prisma.empty }: { allDay?: boolean; join?: Prisma.Sql } = {}): Prisma.Sql =>
    Prisma.sql`SELECT ${event} AS [event], ${module} AS [module], [r].[id], [r].[id] AS [ref], CAST(NULL AS NVARCHAR(10)) AS [source], CAST(${at} AS DATETIME2) AS [at], CAST(${allDay ? 1 : 0} AS BIT) AS [allDay], CAST(NULL AS NVARCHAR(300)) AS [about]
        FROM [dbo].${Prisma.raw(`[${table}]`)} AS [r] ${join} WHERE ${where}`;

/** The records an email can be written on, as SQL finds the customer's. */
const EMAIL_RECORDS: readonly { module: Extract<Module360, 'contacts' | 'opportunities' | 'quotations' | 'tickets' | 'leads'>; table: string; link: string; logged: boolean }[] = [
    { module: 'contacts', table: 'Contact', link: 'organizationId', logged: true },
    { module: 'opportunities', table: 'Opportunity', link: 'organizationId', logged: true },
    // The lead the customer was before.
    { module: 'leads', table: 'Lead', link: 'convertedOrganizationId', logged: true },
    { module: 'quotations', table: 'Quotation', link: 'organizationId', logged: false },
    { module: 'tickets', table: 'Ticket', link: 'organizationId', logged: false },
];

async function emailRows(customer: Customer): Promise<Prisma.Sql[]> {
    const { user } = customer;
    const { settings } = await loadEmailLogContext();
    return EMAIL_RECORDS.filter(({ module }) => opens(customer, module)).flatMap(({ module, table, link, logged }) => {
        const records = Prisma.sql`[dbo].${Prisma.raw(`[${table}]`)} AS [r]`;
        const seen = Prisma.sql`[r].${Prisma.raw(`[${link}]`)} = ${customer.id} AND [r].[isDeleted] = 0 AND ${module === 'tickets' ? ticketScopeSql(user, 'r') : accessScopeSql(user, module, 'r')}`;
        const rows = [
            Prisma.sql`SELECT 'email', ${module}, [r].[id], [e].[id], 'sent', [e].[createdAt], CAST(0 AS BIT), [e].[subject]
                FROM [dbo].[RecordEmail] AS [e] INNER JOIN ${records} ON [r].[id] = [e].[recordId] WHERE [e].[module] = ${module} AND ${seen}`,
        ];
        if (module === 'tickets') {
            // The one that opened a ticket is the ticket itself.
            rows.push(Prisma.sql`SELECT 'email', 'tickets', [r].[id], [e].[id], 'ticket', [e].[sentAt], CAST(0 AS BIT), [e].[subject]
                FROM [dbo].[TicketEmail] AS [e] INNER JOIN ${records} ON [r].[id] = [e].[ticketId] WHERE [e].[kind] IN ('reply', 'reopened') AND ${seen}`);
        }
        if (logged && settings.enabled) {
            // The record's own Emails tab shows a restricted email only to its owner and to those who took part (emailLog.service.ts).
            const readable =
                settings.visibility === 'record' || hasGlobalAccess(user, module, 'view')
                    ? Prisma.sql`1 = 1`
                    : Prisma.sql`([r].[assignedTo] = ${user.username} OR EXISTS (SELECT 1 FROM [dbo].[LoggedEmailCopy] AS [k] WHERE [k].[emailId] = [e].[id] AND [k].[username] = ${user.username}))`;
            rows.push(Prisma.sql`SELECT 'email', ${module}, [r].[id], [e].[id], 'logged', [e].[sentAt], CAST(0 AS BIT), [e].[subject]
                FROM [dbo].[LoggedEmailLink] AS [l] INNER JOIN ${records} ON [r].[id] = [l].[recordId] INNER JOIN [dbo].[LoggedEmail] AS [e] ON [e].[id] = [l].[emailId]
                WHERE [l].[module] = ${module} AND ${seen} AND ${readable}`);
        }
        return rows;
    });
}

/** Every event there is a time for, except a ticket that is late: that is judged in code. */
async function findStubs(customer: Customer): Promise<Stub[]> {
    const { user, id, clock } = customer;
    const own = (module: 'opportunities' | 'quotations' | 'contracts' | 'development-projects') => Prisma.sql`[r].[organizationId] = ${id} AND [r].[isDeleted] = 0 AND ${accessScopeSql(user, module, 'r')}`;
    const created = moment('[r].[createdAt]');
    const rows: Prisma.Sql[] = [];
    if (opens(customer, 'opportunities')) {
        rows.push(eventsOf('deal_opened', 'opportunities', 'Opportunity', created, own('opportunities')));
        rows.push(eventsOf('deal_won', 'opportunities', 'Opportunity', moment('[r].[closedWonAt]'), Prisma.sql`${own('opportunities')} AND [r].[salesStage] = ${CLOSED_WON_STAGE} AND [r].[closedWonAt] IS NOT NULL`));
    }
    if (opens(customer, 'quotations')) rows.push(eventsOf('quoted', 'quotations', 'Quotation', created, own('quotations')));
    if (opens(customer, 'contracts')) rows.push(eventsOf('contract', 'contracts', 'Contract', created, own('contracts')));
    if (opens(customer, 'development-projects')) {
        const mine = own('development-projects');
        const ended = Prisma.sql`[r].[status] IN (${Prisma.join([...DEV_PROJECT_ENDED_STATUSES])})`;
        rows.push(eventsOf('project_opened', 'development-projects', 'DevelopmentProject', created, mine));
        rows.push(eventsOf('project_deployed', 'development-projects', 'DevelopmentProject', moment('[r].[deployedOn]'), Prisma.sql`${mine} AND [r].[deployedOn] IS NOT NULL`, { allDay: true }));
        rows.push(eventsOf('project_closed', 'development-projects', 'DevelopmentProject', moment('[r].[closureDate]'), Prisma.sql`${mine} AND ${ended} AND [r].[closureDate] IS NOT NULL`, { allDay: true }));
        rows.push(Prisma.sql`SELECT 'project_version', 'development-projects', [r].[id], [v].[id], NULL, [v].[createdAt], CAST(0 AS BIT), NULL
            FROM [dbo].[DevelopmentProjectVersion] AS [v] INNER JOIN [dbo].[DevelopmentProject] AS [r] ON [r].[id] = [v].[projectId] WHERE ${mine}`);
    }
    if (opens(customer, 'tickets')) {
        const seen = Prisma.sql`[t].[organizationId] = ${id} AND [t].[isDeleted] = 0 AND ${ticketScopeSql(user, 't')}`;
        rows.push(Prisma.sql`SELECT 'ticket_opened', 'tickets', [t].[id], [t].[id], NULL, [t].[createdAt], CAST(0 AS BIT), NULL FROM [dbo].[Ticket] AS [t] WHERE ${seen}`);
        rows.push(Prisma.sql`SELECT 'ticket_closed', 'tickets', [t].[id], [t].[id], NULL, [closed].[at], CAST(0 AS BIT), NULL FROM [dbo].[Ticket] AS [t] ${CLOSED_AT}
            WHERE ${seen} AND [t].[ticketStatus] IN (${Prisma.join([...TICKET_CLOSED_STATUSES])})`);
    }
    if (opens(customer, 'activities')) {
        rows.push(Prisma.sql`SELECT 'activity', 'activities', [a].[id], [a].[id], NULL, ${heldAtSql('a')}, [a].[allDay], [a].[followupType]
            FROM [dbo].[Activity] AS [a] WHERE [a].[organizationId] = ${id} AND [a].[isDeleted] = 0 AND [a].[status] = ${COMPLETED_STATUS} AND ${activityAccessSql(user)}`);
    }
    rows.push(...(await emailRows(customer)));
    rows.push(eventsOf('added', 'organizations', 'Organization', created, Prisma.sql`[r].[id] = ${id}`));
    return prisma.$queryRaw<Stub[]>(Prisma.sql`
        SELECT TOP (${MOST_EVENTS}) [e].* FROM (${Prisma.join(rows, ' UNION ALL ')}) AS [e] ([event], [module], [id], [ref], [source], [at], [allDay], [about])
        WHERE [e].[at] <= ${clock.now} ORDER BY [e].[at] DESC, [e].[ref]`);
}

// ── Reading a page of them ───────────────────────────────────────────────────

type Words = Pick<TimelineItem360, 'title' | 'contact' | 'text' | 'amount' | 'type' | 'missed' | 'inbound' | 'version' | 'from' | 'to'> & { owner: string | null };
const NOTHING: Words = { title: null, contact: null, text: null, amount: null, type: null, missed: false, inbound: false, version: null, from: null, to: null, owner: null };

const addressesIn = (json: string): string[] => {
    try {
        const value: unknown = JSON.parse(json);
        if (!Array.isArray(value)) return [];
        return value.flatMap((one: unknown) => (typeof one === 'string' ? [one] : typeof (one as { email?: unknown } | null)?.email === 'string' ? [(one as { email: string }).email] : []));
    } catch {
        return [];
    }
};

/** An email as found, before its address is given a name. */
interface Mail {
    subject: string;
    inbound: boolean;
    /** Whom there it is with: the sender of one that came in, else the first it went to. */
    address: string;
    name: string | null;
    owner: string | null;
}

/** The emails of the page, by the id of each. */
async function readEmails(stubs: readonly Stub[], customer: Customer): Promise<Map<string, Words>> {
    const refs = (source: Stub['source']) => stubs.filter((stub) => stub.event === 'email' && stub.source === source).map(({ ref }) => ref);
    const [sentIds, loggedIds, ticketIds] = [refs('sent'), refs('logged'), refs('ticket')];
    const [sent, logged, onTickets] = await Promise.all([
        sentIds.length ? prisma.recordEmail.findMany({ where: { id: { in: sentIds } }, select: { id: true, subject: true, toJson: true, sentBy: true } }) : [],
        loggedIds.length
            ? prisma.loggedEmail.findMany({
                  where: { id: { in: loggedIds } },
                  select: { id: true, subject: true, direction: true, fromEmail: true, fromName: true, toJson: true, copies: { select: { username: true, addressed: true }, orderBy: { createdAt: 'asc' } } },
              })
            : [],
        ticketIds.length ? prisma.ticketEmail.findMany({ where: { id: { in: ticketIds } }, select: { id: true, subject: true, direction: true, fromEmail: true, fromName: true, toJson: true } }) : [],
    ]);
    const mails = new Map<string, Mail>();
    for (const row of sent) mails.set(row.id, { subject: row.subject, inbound: false, address: addressesIn(row.toJson)[0] ?? '', name: null, owner: row.sentBy === WORKFLOW_ACTOR.username ? null : row.sentBy });
    const viewer = customer.user.username.toLowerCase();
    // Who got it hidden, as Bcc or through a list, is told to nobody else.
    const holderOf = (copies: (typeof logged)[number]['copies']) => copies.find(({ username, addressed }) => addressed || username.toLowerCase() === viewer)?.username ?? null;
    for (const { row, owner } of [...logged.map((row) => ({ row, owner: holderOf(row.copies) })), ...onTickets.map((row) => ({ row, owner: null }))]) {
        const inbound = row.direction === 'in';
        mails.set(row.id, { subject: row.subject, inbound, address: inbound ? row.fromEmail : (addressesIn(row.toJson)[0] ?? ''), name: inbound ? row.fromName : null, owner });
    }
    const addresses = [...new Set([...mails.values()].map(({ address }) => address).filter(Boolean))];
    const known = addresses.length
        ? await prisma.entityEmail.findMany({ where: { email: { in: addresses }, contact: { organizationId: customer.id, isDeleted: false } }, select: { email: true, contact: { select: { name: true } } } })
        : [];
    const nameOf = new Map(known.flatMap(({ email, contact }) => (contact ? [[email.toLowerCase(), contact.name] as const] : [])));
    return new Map([...mails].map(([id, { subject, inbound, address, name, owner }]) => [id, { ...NOTHING, title: subject.trim() || null, inbound, contact: nameOf.get(address.toLowerCase()) ?? (name?.trim() || address || null), owner }]));
}

/** What each event of the page says, by `event:ref`. */
async function readWords(stubs: readonly Stub[], customer: Customer, types: FollowupTypes, unreached: readonly string[]): Promise<Map<string, Words>> {
    const idsOf = (module: Module360) => [...new Set(stubs.filter((stub) => stub.module === module && stub.event !== 'email').map(({ id }) => id))];
    const where = (module: Module360) => ({ id: { in: idsOf(module) } });
    const versionIds = stubs.filter(({ event }) => event === 'project_version').map(({ ref }) => ref);
    const [deals, quotes, contracts, tickets, activities, projects, versions, emails] = await Promise.all([
        prisma.opportunity.findMany({ where: where('opportunities'), select: { id: true, productCategoryJson: true, lineItems: NAMING_LINES, grandTotal: true, contact: true, assignedTo: true, createdBy: true } }),
        prisma.quotation.findMany({
            where: where('quotations'),
            select: { id: true, productCategoryJson: true, lineItems: NAMING_LINES, grandTotal: true, currency: true, exchangeRate: true, contact: true, assignedTo: true },
        }),
        prisma.contract.findMany({ where: where('contracts'), select: { id: true, contractTitle: true, startDate: true, endDate: true, assignedTo: true } }),
        prisma.ticket.findMany({ where: where('tickets'), select: { id: true, ticketSubject: true, problemReported: true, contact: true, assignedTo: true } }),
        prisma.activity.findMany({ where: where('activities'), select: { id: true, subject: true, followupType: true, customerResponse: true, remarks: true, contact: true, assignedTo: true } }),
        prisma.developmentProject.findMany({ where: where('development-projects'), select: { id: true, requirements: NAMING_REQUIREMENT, contact: true, assignedTo: true, createdBy: true } }),
        versionIds.length ? prisma.developmentProjectVersion.findMany({ where: { id: { in: versionIds } }, select: { id: true, projectId: true, versionNumber: true, comment: true, createdBy: true } }) : [],
        readEmails(stubs, customer),
    ]);
    const words = new Map<string, Words>();
    const say = (event: TimelineEvent, ref: string, said: Partial<Words>) => words.set(`${event}:${ref}`, { ...NOTHING, ...said });
    for (const row of deals) {
        const said = { title: dealTitle(row), amount: Number(row.grandTotal), contact: row.contact };
        say('deal_opened', row.id, { ...said, owner: row.createdBy });
        say('deal_won', row.id, { ...said, owner: row.assignedTo });
    }
    for (const row of quotes) say('quoted', row.id, { title: dealTitle(row), amount: rupeesOf(row.grandTotal, row.currency, row.exchangeRate), contact: row.contact, owner: row.assignedTo });
    for (const row of contracts) say('contract', row.id, { title: row.contractTitle, from: toDateOnly(row.startDate) || null, to: toDateOnly(row.endDate) || null, owner: row.assignedTo });
    for (const row of tickets) {
        const said = { title: row.ticketSubject?.trim() || firstLine(row.problemReported, MOST_TEXT), contact: row.contact, owner: row.assignedTo };
        for (const event of ['ticket_opened', 'ticket_late', 'ticket_closed'] as const) say(event, row.id, said);
    }
    for (const row of activities) say('activity', row.id, { title: row.subject, type: types.iconOf(row.followupType), missed: unreached.includes(row.customerResponse ?? ''), contact: row.contact, text: firstLine(row.remarks, MOST_TEXT), owner: row.assignedTo });
    const titles = new Map(projects.map((row) => [row.id, projectTitle(row)]));
    for (const row of projects) {
        const said = { title: titles.get(row.id), contact: row.contact };
        say('project_opened', row.id, { ...said, owner: row.createdBy });
        for (const event of ['project_deployed', 'project_closed'] as const) say(event, row.id, { ...said, owner: row.assignedTo });
    }
    for (const row of versions) say('project_version', row.id, { title: titles.get(row.projectId), version: row.versionNumber, text: firstLine(row.comment, MOST_TEXT), owner: row.createdBy });
    for (const [id, said] of emails) words.set(`email:${id}`, said);
    say('added', customer.id, { title: customer.name, owner: customer.createdBy });
    return words;
}

export interface TimelineAsk {
    kind: TimelineKind | null;
    offset: number;
    limit: number;
}

/** A page of the timeline. `late` = the viewer's open tickets that are late now. */
export async function loadTimeline(customer: Customer, configs: Configs, late: readonly FoundOurs[], { kind, offset, limit }: TimelineAsk): Promise<Timeline360Dto> {
    const { now, day, timeZone } = customer.clock;
    const types = followupTypes(configs);
    const overdue = late.flatMap(({ id, at }): Stub[] => (at ? [{ event: 'ticket_late', module: 'tickets', id, ref: id, source: null, at: new Date(at), allDay: false, about: null }] : []));
    const found = inOrder([...(await findStubs(customer)), ...overdue].map((stub) => (stub.allDay ? { ...stub, at: startOf(stub, timeZone) } : stub))).map((stub) => ({ ...stub, kind: kindOf(stub, types) }));
    const counts = { all: found.length, ...Object.fromEntries(TIMELINE_KINDS.map((one) => [one, found.filter((stub) => stub.kind === one).length])) } as Timeline360Dto['counts'];
    const asked = kind ? found.filter((stub) => stub.kind === kind) : found;
    const page = asked.slice(offset, offset + limit);
    const words = await readWords(page, customer, types, unreachedResponses(configs));
    const people = await loadPeople(
        [...words.values()].map(({ owner }) => owner),
        day,
    );
    return {
        asOf: now.toISOString(),
        day,
        items: page.flatMap(({ event, module, id, ref, at, allDay }): TimelineItem360[] => {
            const said = words.get(`${event}:${ref}`);
            if (!said) return [];
            const { owner, ...rest } = said;
            return [{ key: `${event}:${ref}`, event, module, id, at: at.toISOString(), day: zonedDayOf(at, timeZone), allDay, ...rest, person: people.ownerOf(owner) }];
        }),
        total: asked.length,
        counts,
    };
}

/** When a day without a time begins. A date is stored as midnight UTC; an all-day activity starts at midnight of the business day already. */
const startOf = ({ event, at }: Stub, timeZone: string): Date => (event === 'activity' ? at : zonedStartOfDay(toDateOnly(at), timeZone));
