import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { clockAt } from '../dashboards/screens/screen.context.js';
import { formatDay, joinParts } from '../notifications/notification.format.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { sees, sightOf } from './pulse.access.js';
import { DASHBOARD_ENTITY_MODULE } from './pulse.links.js';
import { peopleOf, type PulseUser } from './pulse.people.js';
import { recordNames } from './pulse.records.js';
import { loadPulse } from './pulse.setting.js';
import { openWorkOf, workOf, type PersonWork } from './pulse.work.js';

/**
 * The Remind button (Pulse, CRM-688): asks somebody to look at their work, or at one open record of theirs, as a
 * notification. It says what is due and late, never how active they were. Who was reminded isn't reminded of the same again
 * for two hours, by whomever, so three managers looking at the same screen don't send three.
 */

export const REMIND_AGAIN_MS = 2 * 3_600_000;
const KIND = 'pulse_reminder';

export const remindSchema = z.object({
    /** Null = their work in general. */
    record: z.object({ module: z.enum(['activities', 'leads', 'opportunities', 'tickets']), id: z.string().trim().min(1).max(50) }).nullish(),
});

export interface RemindDto {
    remindedAt: string;
}

const lower = (name: string) => name.trim().toLowerCase();

const recent = (usernames: readonly string[], now: Date) => ({ kind: KIND, username: { in: [...usernames] }, createdAt: { gt: new Date(now.getTime() - REMIND_AGAIN_MS) } });

/** When each of `usernames` was last reminded of their work in general, as far as they aren't reminded again yet (names in lower case). */
export async function lastReminders(usernames: readonly string[], now: Date): Promise<Map<string, Date>> {
    if (usernames.length === 0) return new Map();
    const rows = await prisma.notification.groupBy({ by: ['username'], where: { ...recent(usernames, now), entityModule: DASHBOARD_ENTITY_MODULE }, _max: { createdAt: true } });
    return new Map(rows.flatMap((row) => (row._max.createdAt ? [[lower(row.username), row._max.createdAt] as const] : [])));
}

/** The same for each record of one person, by `module:id`. */
export async function recordReminders(username: string, now: Date): Promise<Map<string, Date>> {
    const rows = await prisma.notification.findMany({
        where: { ...recent([username], now), entityModule: { not: DASHBOARD_ENTITY_MODULE } },
        select: { entityModule: true, entityId: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
    });
    return new Map(rows.map((row) => [`${row.entityModule}:${row.entityId}`, row.createdAt]));
}

/** What a reminder of somebody's work in general says. Pure. */
export function reminderText(work: PersonWork | undefined, today: string): string {
    const due = work?.days.get(today);
    const left = (due?.total ?? 0) - (due?.done ?? 0);
    const parts = [work?.late ? `${work.late} late` : null, left > 0 ? `${left} due today and still open` : null];
    return parts.some(Boolean) ? `Your follow-ups, tasks and tickets: ${joinParts(parts)}.` : 'Please open the CRM and look at your work for today.';
}

async function aboutWork(username: string, now: Date): Promise<Pick<NotificationInput, 'body' | 'entityModule' | 'entityId'>> {
    const clock = clockAt(now);
    const work = await workOf([username], clock.day, clock.day, clock);
    return { body: reminderText(work.get(lower(username)), clock.day), entityModule: DASHBOARD_ENTITY_MODULE, entityId: null };
}

/** The record must be open work of the person: nobody is sent a link to something that isn't theirs to do. */
async function aboutRecord({ module, id }: { module: string; id: string }, { person, id: userId }: PulseUser, now: Date): Promise<Pick<NotificationInput, 'body' | 'entityModule' | 'entityId'>> {
    const item = (await openWorkOf(person.username, clockAt(now))).find((one) => one.module === module && one.id === id);
    if (!item) throw HttpError.badRequest('This is done or moved by now. Refresh the page.');
    // Named as the person sees it: they are who reads it.
    const [names, formats] = await Promise.all([recordNames([item], { id: userId, username: person.username, role: person.role }), companyFormatsService.load()]);
    const due = `due ${formatDay(item.due, formats)}`;
    const { name } = names(module, id);
    return { body: name ? `${name}, ${due}.` : `Something of yours was ${due}.`, entityModule: module, entityId: id };
}

/** POST /api/pulse/people/:username/remind. */
export async function remind(username: string, body: unknown, viewer: AuthUser, now = new Date()): Promise<RemindDto> {
    const { record } = remindSchema.parse(body ?? {});
    const { enabled, access } = await loadPulse();
    const sight = sightOf(viewer, access);
    if (!enabled || !sees(sight, username)) throw HttpError.forbidden('You can remind the people who report to you.');
    if (lower(username) === lower(viewer.username)) throw HttpError.badRequest('You can’t remind yourself.');
    const [user] = await peopleOf(sight, username);
    if (!user) throw HttpError.notFound('This person is no longer active in the CRM.');

    const before = record ? (await recordReminders(username, now)).get(`${record.module}:${record.id}`) : (await lastReminders([username], now)).get(lower(username));
    if (before) return { remindedAt: before.toISOString() };

    const about = record ? await aboutRecord(record, user, now) : await aboutWork(user.person.username, now);
    const sender = await prisma.user.findUnique({ where: { id: viewer.id }, select: { fullName: true } });
    await notify([
        {
            username: user.person.username,
            kind: KIND,
            title: `Reminder from ${sender?.fullName.trim() || viewer.username}`,
            ...about,
            actor: viewer.username,
            // Two managers pressing in the same minute send one.
            dedupeKey: [KIND, lower(username), about.entityModule, about.entityId ?? '', now.toISOString().slice(0, 16)].join(':'),
        },
    ]);
    return { remindedAt: now.toISOString() };
}
