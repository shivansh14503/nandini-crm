import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { outOfOfficeRangeOf, isOutOfOfficeToday } from '../preferences/preferences.dto.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { sees, type Sight } from './pulse.access.js';
import type { PulseListedPerson, PulsePerson, PulseTeam } from './pulse.types.js';

/** The people on the Pulse screens: everybody who signs in, as far as the viewer sees them. */

export interface PulseUser {
    id: number;
    person: PulsePerson;
    onLeave: boolean;
    /** Whether they are on leave or out of office on a day. */
    awayOn: (day: string) => boolean;
    /** The first day after their out-of-office days; null when none are set. */
    outUntil: string | null;
}

const lower = (name: string) => name.trim().toLowerCase();

/** The active people `sight` covers, by name; `username` narrows it to one. */
export async function peopleOf(sight: Sight, username?: string): Promise<PulseUser[]> {
    const users = await prisma.user.findMany({
        where: { isActive: true, isGroupUser: false, ...(username ? { username } : {}) },
        select: {
            id: true,
            username: true,
            fullName: true,
            role: true,
            onLeave: true,
            photo: { select: { id: true } },
            preference: { select: { outOfOfficeFrom: true, outOfOfficeTo: true } },
        },
        orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
    });
    return users
        .filter((user) => sees(sight, user.username))
        .map((user) => ({
            id: user.id,
            person: { username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id), role: user.role },
            onLeave: user.onLeave,
            awayOn: (day) => user.onLeave || isOutOfOfficeToday(user.preference, day),
            outUntil: outOfOfficeRangeOf(user.preference)?.to ?? null,
        }));
}

/** The people behind `usernames`, by username in lower case: also who doesn't sign in any more, or has no account left. */
export async function listedPeople(usernames: Iterable<string>): Promise<Map<string, PulseListedPerson>> {
    const users = await prisma.user.findMany({ select: { username: true, fullName: true, isActive: true, photo: { select: { id: true } } } });
    const known = new Map(users.map((user) => [lower(user.username), { username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id), active: user.isActive }]));
    return new Map([...usernames].map((username) => [lower(username), known.get(lower(username)) ?? { username, name: username, photoUrl: null, active: false }]));
}

/** The managers among `users` whose people are among them too, to narrow a screen to one team. */
export function teamsOf(users: readonly { person: Pick<PulsePerson, 'username' | 'name'> }[]): PulseTeam[] {
    const shown = new Set(users.map(({ person }) => lower(person.username)));
    return users.flatMap(({ person }) => {
        const people = reportsOf(person.username).filter((name) => shown.has(lower(name))).length;
        return people ? [{ username: person.username, name: person.name, people }] : [];
    });
}

/** `users` narrowed to a manager's team: them and the people below them. */
export function inTeam<User extends { person: Pick<PulsePerson, 'username'> }>(users: readonly User[], manager: string | null): User[] {
    if (!manager) return [...users];
    const team = new Set([manager, ...reportsOf(manager)].map(lower));
    return users.filter(({ person }) => team.has(lower(person.username)));
}

/** The viewer as a sight of one: their own day. */
export const oneself = (user: Pick<AuthUser, 'username'>): Sight => ({ kind: 'people', usernames: [user.username] });
