import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuditEntityType } from '../../services/auditCatalog.js';
import { toDateOnly } from '../../utils/mappers.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { NOTE_TYPE, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';

/**
 * The open leads and opportunities nothing has happened on for days (Pulse, CRM-715). What counts is a change by a person,
 * an activity, an email sent from the record or logged from a mailbox and, for an opportunity, a quotation; not what the
 * CRM does by itself, such as a lead's Rating that ages overnight. A follow-up that is planned, or was due within those
 * days, keeps a record off the list: until then it is only late.
 *
 * Unlike the dashboards' quiet deals (sales.screen.ts) it is about the people a manager sees, not the records in their own
 * lists, and has the records whose follow-up went by long ago too.
 */

/** Untouched for how many days. */
export const NEGLECTED_DAYS = [7, 14, 30, 60, 90] as const;
const LEAST = NEGLECTED_DAYS[0];

export type NeglectedModule = 'leads' | 'opportunities';

export interface Neglected {
    module: NeglectedModule;
    id: string;
    /** Usernames in lower case. */
    owners: string[];
    /** The business day of the last that happened on it, or of its last follow-up when that is later. */
    since: string;
    /** The day its last follow-up was due; null when none was planned. */
    missed: string | null;
    stage: string;
    amount: number | null;
}

interface NeglectedRecord {
    module: NeglectedModule;
    id: string;
    owner: string | null;
    touchedAt: Date;
    nextFollowupDate: Date | null;
    plannedAt: Date | null;
    stage: string | null;
    amount: Prisma.Decimal | null;
}

interface Source {
    module: NeglectedModule;
    table: Prisma.Sql;
    entity: AuditEntityType;
    stage: Prisma.Sql;
    amount: Prisma.Sql;
    open: Prisma.Sql;
    /** More that counts as something happening on it, each a moment. */
    also: Prisma.Sql;
}

/** Pure: what a record that was found says. */
export function neglectedOf({ module, id, owner, touchedAt, nextFollowupDate, plannedAt, stage, amount }: NeglectedRecord, timeZone: string): Neglected {
    const touched = zonedDayOf(touchedAt, timeZone);
    const due = [nextFollowupDate && toDateOnly(nextFollowupDate), plannedAt && zonedDayOf(plannedAt, timeZone)].filter((day): day is string => Boolean(day)).sort();
    const missed = due.at(-1) ?? null;
    return { module, id, owners: splitOwners(owner), since: missed !== null && missed > touched ? missed : touched, missed, stage: stage?.trim() ?? '', amount: amount === null ? null : Number(amount) };
}

/** The open records of one module nothing has happened on since before `cutoffDay`; `id` asks for one of them. */
function neglectedSql({ module, table, entity, stage, amount, open, also }: Source, cutoffDay: string, timeZone: string, id?: string): Prisma.Sql {
    const cutoff = zonedStartOfDay(cutoffDay, timeZone);
    const planned = Prisma.sql`[p].[relatedModule] = ${module} AND [p].[relatedId] = [r].[id] AND [p].[isDeleted] = 0 AND [p].[status] = ${PLANNED_STATUS} AND [p].[followupType] <> ${NOTE_TYPE}`;
    return Prisma.sql`
        SELECT ${module} AS [module], [r].[id], [r].[assignedTo] AS [owner], [t].[at] AS [touchedAt], [r].[nextFollowupDate], ${stage} AS [stage], ${amount} AS [amount],
            (SELECT MAX([p].[startAt]) FROM [dbo].[Activity] AS [p] WHERE ${planned}) AS [plannedAt]
        FROM ${table} AS [r]
        CROSS APPLY (
            SELECT MAX([v].[at]) AS [at]
            FROM (VALUES
                (CASE WHEN [r].[updatedAt] < ${cutoff} THEN [r].[updatedAt] ELSE ISNULL((
                    SELECT TOP 1 [l].[createdAt] FROM [dbo].[AuditLog] AS [l]
                    WHERE [l].[entityType] = ${entity} AND [l].[entityId] = [r].[id] AND [l].[category] = 'DATA' AND ([l].[source] IS NULL OR [l].[source] <> 'JOB')
                    ORDER BY [l].[id] DESC
                ), [r].[updatedAt]) END),
                ((SELECT MAX([a].[updatedAt]) FROM [dbo].[Activity] AS [a] WHERE [a].[relatedModule] = ${module} AND [a].[relatedId] = [r].[id] AND [a].[isDeleted] = 0)),
                ((SELECT MAX([e].[createdAt]) FROM [dbo].[RecordEmail] AS [e] WHERE [e].[module] = ${module} AND [e].[recordId] = [r].[id])),
                ((SELECT MAX([m].[sentAt]) FROM [dbo].[LoggedEmailLink] AS [m] WHERE [m].[module] = ${module} AND [m].[recordId] = [r].[id]))
                ${also}
            ) AS [v]([at])
        ) AS [t]
        WHERE [r].[isDeleted] = 0 AND ${open} AND [r].[createdAt] < ${cutoff} AND [t].[at] < ${cutoff}
            AND ([r].[nextFollowupDate] IS NULL OR [r].[nextFollowupDate] < ${cutoffDay})
            AND NOT EXISTS (SELECT 1 FROM [dbo].[Activity] AS [p] WHERE ${planned} AND [p].[startAt] >= ${cutoff})
            ${id === undefined ? Prisma.empty : Prisma.sql`AND [r].[id] = ${id}`}`;
}

