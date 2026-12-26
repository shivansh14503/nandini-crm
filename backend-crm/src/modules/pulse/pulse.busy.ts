import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ACTIVITY_MAX_DURATION_DAYS, COMPLETED_STATUS, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '../form-configs/formConfig.defaults.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';
import type { PulseBusyKind } from './pulse.types.js';
import { businessDaySql, dayText, type DayCount } from './pulse.work.js';

/**
 * When people were in a call, in a meeting or on a visit (Pulse, CRM-688): time at work that no click shows. Read from
 * Activities by the icon of their Followup Type, which stays when an admin renames the type.
 */

const KIND_BY_ICON: Readonly<Record<string, PulseBusyKind>> = { call: 'call', meeting: 'meeting', presentation: 'meeting', visit: 'visit' };

export interface Busy {
    username: string;
    activityId: string;
    kind: PulseBusyKind;
    title: string;
    from: Date;
    to: Date;
    /** Marked as done. One that is only planned counts while its time runs. */
    done: boolean;
}

/** The icon of each Followup Type (its value in lower case). */
export async function followupIcons(): Promise<Map<string, string>> {
    const { categories } = await formConfigService.getAllConfigs(true);
    const options = categories.find((category) => category.key === FOLLOWUP_TYPE_CATEGORY_KEY)?.options ?? [];
    return new Map(options.flatMap(({ value, meta }) => (typeof meta?.icon === 'string' ? [[value.trim().toLowerCase(), meta.icon] as const] : [])));
}

interface BusyRow {
    id: string;
    subject: string;
    followupType: string;
    status: string;
    startAt: Date;
    endAt: Date;
    allDay: boolean;
    /** Its owner, or somebody invited to it. */
    person: string;
}

/** What the icons of the Followup Types say about them. */
const kindsByType = async (): Promise<Map<string, PulseBusyKind>> => new Map([...(await followupIcons())].flatMap(([type, icon]) => (KIND_BY_ICON[icon] ? [[type, KIND_BY_ICON[icon]] as const] : [])));

/** A whole-day "meeting" is a note on the calendar, a whole-day visit is a day out. */
const counts = (kind: PulseBusyKind, allDay: boolean): boolean => !allDay || kind === 'visit';

/** The rows of one person each as what kept them busy; an owner who is invited too counts once. Pure. */
export function busyOf(rows: readonly BusyRow[], kinds: ReadonlyMap<string, PulseBusyKind>, usernames: readonly string[]): Busy[] {
    const asked = new Map(usernames.map((name) => [name.trim().toLowerCase(), name]));
    const seen = new Set<string>();
    return rows.flatMap((row): Busy[] => {
        const kind = kinds.get(row.followupType.trim().toLowerCase());
        const username = asked.get(row.person.trim().toLowerCase());
        const key = `${row.id}:${username}`;
        if (!kind || !username || seen.has(key) || !counts(kind, row.allDay)) return [];
        seen.add(key);
        return [{ username, activityId: row.id, kind, title: row.subject, from: row.startAt, to: row.endAt, done: row.status === COMPLETED_STATUS }];
    });
}

/**
 * The calls, meetings and visits of `usernames` between two moments: their own, and those they are invited to and didn't
 * decline. In one joined query: a relation read by Prisma names every activity in a parameter, and a month of a team has
 * more of them than SQL Server takes.
 */
export async function busyBetween(usernames: readonly string[], from: Date, to: Date): Promise<Busy[]> {
    if (usernames.length === 0) return [];
    const kinds = await kindsByType();
    const earliest = new Date(from.getTime() - ACTIVITY_MAX_DURATION_DAYS * 86_400_000);
    const columns = Prisma.sql`[a].[id], [a].[subject], [a].[followupType], [a].[status], [a].[startAt], [a].[endAt], [a].[allDay]`;
    const inTime = Prisma.sql`[a].[isDeleted] = 0 AND [a].[status] IN (${PLANNED_STATUS}, ${COMPLETED_STATUS}) AND [a].[startAt] >= ${earliest} AND [a].[startAt] < ${to} AND [a].[endAt] > ${from}
        AND ${inJsonList(Prisma.sql`[a].[followupType]`, [...kinds.keys()])}`;
    const rows = await prisma.$queryRaw<BusyRow[]>(Prisma.sql`
        SELECT ${columns}, [a].[assignedTo] AS [person]
        FROM [dbo].[Activity] AS [a]
        WHERE ${inTime} AND ${inJsonList(Prisma.sql`[a].[assignedTo]`, usernames)}
        UNION ALL
        SELECT ${columns}, [t].[username]
        FROM [dbo].[ActivityAttendee] AS [t]
        JOIN [dbo].[Activity] AS [a] ON [a].[id] = [t].[activityId]
        WHERE ${inTime} AND [t].[kind] = 'user' AND [t].[responseStatus] <> 'declined' AND ${inJsonList(Prisma.sql`[t].[username]`, usernames)}
        ORDER BY [startAt], [id]`);
    return busyOf(rows, kinds, usernames);
}

/** Those that took place by `now`: marked as done, or running (pure). */
export const tookPlace = (busy: readonly Busy[], now: Date): Busy[] => busy.filter((one) => one.from <= now && (one.done || one.to > now));

/**
 * How many calls, meetings and visits that began between two moments took place by `now`, by person and business day: what
 * `busyBetween` and `tookPlace` would count, added up by the database.
 */
export async function busyCounts(from: Date, to: Date, now: Date, timeZone: string): Promise<(DayCount & { kind: PulseBusyKind })[]> {
    const kinds = await kindsByType();
    const columns = Prisma.sql`[a].[followupType], [a].[allDay], ${businessDaySql(Prisma.sql`[a].[startAt]`, timeZone)} AS [day]`;
    const inTime = Prisma.sql`[a].[isDeleted] = 0 AND [a].[startAt] >= ${from} AND [a].[startAt] < ${to} AND [a].[startAt] <= ${now} AND [a].[endAt] > ${from}
        AND ([a].[status] = ${COMPLETED_STATUS} OR ([a].[status] = ${PLANNED_STATUS} AND [a].[endAt] > ${now})) AND ${inJsonList(Prisma.sql`[a].[followupType]`, [...kinds.keys()])}`;
    const rows = await prisma.$queryRaw<(DayCount & { followupType: string; allDay: boolean })[]>(Prisma.sql`
        SELECT [b].[username], [b].[followupType], [b].[allDay], ${dayText('b')} AS [day], COUNT(*) AS [count]
        FROM (
            SELECT [a].[assignedTo] AS [username], ${columns}
            FROM [dbo].[Activity] AS [a]
            WHERE ${inTime}
            UNION ALL
            SELECT [t].[username], ${columns}
            FROM [dbo].[ActivityAttendee] AS [t]
            JOIN [dbo].[Activity] AS [a] ON [a].[id] = [t].[activityId]
            WHERE ${inTime} AND [t].[kind] = 'user' AND [t].[responseStatus] <> 'declined' AND [t].[username] <> [a].[assignedTo]
        ) AS [b]
        GROUP BY [b].[username], [b].[followupType], [b].[allDay], [b].[day]`);
    return rows.flatMap(({ followupType, allDay, ...row }) => {
        const kind = kinds.get(followupType.trim().toLowerCase());
        return kind && counts(kind, allDay) ? [{ ...row, kind }] : [];
    });
}

/** The one that runs at `now` and began last (pure). */
export const runningAt = (busy: readonly Busy[], now: Date): Busy | null => busy.filter((one) => one.from <= now && one.to > now).at(-1) ?? null;
