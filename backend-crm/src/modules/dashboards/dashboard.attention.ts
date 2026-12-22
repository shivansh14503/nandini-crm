import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { daysBetween, zonedDayOf } from '../../utils/zonedTime.js';
import { NOTE_TYPE, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { ticketScopeWhere } from '../helpdesk-teams/helpdeskTeam.access.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { canDo } from '../shared/accessControl.js';
import { col, inJsonList } from '../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';
import { userNames } from '../shared/userNames.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { seesAgenda } from './dashboard.builtins.js';
import { peopleSchema } from './dashboard.filters.js';
import { approvalsWaiting, dayContext, joinParts, libraryContext, missedWork, MY_DAY_CACHE_SECONDS, oldestFirst, TICKET_ROW_SELECT, ticketRow, type MyDayContext, type MyDayRow, type OwnedRow } from './dashboard.myDay.js';
import { pickedOwners, viewerCacheKey } from './dashboard.run.js';

/**
 * The Needs attention widget (Jira CRM-672): what is slipping, in one place, for the page's people.
 *
 * - **Tickets**: open tickets whose running SLA clock passed its warning point or its deadline.
 * - **Follow-ups**: activities and follow-ups due before today and still open (My Day's Overdue, for several people).
 * - **Approvals**: requests that wait for the viewer's own decision, whoever the page shows.
 * - **Quiet deals**: open deals nobody touched for `QUIET_DAYS` (no change, no activity, no email) with nothing planned
 *   ahead. A deal whose follow-up date passed is a missed follow-up, so it is listed there and not here.
 *
 * Every kind runs with the viewer's own access; a kind their role doesn't list is left out.
 */

/** An open deal is quiet after this many days without a change, an activity or an email. */
export const QUIET_DAYS = 14;
/** Rows a kind lists; `count` still counts them all. */
export const ATTENTION_ROWS = 8;

export const ATTENTION_KINDS = ['tickets', 'followups', 'approvals', 'deals'] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export const attentionSchema = z.object({
    /** Whose records; default everyone's the viewer can see. */
    people: peopleSchema.default({ kind: 'everyone' }),
});

export interface AttentionGroupDto {
    kind: AttentionKind;
    count: number;
    /** The most urgent first. */
    rows: MyDayRow[];
}

export interface AttentionDto {
    /** The business day it is worked out for, `YYYY-MM-DD`. */
    day: string;
    /** Only the kinds the viewer may see, the most pressing kind first. */
    groups: AttentionGroupDto[];
}

interface Found {
    count: number;
    rows: OwnedRow[];
}

/** Rows as the widget lists them (pure): the owner's name after what the row says, except on the viewer's own. */
export function namedRows(rows: readonly OwnedRow[], viewer: string, nameOf: ReadonlyMap<string, string>): MyDayRow[] {
    return rows.map(({ owner, ...row }) => {
        const username = owner.trim().toLowerCase();
        return username === viewer.trim().toLowerCase() ? row : { ...row, subtitle: joinParts(row.subtitle, nameOf.get(username) ?? owner) };
    });
}

// ── Tickets close to their SLA limit ─────────────────────────────────────────

/** Tickets with a running SLA clock (first response, resolution) at or past its warning point, or past its deadline. */
export function slaAtRiskWhere(now: Date): Prisma.TicketSlaWhereInput {
    return {
        pausedAt: null,
        OR: [
            { respondedAt: null, OR: [{ responseWarnAt: { lte: now } }, { responseDueAt: { lte: now } }] },
            { resolvedAt: null, OR: [{ resolveWarnAt: { lte: now } }, { resolveDueAt: { lte: now } }] },
        ],
    };
}

/** Tickets read to put the nearest deadline first. */
const TICKETS_SCAN = 200;

async function ticketsAtRisk(user: AuthUser, owners: string[] | null, ctx: MyDayContext): Promise<Found> {
    const where: Prisma.TicketWhereInput = {
        AND: [
            { isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] }, sla: { is: slaAtRiskWhere(ctx.now) } },
            owners ? { assignedTo: { in: owners } } : {},
            ticketScopeWhere(user, 'list'),
        ],
    };
    const [count, tickets] = await Promise.all([
        prisma.ticket.count({ where }),
        prisma.ticket.findMany({ where, select: { ...TICKET_ROW_SELECT, assignedTo: true }, orderBy: [{ sla: { resolveDueAt: 'asc' } }, { id: 'asc' }], take: TICKETS_SCAN }),
    ]);
    const rows = tickets.map((ticket): OwnedRow => ({ ...ticketRow(ticket, ctx.now, ctx.timeZone).row, owner: ticket.assignedTo ?? '' }));
    return { count, rows: oldestFirst(rows).slice(0, ATTENTION_ROWS) };
}

// ── Quiet deals ──────────────────────────────────────────────────────────────

interface QuietDeal {
    id: string;
    opportunityCode: string;
    organizationName: string;
    salesStage: string;
    assignedTo: string;
    touchedAt: Date;
    total: number;
}

