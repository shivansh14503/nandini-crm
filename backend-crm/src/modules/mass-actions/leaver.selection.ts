import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { HttpError } from '../../utils/httpError.js';
import { businessToday } from '../../validators/notInPast.js';
import { PLANNED_STATUS, seriesItemOccurrences } from '../activities/activity.schedule.js';
import { EXPIRED_STATUS } from '../contracts/contract.listQuery.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { CLOSED_STAGES } from '../opportunities/opportunity.followUp.js';
import { closedQuoteStages, loadQuoteStageConfig } from '../quotations/quotation.stageRules.js';
import { referralStatusSql } from '../referrals/referral.listQuery.js';
import { col } from '../shared/listQuery/criteriaSql.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { LEAVER_MODULES, SERIES_ITEM, type LeaverModuleKey, type LeaverScope } from './leaver.items.js';

/**
 * Which records a leaver owns (SEC-11 leaver record transfer, Jira CRM-222). Straight SQL per module, not the list
 * engine: what a person owns doesn't depend on the form configuration (a hidden Assigned To field) or on what the
 * admin may see in the lists, so the counts and the frozen ids are the same for every admin. The run itself still
 * writes every record through its module's service as the admin (row access, validation and audit apply there).
 *
 * Owner: `assignedTo` equals the leaver's username or full name (trimmed; case-insensitive under the database
 * collation; never LIKE: `ram` must not match `sriram`). Organizations and partner companies without an owner show
 * their creator as owner, so those count too. Products have no owner and documents follow their opportunity: neither
 * is here.
 *
 * Activities: never follow-up activities (an open one moves with its lead or opportunity; completed ones are history)
 * nor meetings organised outside the CRM (the organiser's calendar owns them). A repeating activity the leaver owns
 * that still creates or holds future occurrences moves as a series item (`activity-series:<id>`: the series' owner and
 * template, and its Planned, not-changed-alone occurrences from the selection time on, through the series service), so
 * those occurrences are not activity items of their own (moved one by one they would become exceptions). The run
 * stores the selection time (`LeaverParams.selectedAt`) so the series item moves exactly the occurrences left to it.
 *
 * The leaver's names: the username, and the full name only when no other user has it as username or full name
 * (leaver.service.ts resolves that and passes a blank full name otherwise), so a colleague's records are never matched.
 */

/** Most records one leaver transfer moves (all modules together, series included). */
export const MAX_LEAVER_RECORDS = 50_000;

export interface Leaver {
    id: number;
    username: string;
    fullName: string;
}

export interface LeaverModuleCount {
    module: LeaverModuleKey;
    all: number;
    open: number;
    /** activities only: repeating series the leaver owns that still create or hold future occurrences. */
    series?: number;
}

/** What the "open" rules read from outside the table: the lead statuses that close a lead, today and now. */
export interface LeaverSqlContext {
    closingStatuses: readonly string[];
    /** Quote Stages that end a quotation (the Confirmed / Closed Lost / Revised options, whatever their names). */
    closedQuoteStages: readonly string[];
    /** Business day (YYYY-MM-DD). */
    today: string;
    now: Date;
}

interface ModuleTable {
    table: string;
    alias: string;
    /** Organizations / partner companies: no owner = the creator is shown as owner. */
    creatorIsOwner?: boolean;
}

const TABLES: Readonly<Record<LeaverModuleKey, ModuleTable>> = {
    leads: { table: '[dbo].[Lead]', alias: 'l' },
    opportunities: { table: '[dbo].[Opportunity]', alias: 'o' },
    quotations: { table: '[dbo].[Quotation]', alias: 'q' },
    contracts: { table: '[dbo].[Contract]', alias: 'ct' },
    tickets: { table: '[dbo].[Ticket]', alias: 't' },
    organizations: { table: '[dbo].[Organization]', alias: 'org', creatorIsOwner: true },
    contacts: { table: '[dbo].[Contact]', alias: 'c' },
    'partner-companies': { table: '[dbo].[PartnerCompany]', alias: 'p', creatorIsOwner: true },
    // `r`: referralStatusSql() reads [r].[status].
    referrals: { table: '[dbo].[Referral]', alias: 'r' },
    activities: { table: '[dbo].[Activity]', alias: 'a' },
};

/** The names a record may store for the leaver: username and full name (blank ones left out). */
export function leaverNames(leaver: Pick<Leaver, 'username' | 'fullName'>): string[] {
    const names = [leaver.username.trim(), leaver.fullName.trim()].filter(Boolean);
    return names.filter((name, i) => names.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === i);
}

/** `column` (trimmed) is one of the leaver's names: exact, case-insensitive under the database collation. */
const isLeaver = (column: Prisma.Sql, leaver: Leaver) => Prisma.sql`LTRIM(RTRIM(${column})) COLLATE DATABASE_DEFAULT IN (${Prisma.join(leaverNames(leaver))})`;

/**
 * Repeating series the leaver owns (alias `s`) that still create occurrences, or have ended (their last occurrence is
 * created) but still hold a future Planned occurrence the series item moves. `now`: the selection's.
 */
