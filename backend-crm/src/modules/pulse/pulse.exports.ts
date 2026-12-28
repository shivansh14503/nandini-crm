import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { sees } from './pulse.access.js';
import { asked, daysQuerySchema, momentsOf, type Asked } from './pulse.asked.js';
import { listedPeople, teamsOf } from './pulse.people.js';
import { countKinds, isThing, presentTaken, takenBetween, takenCounts, type TakenCount } from './pulse.taken.js';
import type { PulseExports, PulseListedPerson, PulseTakenThing } from './pulse.types.js';
import { noteView } from './pulse.views.js';

/** Pulse › Exports and prints (CRM-731): who took what out of the CRM (pulse.taken.ts). */

const PAGE = 50;
/** The most common ones; the list has every one. */
const THINGS_SHOWN = 15;
const TAKEN_KINDS = ['export', 'pdf', 'print'] as const;

export const exportsQuerySchema = daysQuerySchema('last_30_days').and(
    z
        .object({
            kind: z.enum(TAKEN_KINDS).optional(),
            /** Username of who took it. */
            person: z.string().trim().min(1).max(50).optional(),
            /** One thing: its kind, its module, and its name when it has one. */
            thingKind: z.enum(TAKEN_KINDS).optional(),
            thingModule: z.string().trim().min(1).max(40).optional(),
            thingName: z.string().min(1).max(400).optional(),
            offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
        })
        .refine(({ thingKind, thingModule }) => Boolean(thingKind) === Boolean(thingModule), { message: 'Pick one of the things that were taken out.', path: ['thingModule'] }),
);

const lower = (name: string) => name.trim().toLowerCase();

// ── Pure ─────────────────────────────────────────────────────────────────────

/** Who took how much, the most first. */
export function byPerson(counts: readonly TakenCount[], people: ReadonlyMap<string, PulseListedPerson>): PulseExports['people'] {
    return [...Map.groupBy(counts, ({ username }) => lower(username))]
        .flatMap(([name, theirs]) => {
            const person = people.get(name);
            return person ? [{ ...person, ...countKinds(theirs), rows: theirs.reduce((sum, { rows }) => sum + rows, 0) }] : [];
        })
        .sort((a, b) => b.export + b.pdf + b.print - (a.export + a.pdf + a.print) || b.rows - a.rows || a.name.localeCompare(b.name));
}

/** The same things together, the most taken first. */
export function byThing(counts: readonly TakenCount[]): PulseExports['things'] {
    return [...Map.groupBy(counts, ({ kind, module, name }) => JSON.stringify([kind, module, name])).values()]
        .map((same) => {
            const [{ kind, module, name }] = same;
            return { kind, module, name, count: same.reduce((sum, { count }) => sum + count, 0), people: new Set(same.map(({ username }) => lower(username))).size };
        })
        .sort((a, b) => b.count - a.count || b.people - a.people || a.module.localeCompare(b.module) || (a.name ?? '').localeCompare(b.name ?? ''));
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** Those who see the same days share one count of what everybody took; whose of it is shown is up to the viewer. */
const SHARED_MS = 30_000;
const shared = sharedRead<{ counts: TakenCount[]; at: Date }>(SHARED_MS);

/** What was taken out by those asked for; who sees everyone also sees what people took who are gone. */
export async function takenBy({ users, team, sight, period, clock }: Asked): Promise<{ counts: TakenCount[]; at: Date }> {
    const { counts, at } = await shared(JSON.stringify(period), async () => ({ counts: await takenCounts(...momentsOf(period, clock)), at: clock.now }));
    const shown = new Set(users.map(({ person }) => lower(person.username)));
    return { counts: counts.filter(({ username }) => (sight.kind === 'everyone' && !team ? sees(sight, username) : shown.has(lower(username)))), at };
}

/** GET /api/pulse/exports. */
export async function pulseExports(query: unknown, viewer: AuthUser, now = new Date()): Promise<PulseExports> {
    const { kind, person, thingKind, thingModule, thingName = null, offset, ...days } = exportsQuerySchema.parse(query ?? {});
    const asks = await asked(days, viewer, now);
    const { clock, period, team, everyone, users } = asks;
    await noteView(viewer, { screen: 'exports', team, people: users.length, ...period });
    const { counts, at } = await takenBy(asks);
    const thing: PulseTakenThing | undefined = thingKind && thingModule ? { kind: thingKind, module: thingModule, name: thingName } : undefined;
    const isKind = (row: TakenCount) => !kind || row.kind === kind;
    const isWanted = (row: TakenCount) => !thing || isThing(thing)(row);
    const isTheirs = (row: TakenCount) => !person || lower(row.username) === lower(person);
    const listed = counts.filter((row) => isKind(row) && isWanted(row) && isTheirs(row));
    const total = listed.reduce((sum, { count }) => sum + count, 0);
    const [start, end] = momentsOf(period, clock);
    const [people, page] = await Promise.all([
        listedPeople(counts.map(({ username }) => username)),
        // Not what came after the count.
        takenBetween({ usernames: [...new Set(listed.map(({ username }) => username))], kind, thing }, start, end < at ? end : at, { offset, take: PAGE }),
    ]);
    const names = new Map(everyone.map(({ person: { username, name } }) => [lower(username), name]));
    return {
        asOf: at.toISOString(),
        today: clock.day,
        period,
        counts: countKinds(counts.filter((row) => isWanted(row) && isTheirs(row))),
        people: byPerson(
            counts.filter((row) => isKind(row) && isWanted(row)),
            people,
        ),
        things: byThing(counts.filter((row) => isKind(row) && isTheirs(row))).slice(0, THINGS_SHOWN),
        taken: (await presentTaken(page, viewer)).map(({ username, signedInAs, ...row }) => ({ ...row, person: people.get(lower(username))!, signedInAs: signedInAs && (names.get(lower(signedInAs)) ?? signedInAs) })),
        total,
        next: page.length === PAGE && offset + PAGE < total ? offset + PAGE : null,
        teams: teamsOf(everyone),
    };
}
