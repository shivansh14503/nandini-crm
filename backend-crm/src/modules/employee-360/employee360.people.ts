import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import { outOfOfficeRangeOf } from '../preferences/preferences.dto.js';
import type { OutOfOfficeRange } from '../preferences/preferences.rules.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { usernamesAbove } from '../roles/hierarchy.js';
import { isLoaded, reportsOf } from '../roles/roleRegistry.js';
import { hasAdminArea, roleOf } from '../shared/accessControl.js';

/**
 * The people of Employee 360 (epic CRM-744) and who may open whose page: everybody their own; a manager those who report to
 * them, at any depth; who manages users (Admin › Users & roles) everybody. Never somebody above them (roles/hierarchy.ts).
 */

/** The admin area that sees everybody's work, as it sets everybody's goals. */
const EVERYBODY_AREA = 'users';

export interface Employee {
    id: number;
    username: string;
    name: string;
    role: string;
    photoUrl: string | null;
    jobTitle: string | null;
    phone: string | null;
    email: string | null;
    /** Username of who they report to. */
    reportsTo: string | null;
    /** Whom their work is held against: those of the same department, or of the same role for who has none. */
    team: { by: 'department' | 'role'; name: string };
    /** The business day their account was made. */
    since: string;
    /** The admin's On leave switch: away, nobody knows until when. */
    onLeave: boolean;
    /** Their days out of office that aren't over, today's among them. */
    away: OutOfOfficeRange | null;
}

export const lower = (name: string) => name.trim().toLowerCase();
export const sameTeam = (a: Pick<Employee, 'team'>, b: Pick<Employee, 'team'>): boolean => a.team.by === b.team.by && lower(a.team.name) === lower(b.team.name);
/** Whether they are away on `day`. */
export const isAway = ({ onLeave, away }: Pick<Employee, 'onLeave' | 'away'>, day: string): boolean => onLeave || (away !== null && away.from <= day && day <= away.to);

/** Everybody who signs in, by name. */
export async function everyEmployee({ day, timeZone }: Clock): Promise<Employee[]> {
    const users = await prisma.user.findMany({
        where: { isActive: true, isGroupUser: false },
        select: {
            id: true,
            username: true,
            fullName: true,
            role: true,
            department: true,
            jobTitle: true,
            phone: true,
            email: true,
            createdAt: true,
            onLeave: true,
            reportsTo: { select: { username: true } },
            photo: { select: { id: true } },
            preference: { select: { outOfOfficeFrom: true, outOfOfficeTo: true } },
        },
        orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
    });
    return users.map(({ fullName, department, jobTitle, createdAt, reportsTo, photo, preference, ...user }) => {
        const away = outOfOfficeRangeOf(preference);
        const inDepartment = department?.trim();
        return {
            ...user,
            name: fullName.trim() || user.username,
            photoUrl: photoUrlOf(photo?.id),
            jobTitle: jobTitle?.trim() || null,
            reportsTo: reportsTo?.username ?? null,
            team: inDepartment ? { by: 'department', name: inDepartment } : { by: 'role', name: user.role },
            since: zonedDayOf(createdAt, timeZone),
            away: away && away.to >= day ? away : null,
        };
    });
}

/** Who somebody reports to, and who those report to (names in lower case). */
export function bossesOf(employee: Pick<Employee, 'reportsTo'>, everybody: readonly Employee[]): Set<string> {
    const above = new Set<string>();
    for (let boss = employee.reportsTo; boss !== null && !above.has(lower(boss)); ) {
        above.add(lower(boss));
        boss = everybody.find((one) => lower(one.username) === lower(boss!))?.reportsTo ?? null;
    }
    return above;
}

/** Whose page `viewer` may open besides their own. */
export function seesEmployees(viewer: Pick<AuthUser, 'role' | 'username'>): (username: string) => boolean {
    // While nobody knows who is above whom, only a Super Admin has nobody above them.
    if (!isLoaded() && !roleOf(viewer).superAdmin) return () => false;
    const above = new Set(usernamesAbove(viewer).map(lower));
    const reports = hasAdminArea(viewer, EVERYBODY_AREA) ? null : new Set(reportsOf(viewer.username).map(lower));
    return (username) => lower(username) !== lower(viewer.username) && !above.has(lower(username)) && (reports === null || reports.has(lower(username)));
}

/** The employee whose page is asked for. 403 for one the viewer may not open, 404 for one who no longer signs in. */
export function openEmployee(everybody: readonly Employee[], username: string, viewer: AuthUser): Employee {
    if (lower(username) !== lower(viewer.username) && !seesEmployees(viewer)(username)) throw HttpError.forbidden('You can open the pages of the people who report to you.');
    const employee = everybody.find((one) => lower(one.username) === lower(username));
    if (!employee) throw HttpError.notFound('This person is no longer active in the CRM.');
    return employee;
}
