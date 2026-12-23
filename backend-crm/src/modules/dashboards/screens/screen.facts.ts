import { Prisma } from '../../../generated/prisma/client.js';
import { CLOSED_WON_STAGE } from '../../opportunities/opportunity.closedWon.js';
import { col } from '../../shared/listQuery/criteriaSql.js';
import { dayOfSql, onDaysSql, seenSql, type Asked } from './screen.context.js';
import type { DaysDto } from './screen.types.js';

/** The sets (screen.tally.ts) that more than one screen counts: Sales and Team show the same wins and the same new leads. */

/** Deals won on `days`: at Closed Won, by Closed Won On, worth their Grand Total. */
export const wonRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [o].[id], [o].[closedWonAt] AS [at], ${dayOfSql(col('o', 'closedWonAt'), asked.clock)} AS [day], [o].[grandTotal] AS [amount],
        [o].[assignedTo] AS [owner], [o].[leadSource] AS [source], [o].[productCategoryJson] AS [categories]
    FROM [dbo].[Opportunity] AS [o]
    WHERE [o].[isDeleted] = 0 AND [o].[salesStage] = ${CLOSED_WON_STAGE} AND ${onDaysSql(col('o', 'closedWonAt'), days, asked.clock)} AND ${seenSql(asked, 'opportunities', 'o')}`;

/** Leads created on `days`. */
export const leadRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [l].[id], [l].[createdAt] AS [at], ${dayOfSql(col('l', 'createdAt'), asked.clock)} AS [day], CAST(NULL AS DECIMAL(18, 2)) AS [amount],
        [l].[assignedTo] AS [owner], [l].[leadSource] AS [source], [l].[productCategoryJson] AS [categories]
    FROM [dbo].[Lead] AS [l]
    WHERE [l].[isDeleted] = 0 AND ${onDaysSql(col('l', 'createdAt'), days, asked.clock)} AND ${seenSql(asked, 'leads', 'l')}`;
