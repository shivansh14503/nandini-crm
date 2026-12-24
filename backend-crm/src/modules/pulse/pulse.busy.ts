import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ACTIVITY_MAX_DURATION_DAYS, COMPLETED_STATUS, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '../form-configs/formConfig.defaults.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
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

/** The calls, meetings and visits of `usernames` between two moments: their own, and those they are invited to and didn't decline. */
export async function busyBetween(usernames: readonly string[], from: Date, to: Date): Promise<Busy[]> {
    if (usernames.length === 0) return [];
    const kinds = new Map([...(await followupIcons())].flatMap(([type, icon]) => (KIND_BY_ICON[icon] ? [[type, KIND_BY_ICON[icon]] as const] : [])));
    const invited = { kind: 'user', username: { in: [...usernames] }, responseStatus: { not: 'declined' } } as const satisfies Prisma.ActivityAttendeeWhereInput;
    const rows = await prisma.activity.findMany({
        where: {
            isDeleted: false,
            status: { in: [PLANNED_STATUS, COMPLETED_STATUS] },
            followupType: { in: [...kinds.keys()] },
            startAt: { gte: new Date(from.getTime() - ACTIVITY_MAX_DURATION_DAYS * 86_400_000), lt: to },
            endAt: { gt: from },
            OR: [{ assignedTo: { in: [...usernames] } }, { attendees: { some: invited } }],
        },
        select: { id: true, subject: true, followupType: true, status: true, startAt: true, endAt: true, allDay: true, assignedTo: true, attendees: { where: invited, select: { username: true } } },
        orderBy: { startAt: 'asc' },
    });
    const asked = new Map(usernames.map((name) => [name.trim().toLowerCase(), name]));
    return rows.flatMap((row) => {
        const kind = kinds.get(row.followupType.trim().toLowerCase());
        // A whole-day "meeting" is a note on the calendar, a whole-day visit is a day out.
        if (!kind || !row.startAt || !row.endAt || (row.allDay && kind !== 'visit')) return [];
        const people = new Set([row.assignedTo, ...row.attendees.map((guest) => guest.username ?? '')].map((name) => name.trim().toLowerCase()));
        return [...people].flatMap((name): Busy[] => {
            const username = asked.get(name);
            return username ? [{ username, activityId: row.id, kind, title: row.subject, from: row.startAt!, to: row.endAt!, done: row.status === COMPLETED_STATUS }] : [];
        });
    });
}

/** Those that took place by `now`: marked as done, or running (pure). */
export const tookPlace = (busy: readonly Busy[], now: Date): Busy[] => busy.filter((one) => one.from <= now && (one.done || one.to > now));
/** The one that runs at `now` and began last (pure). */
export const runningAt = (busy: readonly Busy[], now: Date): Busy | null => busy.filter((one) => one.from <= now && one.to > now).at(-1) ?? null;
