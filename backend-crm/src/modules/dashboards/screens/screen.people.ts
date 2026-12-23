import { prisma } from '../../../config/prisma.js';
import { isOutOfOfficeToday } from '../../preferences/preferences.dto.js';
import { photoUrlOf } from '../../profile/profile.dto.js';
import { splitOwners } from '../dashboard.filters.js';
import type { PersonDto } from './screen.types.js';

/** The people a screen names. */
export interface People {
    /** A person by username; someone the CRM no longer knows keeps their username as the name. */
    get: (username: string) => PersonDto;
    /** Whose a record is: the first of its owners (an Assigned To can hold several usernames); null when nobody's. */
    ownerOf: (owner: string | null | undefined) => PersonDto | null;
    /** Whether they were out of office on a day. The admin's On leave switch has no days, so it isn't in here. */
    outOn: (username: string, day: string) => boolean;
}

/** Everyone named in `owners` (Assigned To values): full name, photo, and whether they are away on `day` (on leave, or out of office). */
export async function loadPeople(owners: Iterable<string | null | undefined>, day: string): Promise<People> {
    const usernames = [...new Set([...owners].flatMap(splitOwners))];
    const users = usernames.length
        ? await prisma.user.findMany({
              where: { username: { in: usernames } },
              select: { username: true, fullName: true, onLeave: true, photo: { select: { id: true } }, preference: { select: { outOfOfficeFrom: true, outOfOfficeTo: true } } },
          })
        : [];
    const byName = new Map(users.map((user) => [user.username.toLowerCase(), user]));
    const outOn = (username: string, on: string) => isOutOfOfficeToday(byName.get(username.trim().toLowerCase())?.preference, on);
    const get = (username: string): PersonDto => {
        const name = username.trim();
        const user = byName.get(name.toLowerCase());
        if (!user) return { username: name, name, photoUrl: null, away: false };
        return { username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id), away: user.onLeave || outOn(name, day) };
    };
    return {
        get,
        outOn,
        ownerOf: (owner) => {
            const [first] = splitOwners(owner);
            return first ? get(first) : null;
        },
    };
}
