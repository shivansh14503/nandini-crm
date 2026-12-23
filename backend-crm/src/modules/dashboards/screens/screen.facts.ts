import { Prisma } from '../../../generated/prisma/client.js';
import { activityAccessSql } from '../../activities/activity.listQuery.js';
import { COMPLETED_STATUS } from '../../activities/activity.schedule.js';
import { CLOSED_WON_STAGE } from '../../opportunities/opportunity.closedWon.js';
import { col } from '../../shared/listQuery/criteriaSql.js';
import { dayOfSql, narrowedSql, onDaysSql, seenSql, type Asked } from './screen.context.js';
import type { DaysDto } from './screen.types.js';

/** The sets (screen.tally.ts) that more than one place counts: Sales, Team and everybody's own goals show the same wins, new leads and activities done. */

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

/** Activities done on `days`: Completed ones, by their start, as goals count them. A note has no start and never counts. */
export const doneRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [a].[id], [a].[startAt] AS [at], ${dayOfSql(col('a', 'startAt'), asked.clock)} AS [day], CAST(NULL AS DECIMAL(18, 2)) AS [amount], [a].[assignedTo] AS [owner]
    FROM [dbo].[Activity] AS [a]
    WHERE [a].[isDeleted] = 0 AND [a].[status] = ${COMPLETED_STATUS} AND ${onDaysSql(col('a', 'startAt'), days, asked.clock)}
        AND ${activityAccessSql(asked.user, 'list')} AND ${narrowedSql(asked, 'activities', 'a')}`;
