import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { col, dateField, escapeLike, likeContains, numberOf, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix, phoneSearch } from '../shared/searchTerms.js';
import { teamQueueSql, ticketScopeSql } from '../helpdesk-teams/helpdeskTeam.access.js';
import { TICKET_READ_INCLUDE, toTicketDto, type TicketDto } from './ticket.mapper.js';
import { TICKET_CLOSED_STATUSES, TICKET_PRIORITIES, TICKET_STATUSES } from './ticket.validator.js';

/**
 * Server-side Tickets list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the module's
 * table, quick view tabs and search box. Tickets have no built-in cards: the cards appear once an admin saves a
 * scorecard (Admin › List Scorecards) and count through the engine's scorecard cards. The semantics mirror what
 * TicketsMasterView used to compute in the browser.
 */

const T = 't';

/** The helpdesk team's name (SVC-01): what the Helpdesk Team column shows, filters, sorts and groups by. */
const TEAM_NAME = Prisma.sql`ISNULL((SELECT [g].[name] FROM [dbo].[SecurityGroups] AS [g] WHERE [g].[id] = ${col(T, 'teamId')}), '')`;

export const TICKET_SHAPE: ModuleTableShape = {
    alias: T,
    columns: new Set(Object.values(Prisma.TicketScalarFieldEnum)),
    // No DATE columns: `dueDate` is a wall clock stored as a datetime (see the Filter dialog override below).
    dayColumns: new Set(),
    wallClockColumns: new Set(['dueDate']),
    bitColumns: new Set(['amcFlag', 'cloudFlag', 'isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Ticket',
    specialSource: (key) => (key === 'team' ? { scalar: TEAM_NAME } : undefined),
};

// ── Pills (tabs) ─────────────────────────────────────────────────────────────

/** Quick view tabs of the Tickets list (`'all'` = All Tickets). */
export const TICKET_PILLS = ['my', 'team_queue', 'open', 'high_priority', 'recently_added', 'sla_breached'] as const;
/** High / Urgent: system Priority options (an admin can't remove them). */
export const HIGH_PRIORITIES: readonly string[] = ['High', 'Urgent'];
/** The Recently Added tab: created within the last 7 × 24 hours. */
export const RECENTLY_ADDED_DAYS = 7;
const DAY_MS = 86_400_000;

interface TicketExtra {
    /** Whether the app shows ticket numbers (Document Series): the search box matches them only then. */
    showNumber: boolean;
}
type TicketParts = ListParts<TicketExtra>;

function pillSql(pill: string, user: AuthUser): Prisma.Sql | null {
    switch (pill) {
        case 'my':
            return Prisma.sql`${col(T, 'assignedTo')} = ${user.username}`;
        case 'team_queue':
            // "Unassigned in my teams" (SVC-01): with one of the user's helpdesk teams, nobody on it yet.
            return teamQueueSql(user, T);
        case 'open':
            // New / Resolved / Closed are system statuses (withSystem in formConfig.defaults).
            return Prisma.sql`${col(T, 'ticketStatus')} NOT IN (${Prisma.join([...TICKET_CLOSED_STATUSES])})`;
        case 'high_priority':
            return Prisma.sql`${col(T, 'ticketPriority')} IN (${Prisma.join([...HIGH_PRIORITIES])})`;
        case 'recently_added':
            // A rolling window (createdAt is UTC), as the browser's `now - createdAt <= 7 days`.
            return Prisma.sql`${col(T, 'createdAt')} >= ${new Date(Date.now() - RECENTLY_ADDED_DAYS * DAY_MS)}`;
        case 'sla_breached':
            // "SLA breached" (AUT-04): an open ticket with a clock that missed its target.
            return Prisma.sql`${col(T, 'ticketStatus')} NOT IN (${Prisma.join([...TICKET_CLOSED_STATUSES])}) AND ${slaBreachedSql(new Date())}`;
        default:
            return null;
    }
}

/** The ticket's SLA timer has a clock that missed its target (stamped by the sweep, or past due and still running). */
function slaBreachedSql(now: Date): Prisma.Sql {
    return Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[TicketSla] AS [s] WHERE [s].[ticketId] = ${col(T, 'id')} AND (
        [s].[responseBreachedAt] IS NOT NULL OR [s].[resolveBreachedAt] IS NOT NULL
        OR ([s].[pausedAt] IS NULL AND (([s].[respondedAt] IS NULL AND [s].[responseDueAt] < ${now}) OR ([s].[resolvedAt] IS NULL AND [s].[resolveDueAt] < ${now})))))`;
}

/**
 * The SLA column's order (AUT-04): the next due time of a running clock (first response, else resolution); tickets
 * with no running clock (no policy, paused, met) come after, by nothing.
 */
const SLA_DUE = Prisma.sql`(SELECT CASE WHEN [s].[pausedAt] IS NOT NULL THEN NULL WHEN [s].[respondedAt] IS NULL AND [s].[responseDueAt] IS NOT NULL THEN [s].[responseDueAt] WHEN [s].[resolvedAt] IS NULL THEN [s].[resolveDueAt] END FROM [dbo].[TicketSla] AS [s] WHERE [s].[ticketId] = ${col(T, 'id')})`;

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * The search box: a ticket number (`TKT-0042`, only while numbers are shown), else contains on the subject,
 * organization, contact, contact number, Nature of Call, status, assignee (username and full name) and (while shown)
 * the number. A phone-like search also matches the stored forms of the number.
 */
export function searchSql(search: string, parts: Pick<TicketParts, 'extra'>): Prisma.Sql | null {
    const { showNumber } = parts.extra;
    const code = showNumber ? codeSearchPrefix(search, 'TKT') : null;
    if (code) return Prisma.sql`${col(T, 'ticketNumber')} LIKE ${`${escapeLike(code)}%`}`;

    const like = likeContains(search);
    const contains: Prisma.Sql[] = [];
    const phone = phoneSearch(search);
    if (phone?.kind === 'exact') contains.push(Prisma.sql`${col(T, 'contactNumber')} IN (${Prisma.join(phone.variants)})`);
    else if (phone) contains.push(Prisma.sql`${col(T, 'contactNumber')} LIKE ${likeContains(phone.digits)}`);

    const columns = ['ticketSubject', 'organizationName', 'contact', 'contactNumber', 'natureOfCall', 'ticketStatus', 'assignedTo'];
    if (showNumber) columns.push('ticketNumber');
    contains.push(...columns.map((c) => Prisma.sql`${col(T, c)} LIKE ${like}`));
    // The assignee's full name (the browser matched the name the user directory shows).
    contains.push(Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${col(T, 'assignedTo')} AND [u].[fullName] LIKE ${like})`);
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** Positions 1..50 of the ticket number (NVARCHAR(50)), as an inline table. */
const NUMBER_POSITIONS = Prisma.raw(`(VALUES ${Array.from({ length: 50 }, (_, i) => `(${i + 1})`).join(', ')}) AS [pos]([n])`);

/** Workflow order of a column over its system options (unknown values first, as the browser's `indexOf` = -1). */
function workflowOrder(column: string, values: readonly string[]): Prisma.Sql {
    const whens = values.map((v, i) => Prisma.sql`WHEN ${Prisma.raw(`N'${v.replace(/'/g, "''")}'`)} THEN ${Prisma.raw(String(i))}`);
    return Prisma.sql`(CASE ${col(T, column)} ${Prisma.join(whens, ' ')} ELSE -1 END)`;
}