/** The open deals untouched since `cutoff` with nothing planned, the longest quiet first; `total` counts them all. */
function quietDealsSql(user: AuthUser, owners: string[] | null, cutoff: Date): Prisma.Sql {
    const ofDeal = (alias: string, module: string, id: string) => Prisma.sql`${col(alias, module)} = ${'opportunities'} AND ${col(alias, id)} = [o].[id]`;
    return Prisma.sql`
        SELECT [o].[id], [o].[opportunityCode], [o].[organizationName], [o].[salesStage], [o].[assignedTo], [t].[touchedAt], COUNT(*) OVER () AS [total]
        FROM [dbo].[Opportunity] AS [o]
        CROSS APPLY (
            SELECT MAX([v].[at]) AS [touchedAt]
            FROM (VALUES
                ([o].[updatedAt]),
                ((SELECT MAX([a].[updatedAt]) FROM [dbo].[Activity] AS [a] WHERE ${ofDeal('a', 'relatedModule', 'relatedId')} AND [a].[isDeleted] = 0)),
                ((SELECT MAX([e].[createdAt]) FROM [dbo].[RecordEmail] AS [e] WHERE ${ofDeal('e', 'module', 'recordId')}))
            ) AS [v]([at])
        ) AS [t]
        WHERE [o].[isDeleted] = 0
            AND [o].[salesStage] NOT IN (${Prisma.join([...CLOSED_SALES_STAGES])})
            AND [o].[updatedAt] < ${cutoff}
            AND [o].[nextFollowupDate] IS NULL
            AND [t].[touchedAt] < ${cutoff}
            AND ${accessScopeSql(user, 'opportunities', 'o', 'list')}
            AND ${owners ? inJsonList(col('o', 'assignedTo'), owners) : Prisma.sql`1 = 1`}
            AND NOT EXISTS (
                SELECT 1 FROM [dbo].[Activity] AS [p]
                WHERE ${ofDeal('p', 'relatedModule', 'relatedId')} AND [p].[isDeleted] = 0 AND [p].[status] = ${PLANNED_STATUS} AND [p].[followupType] <> ${NOTE_TYPE}
            )
        ORDER BY [t].[touchedAt], [o].[id]
        OFFSET 0 ROWS FETCH NEXT ${ATTENTION_ROWS} ROWS ONLY`;
}

async function quietDeals(user: AuthUser, owners: string[] | null, ctx: MyDayContext): Promise<Found> {
    const deals = await prisma.$queryRaw<QuietDeal[]>(quietDealsSql(user, owners, new Date(ctx.now.getTime() - QUIET_DAYS * 86_400_000)));
    return {
        count: deals[0]?.total ?? 0,
        rows: deals.map((deal) => {
            const day = zonedDayOf(deal.touchedAt, ctx.timeZone);
            return {
                key: `deal:${deal.id}`,
                module: 'opportunities',
                recordId: deal.id,
                title: deal.organizationName,
                subtitle: joinParts(deal.opportunityCode, deal.salesStage),
                at: null,
                day,
                tone: 'warning',
                tag: `${daysBetween(day, ctx.day)} days quiet`,
                owner: deal.assignedTo,
            };
        }),
    };
}

// ── The widget ───────────────────────────────────────────────────────────────

async function missedFollowups(user: AuthUser, owners: string[] | null, ctx: MyDayContext): Promise<Found> {
    const { total, rows } = await missedWork(user, owners, ctx);
    return { count: total, rows: rows.slice(0, ATTENTION_ROWS) };
}

/** Always the viewer's own: only they can decide them. */
async function approvals(user: AuthUser): Promise<Found> {
    const { count, rows } = await approvalsWaiting(user);
    return { count, rows: rows.slice(0, ATTENTION_ROWS).map((row) => ({ ...row, owner: user.username })) };
}

/** What needs attention among the page's people, as the user may see it. 403 for a person the user may not pick. */
export async function loadAttention(body: unknown, user: AuthUser, now = new Date()): Promise<AttentionDto> {
    const owners = pickedOwners(attentionSchema.parse(body).people, user);
    const ctx = dayContext(now);
    return cacheService.getOrSetGuarded(viewerCacheKey('attention', user, [ctx.day, owners]), MY_DAY_CACHE_SECONDS, async () => {
        const loads: Record<AttentionKind, (() => Promise<Found>) | null> = {
            tickets: canDo(user, 'tickets', 'list') ? () => ticketsAtRisk(user, owners, ctx) : null,
            followups: seesAgenda(user) ? () => missedFollowups(user, owners, ctx) : null,
            approvals: (await libraryContext()).approvals ? () => approvals(user) : null,
            deals: canDo(user, 'opportunities', 'list') ? () => quietDeals(user, owners, ctx) : null,
        };
        const found = await Promise.all(
            ATTENTION_KINDS.flatMap((kind) => {
                const load = loads[kind];
                return load ? [load().then((group) => ({ kind, ...group }))] : [];
            }),
        );
        const nameOf = await userNames(found.flatMap(({ rows }) => rows.map((row) => row.owner.trim())));
        return { day: ctx.day, groups: found.map(({ kind, count, rows }) => ({ kind, count, rows: namedRows(rows, user.username, nameOf) })) };
    });
}