const seriesWhere = (leaver: Leaver, now: Date) => Prisma.sql`[s].[isDeleted] = 0 AND ${isLeaver(col('s', 'assignedTo'), leaver)} AND ([s].[endedAt] IS NULL OR EXISTS (
        SELECT 1 FROM [dbo].[Activity] AS [fa] WHERE [fa].[seriesId] = [s].[id] AND [fa].[isDeleted] = 0 AND [fa].[seriesException] = 0
        AND [fa].[status] = ${PLANNED_STATUS} AND [fa].[externalOrganizer] = 0 AND [fa].[startAt] >= ${now}))`;

/** The leaver owns the record, and it is live. */
export function ownerSql(module: LeaverModuleKey, leaver: Leaver, ctx: LeaverSqlContext): Prisma.Sql {
    const { alias: A, creatorIsOwner } = TABLES[module];
    const owner = col(A, 'assignedTo');
    const owns = creatorIsOwner
        ? Prisma.sql`(${isLeaver(owner, leaver)} OR ((${owner} IS NULL OR LTRIM(RTRIM(${owner})) = '') AND ${isLeaver(col(A, 'createdBy'), leaver)}))`
        : isLeaver(owner, leaver);
    const live = Prisma.sql`${col(A, 'isDeleted')} = 0 AND ${owns}`;
    if (module !== 'activities') return live;
    // Follow-ups move with their lead / opportunity; meetings organised outside the CRM keep their owner; the future
    // occurrences a series item rewrites (Planned, not changed on their own, not started) go with their series.
    const seriesMoves = Prisma.sql`CASE WHEN ${col(A, 'seriesException')} = 0 AND ${col(A, 'status')} = ${PLANNED_STATUS} AND ${col(A, 'startAt')} >= ${ctx.now}
        AND EXISTS (SELECT 1 FROM [dbo].[ActivitySeries] AS [s] WHERE [s].[id] = ${col(A, 'seriesId')} AND ${seriesWhere(leaver, ctx.now)}) THEN 1 ELSE 0 END`;
    return Prisma.sql`${live} AND ISNULL(${col(A, 'origin')}, '') <> 'followup' AND ${col(A, 'externalOrganizer')} = 0 AND ${seriesMoves} = 0`;
}

/** The record is open (not closed, won, lost, expired, resolved or completed). Contacts and partner companies: all. */
export function openSql(module: LeaverModuleKey, ctx: LeaverSqlContext): Prisma.Sql {
    const A = TABLES[module].alias;
    switch (module) {
        case 'leads':
            // A blank status shows as New (NULL NOT IN (…) would drop it).
            return ctx.closingStatuses.length
                ? Prisma.sql`ISNULL(NULLIF(LTRIM(RTRIM(${col(A, 'status')})), ''), 'New') NOT IN (${Prisma.join([...ctx.closingStatuses])})`
                : Prisma.sql`1 = 1`;
        case 'opportunities':
            return Prisma.sql`ISNULL(LTRIM(RTRIM(${col(A, 'salesStage')})), '') NOT IN (${Prisma.join([...CLOSED_STAGES])})`;
        case 'quotations':
            return ctx.closedQuoteStages.length
                ? Prisma.sql`ISNULL(LTRIM(RTRIM(${col(A, 'quoteStage')})), '') NOT IN (${Prisma.join([...ctx.closedQuoteStages])})`
                : Prisma.sql`1 = 1`;
        case 'contracts':
            // As the Expiring pill: Expired compared case-sensitively; an End Date before today is over too.
            return Prisma.sql`ISNULL(${col(A, 'status')}, '') COLLATE Latin1_General_CS_AS <> ${EXPIRED_STATUS} AND (${col(A, 'endDate')} IS NULL OR ${col(A, 'endDate')} >= CAST(${ctx.today} AS DATE))`;
        case 'tickets':
            return Prisma.sql`ISNULL(${col(A, 'ticketStatus')}, '') NOT IN (${Prisma.join([...TICKET_CLOSED_STATUSES])})`;
        case 'organizations':
            return Prisma.sql`ISNULL(NULLIF(LTRIM(RTRIM(${col(A, 'accountStatus')})), ''), 'Active') = 'Active'`;
        case 'referrals':
            return Prisma.sql`${referralStatusSql()} = 'Active'`;
        case 'activities':
            return Prisma.sql`${col(A, 'status')} = ${PLANNED_STATUS}`;
        case 'contacts':
        case 'partner-companies':
            return Prisma.sql`1 = 1`;
    }
}

const fromOf = (module: LeaverModuleKey) => Prisma.raw(`${TABLES[module].table} AS [${TABLES[module].alias}]`);

/** The selection's SQL for one module (exported for the tests). */
export function leaverSelectSql(module: LeaverModuleKey, leaver: Leaver, scope: LeaverScope, ctx: LeaverSqlContext, take: number): Prisma.Sql {
    const A = TABLES[module].alias;
    const where = scope === 'open' ? Prisma.sql`${ownerSql(module, leaver, ctx)} AND ${openSql(module, ctx)}` : ownerSql(module, leaver, ctx);
    return Prisma.sql`SELECT TOP (${take}) ${col(A, 'id')} AS [id] FROM ${fromOf(module)} WHERE ${where} ORDER BY ${col(A, 'id')} ASC`;
}

