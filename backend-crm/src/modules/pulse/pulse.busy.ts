import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ACTIVITY_MAX_DURATION_DAYS, COMPLETED_STATUS, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '../form-configs/formConfig.defaults.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';
import type { PulseBusyKind } from './pulse.types.js';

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

/** The rows of one person each as what kept them busy; an owner who is invited too counts once. Pure. */
export function busyOf(rows: readonly BusyRow[], kinds: ReadonlyMap<string, PulseBusyKind>, usernames: readonly string[]): Busy[] {
    const asked = new Map(usernames.map((name) => [name.trim().toLowerCase(), name]));
    const seen = new Set<string>();
    return rows.flatMap((row): Busy[] => {
        const kind = kinds.get(row.followupType.trim().toLowerCase());
        const username = asked.get(row.person.trim().toLowerCase());
        const key = `${row.id}:${username}`;
        // A whole-day "meeting" is a note on the calendar, a whole-day visit is a day out.
        if (!kind || !username || seen.has(key) || (row.allDay && kind !== 'visit')) return [];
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
    const kinds = new Map([...(await followupIcons())].flatMap(([type, icon]) => (KIND_BY_ICON[icon] ? [[type, KIND_BY_ICON[icon]] as const] : [])));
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
/** The one that runs at `now` and began last (pure). */
export const runningAt = (busy: readonly Busy[], now: Date): Busy | null => busy.filter((one) => one.from <= now && one.to > now).at(-1) ?? null;
