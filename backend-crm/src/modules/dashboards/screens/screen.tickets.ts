import { Prisma } from '../../../generated/prisma/client.js';
import { fakeUtcToInstant } from '../../../utils/zonedTime.js';
import { col, safeJson } from '../../shared/listQuery/criteriaSql.js';
import { clockOf, type SlaStamps, type SlaTimer } from '../../sla/sla.core.js';
import { TICKET_CLOSED_STATUSES } from '../../tickets/ticket.validator.js';
import type { RecordRowDto } from './screen.types.js';

/** How an open ticket stands, judged here once: a ticket is late at the same moment on every screen and in every list. */

export type TicketTimer = SlaTimer & SlaStamps;

/** What a ticket is judged by. */
export interface TicketTimes {
    /** Its Due Date: a business wall clock stored as if UTC. */
    dueDate: Date;
    /** Its SLA timer; null while no policy covers it. */
    sla: TicketTimer | null;
}

export interface TicketStanding {
    state: 'late' | 'due' | 'paused';
    tone: RecordRowDto['tone'];
    /** The moment it goes by. */
    at: string;
}

/** A ticket is due soon this long before its moment, or from the SLA's own warning point when that comes first. */
const SOON_MS = 24 * 3_600_000;

/** The SLA clock an open ticket waits on: the first answer, then the solution. */
const nextClock = (sla: TicketTimer) =>
    (['response', 'resolve'] as const)
        .map((key) => clockOf(sla, sla, key))
        .flatMap(({ dueAt, warnAt, doneAt }) => (dueAt && !doneAt ? [{ dueAt, warnAt }] : []))
        .at(0);

/**
 * How an open ticket stands at `now` (pure). It goes by the deadline of the SLA clock it waits on, else by its Due Date,
 * and is late once that moment has passed: what counts is how long the customer waits now, so a first answer that came
 * late doesn't keep it late. A stopped clock counts only when it had run out before it was stopped.
 */
export function standingOf({ dueDate, sla }: TicketTimes, now: Date, timeZone: string): TicketStanding {
    const clock = sla ? nextClock(sla) : undefined;
    const stopped = sla?.pausedAt ?? null;
    const moment = clock && (!stopped || stopped > clock.dueAt) ? clock.dueAt : fakeUtcToInstant(dueDate, timeZone);
    const at = moment.toISOString();
    if (moment <= now) return { state: 'late', tone: 'bad', at };
    if (stopped) return { state: 'paused', tone: 'plain', at };
    const warned = Boolean(clock?.warnAt && clock.warnAt <= now);
    return { state: 'due', tone: warned || moment.getTime() - now.getTime() <= SOON_MS ? 'warn' : 'plain', at };
}

// ── When a closed ticket was closed ──────────────────────────────────────────

/** One side of an audited change of the Ticket Status. */
const statusSql = (side: 'from' | 'to'): Prisma.Sql => Prisma.sql`ISNULL(LTRIM(RTRIM(JSON_VALUE(${safeJson(col('a', 'changesJson'))}, ${Prisma.raw(`'$.ticketStatus.${side}'`)}))), '')`;
const CLOSED = Prisma.join([...TICKET_CLOSED_STATUSES]);

/**
 * SQL: `[closed].[at]`, the moment a ticket `[t]` that is closed now last became so; it goes after `FROM [dbo].[Ticket] AS [t]`.
 * The SLA clock knows that moment when it ran until then. One that was started on a closed ticket (saved again once a policy
 * covered it) only knows when that was, so the audit log is asked, as for a ticket without a clock. A ticket that was imported
 * closed has neither: it goes by its creation.
 */
export const CLOSED_AT: Prisma.Sql = Prisma.sql`
        LEFT JOIN [dbo].[TicketSla] AS [s] ON [s].[ticketId] = [t].[id] AND [s].[resolvedAt] > [s].[startedAt]
        OUTER APPLY (
            SELECT TOP 1 [a].[createdAt] AS [at]
            FROM [dbo].[AuditLog] AS [a]
            WHERE [s].[ticketId] IS NULL AND [a].[entityType] = 'Ticket' AND [a].[entityId] = [t].[id] AND [a].[changedFields] LIKE '%|ticketStatus|%'
                AND ${statusSql('to')} IN (${CLOSED}) AND ${statusSql('from')} NOT IN (${CLOSED})
            ORDER BY [a].[id] DESC
        ) AS [moved]
        CROSS APPLY (SELECT COALESCE([s].[resolvedAt], [moved].[at], [t].[createdAt]) AS [at]) AS [closed]`;
