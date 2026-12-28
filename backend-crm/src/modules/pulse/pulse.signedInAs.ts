import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { moduleLabel } from '../audit/auditAdmin.present.js';
import { IMPERSONATION_MAX_SECONDS } from '../auth/impersonation.service.js';
import { sessionService } from '../auth/session.service.js';
import { sameName, sees, sightOf, type Sight } from './pulse.access.js';
import { asked, daysQuerySchema, momentsOf } from './pulse.asked.js';
import { changedFields, changeMoment, changesById, onePerRequest, presentEvents } from './pulse.events.js';
import { listedPeople, teamsOf } from './pulse.people.js';
import { presentTaken, takenBetween, takenMoment } from './pulse.taken.js';
import type { PulseChangedField, PulseListedPerson, PulseMoment, PulsePersonDay, PulseSignedInAs, PulseSignedInAsList, PulseSignedInAsMoment } from './pulse.types.js';
import { noteView } from './pulse.views.js';

/**
 * Who was signed in as whom ("Sign in as" in Admin › Users, auth/impersonation.service.ts) and what they did then (Pulse,
 * CRM-742), from the audit log: Pulse › Signed in as, and the pages of both people. Told only to who sees both of them, so
 * nobody learns that somebody above them was in an account, their own included.
 */

const PAGE = 20;
/** On a person's page: the newest. */
const OF_PERSON = 50;
/** Told of each time one by one, the newest. */
const MOMENTS_TOLD = 100;
/** An import can write thousands of entries in one request. */
const CHANGES_COUNTED = 50_000;
const MAX_MS = IMPERSONATION_MAX_SECONDS * 1000;
/** An entry may be written a little after what it is about. */
const LATE_MS = 5 * 60_000;

export const signedInAsQuerySchema = daysQuerySchema('last_30_days').and(
    z.object({
        /** Username of who it was. */
        by: z.string().trim().min(1).max(50).optional(),
        /** Username of whose account it was. */
        as: z.string().trim().min(1).max(50).optional(),
        offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    }),
);

const lower = (name: string) => name.trim().toLowerCase();

// ── Pure ─────────────────────────────────────────────────────────────────────

/** An entry of the audit log about a "Sign in as" session: that it began, or that they went back to their own account. */
export interface SignInAsEntry {
    id: bigint;
    createdAt: Date;
    changedBy: string;
    actorId: number | null;
    /** Their own sign-in session. */
    sessionId: string | null;
    changesJson: string | null;
}

export interface SignedInAsTime {
    id: bigint;
    /** The session in the other account: what was done then has it too. */
    sessionId: string;
    by: string;
    byId: number | null;
    ownSessionId: string | null;
    as: string;
    asId: number;
    from: Date;
    /** When they went back. */
    to: Date | null;
    /** It was over by then at the latest. */
    endsBy: Date;
}

const saidSchema = z.object({ asUsername: z.string(), asUserId: z.number(), sessionId: z.string(), expiresAt: z.iso.datetime().optional() });
/** What an entry says; undefined for one that can't be read. */
const saidIn = ({ changesJson }: SignInAsEntry) => {
    try {
        return saidSchema.safeParse(JSON.parse(changesJson ?? '')).data;
    } catch {
        return undefined;
    }
};

/** Each time somebody was signed in as somebody else, with its end when they went back themselves; the newest first. */
export function timesOf(starts: readonly SignInAsEntry[], ends: readonly SignInAsEntry[]): SignedInAsTime[] {
    const endOf = new Map(ends.map((end) => [saidIn(end)?.sessionId, end.createdAt]));
    return starts
        .flatMap((start) => {
            const said = saidIn(start);
            if (!said) return [];
            const from = start.createdAt;
            const to = endOf.get(said.sessionId) ?? null;
            const endsBy = to ?? (said.expiresAt ? new Date(said.expiresAt) : new Date(from.getTime() + MAX_MS));
            return [{ id: start.id, sessionId: said.sessionId, by: start.changedBy, byId: start.actorId, ownSessionId: start.sessionId, as: said.asUsername, asId: said.asUserId, from, to, endsBy }];
        })
        .sort((a, b) => (a.id < b.id ? 1 : -1));
}

