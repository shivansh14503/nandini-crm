import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { clockAt, labelsOf, loadConfigs } from '../dashboards/screens/screen.context.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { assertSeesPeople, sees, sightOf } from './pulse.access.js';
import { inTeam, peopleOf, teamsOf } from './pulse.people.js';
import { recordNames } from './pulse.records.js';
import { remindersOf } from './pulse.remind.js';
import { loadPulse } from './pulse.setting.js';
import type { PulseNeglected, PulseNeglectedKind, PulseNeglectedOwner, PulseNeglectedRow } from './pulse.types.js';
import { cutoffDayOf, everyNeglected, NEGLECTED_DAYS, type Neglected } from './pulse.untouched.js';
import { noteView } from './pulse.views.js';

/** Pulse › Neglected (CRM-715): whose open leads and opportunities nothing has happened on for days (pulse.untouched.ts). */

type NeglectedDays = (typeof NEGLECTED_DAYS)[number];
const PAGE = 50;

export const neglectedQuerySchema = z.object({
    /** A manager, for them and the people below them. */
    team: z.string().trim().min(1).max(100).optional(),
    days: z.coerce
        .number()
        .refine((days): days is NeglectedDays => (NEGLECTED_DAYS as readonly number[]).includes(days), { message: `Pick one of ${NEGLECTED_DAYS.join(', ')} days.` })
        .default(14),
    kind: z.enum(['leads', 'opportunities', 'missed', 'unplanned']).optional(),
    /** Username of an owner. */
    owner: z.string().trim().min(1).max(50).optional(),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

// ── Pure ─────────────────────────────────────────────────────────────────────

const isKind = (kind: PulseNeglectedKind | undefined) => (record: Neglected) => kind === undefined || (kind === 'missed' ? record.missed !== null : kind === 'unplanned' ? record.missed === null : record.module === kind);

/** Whose records are shown: those of an owner `shows` knows (their username in lower case), and with `unowned` nobody's too. */
export interface NeglectedScope {
    shows: (owner: string) => boolean;
    unowned: boolean;
}

/** Those of `scope` neglected for `days`, longest first. */
export const neglectedFor = (records: readonly Neglected[], days: number, { shows, unowned }: NeglectedScope, today: string): Neglected[] =>
    records
        .filter(({ since, owners: theirs }) => since < cutoffDayOf(today, days) && (theirs.some(shows) || (unowned && theirs.length === 0)))
        .sort((a, b) => a.since.localeCompare(b.since) || (b.amount ?? 0) - (a.amount ?? 0) || a.id.localeCompare(b.id));

/** How many there are of each kind. */
export const countsOf = (records: readonly Neglected[]): PulseNeglected['counts'] => {
    const count = (kind: PulseNeglectedKind) => records.filter(isKind(kind)).length;
    return { leads: count('leads'), opportunities: count('opportunities'), missed: count('missed'), unplanned: count('unplanned') };
};

/** How many each owner has, who has the most first. */
export function byOwner(records: readonly Neglected[], people: ReadonlyMap<string, PulseNeglectedOwner>): PulseNeglected['owners'] {
    const counts = new Map<string, number>();
    for (const { owners } of records) for (const name of owners) if (people.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ ...people.get(name)!, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ── The screen ───────────────────────────────────────────────────────────────

/** The owners the viewer sees, by username in lower case. */
async function ownersOf(names: ReadonlySet<string>, shows: NeglectedScope['shows']): Promise<Map<string, PulseNeglectedOwner>> {
    const users = await prisma.user.findMany({ select: { username: true, fullName: true, isActive: true, photo: { select: { id: true } } } });
    const known = new Map(users.map((user) => [user.username.trim().toLowerCase(), { username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id), active: user.isActive }]));
    // A name without a user behind it is somebody whose account was deleted.
    return new Map([...names].filter(shows).map((name) => [name, known.get(name) ?? { username: name, name, photoUrl: null, active: false }]));
}

/** GET /api/pulse/neglected. 403 for somebody who sees nobody's activity. */
export async function neglectedRecords(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseNeglected> {
    const { team, days, kind, owner, offset } = neglectedQuerySchema.parse(query ?? {});
    const settings = await loadPulse();
    const sight = sightOf(viewer);
    assertSeesPeople(sight);
    if (!settings.enabled) throw HttpError.badRequest('Pulse is off.');
    const clock = clockAt(now);
    const people = await peopleOf(sight);
    const users = inTeam(people, team ?? null);
    // Who sees everyone also sees what people left behind who are gone.
    const everybodys = sight.kind === 'everyone' && !team;
    const seen = new Set(users.map(({ person }) => person.username.trim().toLowerCase()));
    await noteView(viewer, { screen: 'neglected', team: team ?? null, people: users.length });
    const shows = (name: string) => (everybodys ? sees(sight, name) : seen.has(name));
    const { records, at } = await everyNeglected(clock);
    const all = neglectedFor(records, days, { shows, unowned: everybodys }, clock.day);
    const owners = await ownersOf(new Set(all.flatMap((record) => record.owners)), shows);
    const wanted = owner?.toLowerCase();
    const ofKind = all.filter(isKind(kind));
    const ofOwner = (records: readonly Neglected[]) => (wanted === undefined ? records : records.filter((record) => record.owners.includes(wanted)));
    const listed = ofOwner(ofKind);
    const page = listed.slice(offset, offset + PAGE);
    const [names, reminders, configs] = await Promise.all([recordNames(page, viewer), remindersOf(page, now), loadConfigs()]);
    const labels = { leads: labelsOf(configs, 'leads', 'status'), opportunities: labelsOf(configs, 'opportunities', 'salesStage') };
    return {
        asOf: at.toISOString(),
        today: clock.day,
        days,
        counts: countsOf(ofOwner(all)),
        owners: byOwner(ofKind, owners),
        records: page.map((one): PulseNeglectedRow => {
            const record = names(one.module, one.id);
            const open = record.id !== null;
            return {
                record,
                owners: one.owners.flatMap((name) => owners.get(name) ?? []),
                stage: open ? labels[one.module](one.stage) || null : null,
                amount: open ? one.amount : null,
                since: one.since,
                missed: one.missed,
                remindedAt: reminders.get(`${one.module}:${one.id}`)?.toISOString() ?? null,
            };
        }),
        total: listed.length,
        next: offset + PAGE < listed.length ? offset + PAGE : null,
        teams: teamsOf(people),
    };
}
