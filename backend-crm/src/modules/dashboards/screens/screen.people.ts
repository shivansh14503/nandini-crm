import { prisma } from '../../../config/prisma.js';
import { toDateOnly } from '../../../utils/mappers.js';
import { photoUrlOf } from '../../profile/profile.dto.js';
import { splitOwners } from './screen.tally.js';
import type { PersonDto } from './screen.types.js';

/** The people a screen names. */
export interface People {
    /** A person by username; someone the CRM no longer knows keeps their username as the name. */
    get: (username: string) => PersonDto;
    /** Whose a record is: the first of its owners (an Assigned To can hold several usernames); null when nobody's. */
    ownerOf: (owner: string | null | undefined) => PersonDto | null;
}

function isOutOfOffice(preference: { outOfOfficeFrom: Date | null; outOfOfficeTo: Date | null } | null, day: string): boolean {
    if (!preference?.outOfOfficeFrom || !preference.outOfOfficeTo) return false;
    return toDateOnly(preference.outOfOfficeFrom) <= day && day <= toDateOnly(preference.outOfOfficeTo);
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
    const byName = new Map(
        users.map((user): [string, PersonDto] => [
            user.username.toLowerCase(),
            { username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id), away: user.onLeave || isOutOfOffice(user.preference, day) },
        ]),
    );
    const get = (username: string): PersonDto => {
        const name = username.trim();
        return byName.get(name.toLowerCase()) ?? { username: name, name, photoUrl: null, away: false };
    };
    return {
        get,
        ownerOf: (owner) => {
            const [first] = splitOwners(owner);
            return first ? get(first) : null;
        },
    };
}