/** Whether somebody may know of it: only who sees both people. */
export const mayKnow =
    (sight: Sight) =>
    ({ by, as }: Pick<SignedInAsTime, 'by' | 'as'>): boolean =>
        sees(sight, by) && sees(sight, as);

/** Who is named how often, the most first. */
export function howOften(usernames: readonly string[], people: ReadonlyMap<string, PulseListedPerson>): PulseSignedInAsList['by'] {
    return [...Map.groupBy(usernames, lower)]
        .flatMap(([name, same]) => {
            const person = people.get(name);
            return person ? [{ ...person, count: same.length }] : [];
        })
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ── Reading ──────────────────────────────────────────────────────────────────

const ENTRY = { id: true, createdAt: true, changedBy: true, actorId: true, sessionId: true, changesJson: true } as const;

/** The times that began between two moments and `sight` may know of. */
async function timesBetween(from: Date, to: Date, sight: Sight): Promise<SignedInAsTime[]> {
    if (sight.kind === 'nobody') return [];
    const [starts, ends] = await Promise.all([
        prisma.auditLog.findMany({ where: { action: 'IMPERSONATE_START', createdAt: { gte: from, lt: to } }, select: ENTRY }),
        prisma.auditLog.findMany({ where: { action: 'IMPERSONATE_END', createdAt: { gte: from, lt: new Date(to.getTime() + MAX_MS + LATE_MS) } }, select: ENTRY }),
    ]);
    return timesOf(starts, ends).filter(mayKnow(sight));
}

/** Whether they are still signed in as the other one: nobody ended that session, nor their own. */
async function isOn({ to, endsBy, asId, sessionId, byId, ownSessionId }: SignedInAsTime, now: Date): Promise<boolean> {
    if (to || endsBy <= now) return false;
    const live = await Promise.all([sessionService.isActive(asId, sessionId, { touch: false }), byId !== null && ownSessionId ? sessionService.isActive(byId, ownSessionId, { touch: false }) : null]);
    return !live.includes(false);
}

type Done = Pick<PulseSignedInAs, 'changes' | 'taken' | 'moments'>;

/** What was done in each of `times`, by session: records and settings that were changed, and what was taken out of the CRM. */
async function doneIn(times: readonly SignedInAsTime[], viewer: AuthUser): Promise<Map<string, Done>> {
    if (times.length === 0) return new Map();
    const sessionIds = times.map(({ sessionId }) => sessionId);
    const usernames = [...new Set(times.map(({ by }) => by))];
    const from = new Date(Math.min(...times.map((time) => time.from.getTime())));
    const to = new Date(Math.max(...times.map(({ endsBy }) => endsBy.getTime())) + LATE_MS);
    const changed: Prisma.AuditLogWhereInput = {
        impersonatedBy: { in: usernames },
        createdAt: { gte: from, lt: to },
        sessionId: { in: sessionIds },
        category: { in: ['DATA', 'CONFIG'] },
        // Told with what they took out.
        action: { not: 'PDF_GENERATED' },
        OR: [{ source: null }, { source: { not: 'JOB' } }],
    };
    const [changes, taken] = await Promise.all([
        prisma.auditLog.findMany({ where: changed, select: { id: true, createdAt: true, requestId: true, module: true, route: true, sessionId: true }, orderBy: { id: 'desc' }, take: CHANGES_COUNTED }).then(onePerRequest),
        takenBetween({ usernames, sessionIds }, from, to, { take: CHANGES_COUNTED }),
    ]);
    const [changesIn, takenIn] = [Map.groupBy(changes, (row) => row.sessionId), Map.groupBy(taken, (row) => row.sessionId)];
    const newestIn = new Map(sessionIds.map((id) => [id, [...(changesIn.get(id) ?? []), ...(takenIn.get(id) ?? [])].map((row) => row.id).sort((a, b) => (a < b ? 1 : -1)).slice(0, MOMENTS_TOLD)]));
    const newest = new Set([...newestIn.values()].flat());
    const isTold = ({ id }: { id: bigint }) => newest.has(id);
    const rows = await changesById(changes.filter(isTold).map(({ id }) => id));
    const [events, fields, files] = await Promise.all([presentEvents(rows, viewer), changedFields(rows), presentTaken(taken.filter(isTold), viewer)]);
    // A setting has no record, only the part of the admin panel it is in.
    const settings = new Map(rows.flatMap(({ id, category, module }) => (category === 'CONFIG' ? [[String(id), moduleLabel(module)] as const] : [])));
    const told = (id: string, moment: PulseMoment, changedThen: PulseChangedField[] = []): [string, PulseSignedInAsMoment] => [id, { ...moment, fields: changedThen }];
    const moments = new Map([
        ...events.map((event) => {
            const setting = settings.get(event.id);
            const moment = changeMoment(setting === undefined ? event : { ...event, summary: setting, record: { module: 'admin', id: null, name: null } });
            return told(event.id, moment, moment.record?.id ? fields.get(event.id) : undefined);
        }),
        ...files.map((file) => told(file.id, takenMoment(file))),
    ]);
    return new Map(sessionIds.map((id) => [id, { changes: changesIn.get(id)?.length ?? 0, taken: takenIn.get(id)?.length ?? 0, moments: newestIn.get(id)!.flatMap((one) => moments.get(String(one)) ?? []) }]));
}

/** `times` as the viewer may read them. */
async function present(times: readonly SignedInAsTime[], people: ReadonlyMap<string, PulseListedPerson>, viewer: AuthUser, now: Date): Promise<PulseSignedInAs[]> {
    const [done, on] = await Promise.all([doneIn(times, viewer), Promise.all(times.map((time) => isOn(time, now)))]);
    return times.map((time, i) => ({
        id: String(time.id),
        by: people.get(lower(time.by))!,
        as: people.get(lower(time.as))!,
        from: time.from.toISOString(),
        to: time.to?.toISOString() ?? null,
        active: on[i],
        // Over before its time: signed out, or idle for too long.
        endsBy: (on[i] || time.endsBy <= now ? time.endsBy : now).toISOString(),
        ...done.get(time.sessionId)!,
    }));
}

const namedIn = (times: readonly SignedInAsTime[]) => listedPeople(times.flatMap(({ by, as }) => [by, as]));

/** The times one person was signed in as somebody else, or somebody else as them, as far as the viewer may know of them. */
export async function signedInAsOf(username: string, from: Date, to: Date, viewer: AuthUser, now: Date): Promise<Pick<PulsePersonDay, 'signedInAs' | 'signedInAsTotal'>> {
    const times = (await timesBetween(from, to, sightOf(viewer))).filter(({ by, as }) => sameName(by, username) || sameName(as, username));
    const newest = times.slice(0, OF_PERSON);
    return { signedInAs: await present(newest, await namedIn(newest), viewer, now), signedInAsTotal: times.length };
}

/** GET /api/pulse/signed-in-as. */
export async function pulseSignedInAs(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseSignedInAsList> {
    const { by, as, offset, ...days } = signedInAsQuerySchema.parse(query ?? {});
    const { sight, clock, period, team, everyone, users } = await asked(days, viewer, now);
    await noteView(viewer, { screen: 'signed-in-as', team, people: users.length, ...period });
    const shown = new Set(users.map(({ person }) => lower(person.username)));
    const times = (await timesBetween(...momentsOf(period, clock), sight)).filter((time) => !team || shown.has(lower(time.by)) || shown.has(lower(time.as)));
    const isBy = (time: SignedInAsTime) => !by || sameName(time.by, by);
    const isAs = (time: SignedInAsTime) => !as || sameName(time.as, as);
    const listed = times.filter((time) => isBy(time) && isAs(time));
    const people = await namedIn(times);
    return {
        asOf: now.toISOString(),
        today: clock.day,
        period,
        by: howOften(times.filter(isAs).map((time) => time.by), people),
        as: howOften(times.filter(isBy).map((time) => time.as), people),
        times: await present(listed.slice(offset, offset + PAGE), people, viewer, now),
        total: listed.length,
        next: offset + PAGE < listed.length ? offset + PAGE : null,
        teams: teamsOf(everyone),
    };
}