/**
 * Sort keys that aren't alphabetical (as `sortValue` in the browser did): the ticket number by its digits as a
 * number, Priority / Status in workflow order, the assignee by full name (the username when the user has none or is
 * gone); custom number / amount fields by their numeric value.
 */
export function sortExprFor(sortBy: string, parts: Pick<TicketParts, 'configs'>): Prisma.Sql | null {
    switch (sortBy) {
        case 'ticketNumber': {
            // Every digit of the number, in order (a Document Series number may have several groups), as a number.
            // (The characters come from a derived table: an aggregate may not mix an outer reference with other columns.)
            const chars = Prisma.sql`(SELECT [pos].[n], SUBSTRING(${col(T, 'ticketNumber')}, [pos].[n], 1) AS [ch] FROM ${NUMBER_POSITIONS}) AS [c]`;
            const digits = Prisma.sql`(SELECT STRING_AGG([c].[ch], '') WITHIN GROUP (ORDER BY [c].[n]) FROM ${chars} WHERE [c].[ch] LIKE '[0-9]')`;
            return Prisma.sql`ISNULL(TRY_CAST(${digits} AS DECIMAL(38, 0)), 0)`;
        }
        case 'ticketPriority':
            return workflowOrder('ticketPriority', TICKET_PRIORITIES);
        case 'ticketStatus':
            return workflowOrder('ticketStatus', TICKET_STATUSES);
        case 'team':
            return TEAM_NAME;
        case 'sla':
            // Nothing running sorts last either way round.
            return Prisma.sql`ISNULL(${SLA_DUE}, CAST('9999-12-31' AS DATETIME2))`;
        case 'assignedTo': {
            const username = col(T, 'assignedTo');
            return Prisma.sql`ISNULL((SELECT TOP 1 NULLIF([u].[fullName], '') FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${username}), ${username})`;
        }
        default: {
            const field = (parts.configs.fieldsByModule.tickets ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
            if (field && !field.isSystem && NUMBER_TYPES.has(field.fieldType)) {
                const scalar = fieldScalar(TICKET_SHAPE, field);
                return scalar ? numberOf(scalar) : null;
            }
            return null;
        }
    }
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** List rows (the GET list's DTO) for the given ids, in that order. */
export function ticketRowsByIds(ids: string[]): Promise<TicketDto[]> {
    return loadRowsByIds(ids, (chunk) => prisma.ticket.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: TICKET_READ_INCLUDE }), toTicketDto);
}

export const ticketListQueries = createListQueries<TicketDto, TicketExtra>({
    formModule: 'tickets',
    permissionModule: 'tickets',
    table: '[dbo].[Ticket]',
    shape: TICKET_SHAPE,
    pills: TICKET_PILLS,
    pillSql: (pill, user) => pillSql(pill, user),
    accessSql: (user, action) => ticketScopeSql(user, T, action),
    buckets: [],
    defaultGroupBy: 'ticketStatus',
    defaultSort: 'ticketNumber',
    sortExprFor,
    searchSql: (search, parts) => searchSql(search, parts),
    loadExtra: async () => ({ showNumber: (await shownNumberModules()).has('ticket') }),
    extendFields: (fields) => {
        // The Ticket No. column's filter (documentNumberColumn: text on the number).
        if (!fields.has('ticketNumber')) fields.set('ticketNumber', textField('ticketNumber', { scalar: col(T, 'ticketNumber') }));
        // Helpdesk Team is the team's name, kept on the group (the ticket holds its id).
        fields.set('team', textField('team', { scalar: TEAM_NAME }));
        // The due date is a wall clock stored as fake UTC: its stored day is the day the list filtered on (a 'day'
        // compare on the CAST, so times later on the last day still count).
        if (fields.has('dueDate')) fields.set('dueDate', dateField('dueDate', Prisma.sql`CAST(${col(T, 'dueDate')} AS DATE)`, 'day'));
    },
    rowsByIds: (ids) => ticketRowsByIds(ids),
});
