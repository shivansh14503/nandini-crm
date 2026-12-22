import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import { HttpError } from '../../utils/httpError.js';
import type { AuthUser } from '../../types/user.types.js';
import { addDays, zonedStartOfDay } from '../../utils/zonedTime.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { canDo } from '../shared/accessControl.js';
import { col, inJsonList } from '../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';
import { userNames } from '../shared/userNames.js';
import { BILLABLE_SALES_STAGES, CLOSED_WON } from '../sub-opportunities/subOpportunity.billing.js';
import { peopleSchema, periodSchema, type PeriodRange } from './dashboard.filters.js';
import { pickedOwners, pickedPeriod, viewerCacheKey, WIDGET_CACHE_SECONDS } from './dashboard.run.js';

/**
 * The Won and billed widget (Jira CRM-673): what the deals won in the page's period are worth, how much of that is
 * billed, and every deal that still has an amount to bill.
 *
 * Billed follows the opportunity's own Billing summary (subOpportunity.billing.ts): a deal with its own Invoice No is
 * billed in full, any other by the Grand Total of its Closed Won sub-opportunities. What isn't billed yet includes the
 * sub-opportunities still In Process: they hold a part of the deal, but their invoice isn't raised.
 *
 * The list is what can be billed now, whatever the period: Closed Won deals and those at a stage that takes
 * sub-opportunities (PO, Advance Received).
 */

const MODULE = 'opportunities';
/** Deals the widget lists; `unbilled.count` counts them all. */
export const BILLING_ROWS = 6;
/** Sales Stages whose deals can be billed. */
const BILLED_STAGES: readonly string[] = [...BILLABLE_SALES_STAGES, CLOSED_WON_STAGE];

export const billingSchema = z.object({
    /** Whose deals, and which period the won figures cover; default everyone's, of all time. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default({ preset: 'all' }),
});

export interface BillingDealDto {
    id: string;
    code: string;
    organizationName: string;
    salesStage: string;
    /** Who it is assigned to. */
    ownerName: string;
    /** Its Grand Total. */
    amount: number;
    billed: number;
    /** On sub-opportunities whose invoice isn't raised yet; part of `unbilled`. */
    inProcess: number;
    unbilled: number;
}

export interface BillingDto {
    /** The deals won in the period: their Grand Total and how much of it is billed. */
    won: { count: number; amount: number; billed: number };
    /** The days `won` covers, by Closed Won On; null when it covers every date. */
    period: PeriodRange | null;
    /** Every deal that can be billed and still has an amount to bill, whatever the period. */
    unbilled: { count: number; amount: number };
    /** The largest amounts to bill first. */
    deals: BillingDealDto[];
}

/** The viewer's deals at `stages`, each with what is billed and what is in process, as `[deal]`. */
function dealsSql(user: AuthUser, owners: string[] | null, stages: readonly string[]): Prisma.Sql {
    return Prisma.sql`(
        SELECT [o].[id], [o].[opportunityCode], [o].[organizationName], [o].[salesStage], [o].[assignedTo], [o].[closedWonAt], [o].[grandTotal],
            CASE WHEN LTRIM(RTRIM(ISNULL([o].[invoiceNo], ''))) <> '' THEN [o].[grandTotal] ELSE ISNULL([s].[billed], 0) END AS [billed],
            ISNULL([s].[inProcess], 0) AS [inProcess]
        FROM [dbo].[Opportunity] AS [o]
        OUTER APPLY (
            SELECT SUM(CASE WHEN [sub].[status] = ${CLOSED_WON} THEN [sub].[grandTotal] ELSE 0 END) AS [billed],
                SUM(CASE WHEN [sub].[status] = ${CLOSED_WON} THEN 0 ELSE [sub].[grandTotal] END) AS [inProcess]
            FROM [dbo].[SubOpportunity] AS [sub]
            WHERE [sub].[opportunityId] = [o].[id] AND [sub].[isDeleted] = 0
        ) AS [s]
        WHERE [o].[isDeleted] = 0
            AND [o].[salesStage] IN (${Prisma.join([...stages])})
            AND ${accessScopeSql(user, MODULE, 'o', 'list')}
            AND ${owners ? inJsonList(col('o', 'assignedTo'), owners) : Prisma.sql`1 = 1`}
    ) AS [deal]`;
}

interface DealRow {
    id: string;
    opportunityCode: string;
    organizationName: string;
    salesStage: string;
    assignedTo: string;
    grandTotal: Prisma.Decimal;
    billed: Prisma.Decimal;
    inProcess: Prisma.Decimal;
    total: number;
    totalUnbilled: Prisma.Decimal;
}

async function readBilling(user: AuthUser, owners: string[] | null, period: PeriodRange | null): Promise<BillingDto> {
    const day = (value: string) => zonedStartOfDay(value, ENV.BUSINESS_TIMEZONE);
    const inPeriod = period ? Prisma.sql`[deal].[closedWonAt] >= ${day(period.from)} AND [deal].[closedWonAt] < ${day(addDays(period.to, 1))}` : Prisma.sql`1 = 1`;
    const [[won], deals] = await Promise.all([
        prisma.$queryRaw<{ count: number; amount: Prisma.Decimal | null; billed: Prisma.Decimal | null }[]>(Prisma.sql`
            SELECT COUNT(*) AS [count], SUM([deal].[grandTotal]) AS [amount], SUM([deal].[billed]) AS [billed]
            FROM ${dealsSql(user, owners, [CLOSED_WON_STAGE])}
            WHERE ${inPeriod}`),
        prisma.$queryRaw<DealRow[]>(Prisma.sql`
            SELECT [deal].*, COUNT(*) OVER () AS [total], SUM([deal].[grandTotal] - [deal].[billed]) OVER () AS [totalUnbilled]
            FROM ${dealsSql(user, owners, BILLED_STAGES)}
            WHERE [deal].[grandTotal] > [deal].[billed]
            ORDER BY [deal].[grandTotal] - [deal].[billed] DESC, [deal].[id]
            OFFSET 0 ROWS FETCH NEXT ${BILLING_ROWS} ROWS ONLY`),
    ]);
    const nameOf = await userNames(deals.map((deal) => deal.assignedTo.trim()));
    return {
        won: { count: won.count, amount: Number(won.amount ?? 0), billed: Number(won.billed ?? 0) },
        period,
        unbilled: { count: deals[0]?.total ?? 0, amount: Number(deals[0]?.totalUnbilled ?? 0) },
        deals: deals.map((deal) => ({
            id: deal.id,
            code: deal.opportunityCode,
            organizationName: deal.organizationName,
            salesStage: deal.salesStage,
            ownerName: nameOf.get(deal.assignedTo.trim().toLowerCase()) ?? deal.assignedTo.trim(),
            amount: Number(deal.grandTotal),
            billed: Number(deal.billed),
            inProcess: Number(deal.inProcess),
            unbilled: Number(deal.grandTotal.minus(deal.billed)),
        })),
    };
}

/** What was won, billed and is still to bill, for the page's people and period. 403 for a role that doesn't list opportunities, or a person the user may not pick. */
export async function loadBilling(body: unknown, user: AuthUser): Promise<BillingDto> {
    const { people, period } = billingSchema.parse(body);
    if (!canDo(user, MODULE, 'list')) throw HttpError.forbidden('Your role doesn’t list opportunities.');
    const owners = pickedOwners(people, user);
    const range = (await pickedPeriod(period))?.range ?? null;
    return cacheService.getOrSetGuarded(viewerCacheKey('billing', user, [owners, range]), WIDGET_CACHE_SECONDS, () => readBilling(user, owners, range));
}
