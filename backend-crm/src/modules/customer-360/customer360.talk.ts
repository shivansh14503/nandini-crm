import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import { FOLLOW_UP_ORIGIN } from '../activities/activity.access.js';
import { COMPLETED_STATUS } from '../activities/activity.schedule.js';
import { followupTypes, unreachedResponses, type Customer } from './customer360.scope.js';
import type { Clock, Configs } from '../dashboards/screens/screen.context.js';
import type { People } from '../dashboards/screens/screen.people.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';
import type { Talk360 } from './customer360.types.js';

/**
 * When somebody of ours last talked with the customer. A talk is a completed activity (a call, a meeting, a visit, a chat; not a
 * task, a note or an email) in which somebody was reached, or a ticket they called or came in about. It is a fact about the
 * customer, so it counts for every viewer alike, also where they can't open the record of it.
 */

/** Ticket sources nobody of ours talks through. */
export const SILENT_TICKET_SOURCES = ['Email', 'Web Portal'] as const;

/** A talk as found: `owner` as stored (an Assigned To may hold several usernames). */
export interface FoundTalk {
    organizationId: string;
    contactId: string | null;
    module: 'activities' | 'tickets';
    id: string;
    at: Date;
    owner: string | null;
}

/**
 * When an activity took place: at its start, or when it was completed if that was earlier. A follow-up is completed as it is
 * made, whatever day it was planned for.
 */
export const heldAtSql = (alias: string): Prisma.Sql => {
    const a = Prisma.raw(`[${alias}]`);
    return Prisma.sql`CASE WHEN ${a}.[completedAt] IS NOT NULL AND (${a}.[origin] = ${FOLLOW_UP_ORIGIN} OR ${a}.[startAt] IS NULL OR ${a}.[completedAt] < ${a}.[startAt]) THEN ${a}.[completedAt] ELSE ISNULL(${a}.[startAt], ${a}.[createdAt]) END`;
};

/** Every talk with the customers `organizations` picks, once for each person there who took part: `organizationId, contactId, module, id, at, owner`. */
function talkRows(organizations: Prisma.Sql, configs: Configs): Prisma.Sql {
    const { talks } = followupTypes(configs);
    const unreached = unreachedResponses(configs);
    const reached = unreached.length ? Prisma.sql`AND ([a].[customerResponse] IS NULL OR NOT ${inJsonList(Prisma.sql`[a].[customerResponse]`, unreached)})` : Prisma.empty;
    const held = Prisma.sql`[a].[isDeleted] = 0 AND [a].[status] = ${COMPLETED_STATUS} AND ${inJsonList(Prisma.sql`[a].[followupType]`, talks)} ${reached}`;
    return Prisma.sql`
        SELECT [a].[organizationId], [who].[contactId], 'activities' AS [module], [a].[id], ${heldAtSql('a')} AS [at], [a].[assignedTo] AS [owner]
        FROM [dbo].[Activity] AS [a]
        CROSS APPLY (
            SELECT [a].[contactId] AS [contactId]
            UNION
            SELECT [w].[contactId] FROM [dbo].[ActivityAttendee] AS [w] WHERE [w].[activityId] = [a].[id] AND [w].[contactId] IS NOT NULL
        ) AS [who]
        WHERE ${held} AND [a].[organizationId] IN (${organizations})
        UNION ALL
        SELECT [t].[organizationId], [t].[contactId], 'tickets', [t].[id], [t].[createdAt], [t].[createdBy]
        FROM [dbo].[Ticket] AS [t]
        WHERE [t].[isDeleted] = 0 AND [t].[source] NOT IN (${Prisma.join([...SILENT_TICKET_SOURCES])}) AND [t].[organizationId] IN (${organizations})`;
}

/** The last talk with the customer, and with each person there (by contact id). */
export async function lastTalks({ id, clock }: Pick<Customer, 'id' | 'clock'>, configs: Configs): Promise<{ last: FoundTalk | null; byContact: Map<string, FoundTalk> }> {
    const rows = await prisma.$queryRaw<FoundTalk[]>(Prisma.sql`
        SELECT [r].[organizationId], [r].[contactId], [r].[module], [r].[id], [r].[at], [r].[owner]
        FROM (
            SELECT [r].*, ROW_NUMBER() OVER (PARTITION BY [r].[contactId] ORDER BY [r].[at] DESC, [r].[id]) AS [place]
            FROM (${talkRows(Prisma.sql`${id}`, configs)}) AS [r]
            WHERE [r].[at] <= ${clock.now}
        ) AS [r]
        WHERE [r].[place] = 1
        ORDER BY [r].[at] DESC`);
    return { last: rows[0] ?? null, byContact: new Map(rows.flatMap((row) => (row.contactId ? [[row.contactId, row] as const] : []))) };
}

const EVERY_ORGANIZATION = Prisma.sql`SELECT [g].[id] FROM [dbo].[Organization] AS [g] WHERE [g].[isDeleted] = 0`;

/** Who of ours talked with which organization since `from`: how often since `recently`, and when last. `owner` is as stored. */
export const talkers = ({ now }: Pick<Clock, 'now'>, configs: Configs, from: Date, recently: Date): Promise<{ organizationId: string; owner: string; recent: number; last: Date }[]> =>
    prisma.$queryRaw(Prisma.sql`
        SELECT [r].[organizationId], [r].[owner], COUNT(DISTINCT CASE WHEN [r].[at] >= ${recently} THEN [r].[module] + ':' + [r].[id] END) AS [recent], MAX([r].[at]) AS [last]
        FROM (${talkRows(EVERY_ORGANIZATION, configs)}) AS [r]
        WHERE [r].[at] >= ${from} AND [r].[at] <= ${now} AND [r].[owner] <> ''
        GROUP BY [r].[organizationId], [r].[owner]`);

/** The business day of the last talk with each organization that had one, or with one of them, and with each person there. */
export async function talkDays(clock: Clock, configs: Configs, only?: string): Promise<Map<string, { last: string; byContact: Map<string, string> }>> {
    const organizations = only === undefined ? EVERY_ORGANIZATION : Prisma.sql`${only}`;
    const rows = await prisma.$queryRaw<{ organizationId: string; contactId: string | null; at: Date }[]>(Prisma.sql`
        SELECT [r].[organizationId], [r].[contactId], MAX([r].[at]) AS [at]
        FROM (${talkRows(organizations, configs)}) AS [r]
        WHERE [r].[at] <= ${clock.now}
        GROUP BY [r].[organizationId], [r].[contactId]
        ORDER BY [at] DESC`);
    return new Map(
        [...Map.groupBy(rows, ({ organizationId }) => organizationId)].map(([id, theirs]) => {
            const byContact = theirs.flatMap(({ contactId, at }) => (contactId ? [[contactId, zonedDayOf(at, clock.timeZone)] as const] : []));
            return [id, { last: zonedDayOf(theirs[0].at, clock.timeZone), byContact: new Map(byContact) }];
        }),
    );
}

export const talkOf = (found: FoundTalk | null | undefined, people: Pick<People, 'ownerOf'>, { timeZone }: Pick<Clock, 'timeZone'>): Talk360 | null =>
    found ? { module: found.module, id: found.id, at: found.at.toISOString(), day: zonedDayOf(found.at, timeZone), person: people.ownerOf(found.owner) } : null;