async function sources(): Promise<Record<NeglectedModule, Source>> {
    const { closingStatuses } = await loadRatingConfig(prisma);
    return {
        leads: { module: 'leads', table: Prisma.sql`[dbo].[Lead]`, entity: 'Lead', stage: Prisma.sql`[r].[status]`, amount: Prisma.sql`CAST(NULL AS DECIMAL(18, 2))`, open: Prisma.sql`NOT ${inJsonList(Prisma.sql`[r].[status]`, [...closingStatuses])}`, also: Prisma.empty },
        opportunities: {
            module: 'opportunities',
            table: Prisma.sql`[dbo].[Opportunity]`,
            entity: 'Opportunity',
            stage: Prisma.sql`[r].[salesStage]`,
            amount: Prisma.sql`[r].[grandTotal]`,
            open: Prisma.sql`NOT ${inJsonList(Prisma.sql`[r].[salesStage]`, CLOSED_SALES_STAGES)}`,
            also: Prisma.sql`, ((SELECT MAX([q].[updatedAt]) FROM [dbo].[Quotation] AS [q] WHERE [q].[opportunityId] = [r].[id] AND [q].[isDeleted] = 0))`,
        },
    };
}

/** The day something had to happen after, for a record not to be neglected for `days`. */
export const cutoffDayOf = (today: string, days: number) => addDays(today, 1 - days);

/** Everybody's records, whoever asks: who sees which is told apart afterwards, and names aren't among them. */
const SHARED_MS = 60_000;
const shared = sharedRead<{ records: Neglected[]; at: Date }>(SHARED_MS);

export const everyNeglected = (clock: Clock) =>
    shared(clock.day, async () => {
        const from = Object.values(await sources());
        const found = await Promise.all(from.map((source) => prisma.$queryRaw<NeglectedRecord[]>(neglectedSql(source, cutoffDayOf(clock.day, LEAST), clock.timeZone))));
        return { records: found.flat().map((record) => neglectedOf(record, clock.timeZone)), at: clock.now };
    });

/** One record of a person, when nothing has happened on it for at least the fewest days one can ask for; else null. */
export async function neglectedRecord(module: NeglectedModule, id: string, username: string, clock: Clock): Promise<Neglected | null> {
    const source = (await sources())[module];
    const [found] = await prisma.$queryRaw<NeglectedRecord[]>(neglectedSql(source, cutoffDayOf(clock.day, LEAST), clock.timeZone, id));
    const record = found ? neglectedOf(found, clock.timeZone) : null;
    return record?.owners.includes(username.trim().toLowerCase()) ? record : null;
}