export function leaverCountSql(module: LeaverModuleKey, leaver: Leaver, ctx: LeaverSqlContext): Prisma.Sql {
    return Prisma.sql`SELECT COUNT(*) AS [all], SUM(CASE WHEN ${openSql(module, ctx)} THEN 1 ELSE 0 END) AS [open] FROM ${fromOf(module)} WHERE ${ownerSql(module, leaver, ctx)}`;
}

export function leaverSeriesSql(leaver: Leaver, ctx: Pick<LeaverSqlContext, 'now'>, take: number): Prisma.Sql {
    return Prisma.sql`SELECT TOP (${take}) [s].[id] AS [id] FROM [dbo].[ActivitySeries] AS [s] WHERE ${seriesWhere(leaver, ctx.now)} ORDER BY [s].[id] ASC`;
}

const toNumber = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/**
 * The "open" rules' inputs now: the lead statuses that close a lead and the Quote Stages that end a quotation (Admin ›
 * Dropdown Manager), today, now.
 */
export async function leaverSqlContext(now = new Date()): Promise<LeaverSqlContext> {
    const [{ closingStatuses }, quoteStages] = await Promise.all([loadRatingConfig(prisma), loadQuoteStageConfig(prisma)]);
    return { closingStatuses: [...closingStatuses], closedQuoteStages: closedQuoteStages(quoteStages), today: businessToday(), now };
}

/** Per module: how many records the leaver owns, and how many of them are open (activities: also their series). */
export async function countLeaverRecords(leaver: Leaver, ctx?: LeaverSqlContext): Promise<LeaverModuleCount[]> {
    const c = ctx ?? (await leaverSqlContext());
    const [rows, series] = await Promise.all([
        Promise.all(LEAVER_MODULES.map((module) => prisma.$queryRaw<{ all: unknown; open: unknown }[]>(leaverCountSql(module, leaver, c)))),
        prisma.$queryRaw<{ total: unknown }[]>(Prisma.sql`SELECT COUNT(*) AS [total] FROM [dbo].[ActivitySeries] AS [s] WHERE ${seriesWhere(leaver, c.now)}`),
    ]);
    return LEAVER_MODULES.map((module, i) => ({
        module,
        all: toNumber(rows[i][0]?.all),
        open: toNumber(rows[i][0]?.open),
        ...(module === 'activities' ? { series: toNumber(series[0]?.total) } : {}),
    }));
}

export const tooManyLeaverRecords = (found: number) =>
    new HttpError(
        `${found.toLocaleString('en-IN')}+ records match. One transfer moves at most ${MAX_LEAVER_RECORDS.toLocaleString('en-IN')}: move "Open records" first, or contact support.`,
        400,
        { code: 'MASS_ACTION_TOO_MANY' },
    );

/**
 * The items of a transfer: `"<module>:<id>"`, modules in LEAVER_MODULES order and ids ascending within each, then
 * `"activity-series:<id>"` when activities are moved. 400 MASS_ACTION_TOO_MANY above MAX_LEAVER_RECORDS.
 */
export async function selectLeaverIds(leaver: Leaver, scope: LeaverScope, modules: readonly LeaverModuleKey[], ctx?: LeaverSqlContext): Promise<string[]> {
    const c = ctx ?? (await leaverSqlContext());
    const out: string[] = [];
    const room = () => MAX_LEAVER_RECORDS + 1 - out.length;
    for (const module of LEAVER_MODULES) {
        if (!modules.includes(module)) continue;
        const rows = await prisma.$queryRaw<{ id: string }[]>(leaverSelectSql(module, leaver, scope, c, room()));
        out.push(...rows.map((r) => `${module}:${r.id}`));
        if (module === 'activities' && out.length <= MAX_LEAVER_RECORDS) {
            const series = await prisma.$queryRaw<{ id: string }[]>(leaverSeriesSql(leaver, c, room()));
            out.push(...series.map((r) => `${SERIES_ITEM}:${r.id}`));
        }
        if (out.length > MAX_LEAVER_RECORDS) throw tooManyLeaverRecords(MAX_LEAVER_RECORDS);
    }
    return out;
}

const sameName = (a: string | null | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The occurrences of series `seriesId` a leaver run left to its series item that still belong to one of `owners`:
 * live, Planned, not changed on their own (or changed on their own since `since`: they became exceptions during the
 * run, so no activity item took them), not organised outside the CRM, starting at or after `since` (the run's
 * selection time). The runner moves them one by one when the series item couldn't move the series.
 */
export async function leaverSeriesLeftovers(seriesId: string, owners: readonly string[], since: Date): Promise<string[]> {
    const rows = await prisma.activity.findMany({
        where: { seriesId, isDeleted: false, status: PLANNED_STATUS, externalOrganizer: false, startAt: { gte: since }, OR: seriesItemOccurrences(since) },
        select: { id: true, assignedTo: true },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    return rows.filter((row) => owners.some((owner) => sameName(row.assignedTo, owner))).map((row) => row.id);
}
