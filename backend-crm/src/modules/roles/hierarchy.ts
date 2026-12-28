import { everybody, reportsOf, resolveRole } from './roleRegistry.js';

/**
 * Who is above whom (CRM-724), for what people may not see of those above them. Nobody sees the activity of somebody above.
 *   1. A Super Admin is above everybody who isn't one, whoever reports to whom.
 *   2. Then Reports to (Admin › Users) decides: somebody's managers, at any depth, are above them and their people aren't.
 *   3. Two people of different teams go by their role: a full admin is above who isn't one.
 * People at the same level, two admins say, aren't above each other. From the Admin › Roles and Users snapshot
 * (roleRegistry.ts).
 */

export interface RankedPerson {
    username: string;
    role: string;
}

const lower = (name: string) => name.trim().toLowerCase();
const isBelow = (username: string, manager: string) => reportsOf(manager).some((name) => lower(name) === lower(username));

export function isAbove(other: RankedPerson, person: RankedPerson): boolean {
    if (lower(other.username) === lower(person.username)) return false;
    const [theirs, own] = [resolveRole(other.role), resolveRole(person.role)];
    if (theirs.superAdmin || own.superAdmin) return !own.superAdmin;
    if (isBelow(person.username, other.username)) return true;
    if (isBelow(other.username, person.username)) return false;
    return theirs.fullAdmin && !own.fullAdmin;
}

/** The usernames of everybody above `person`. */
export const usernamesAbove = (person: RankedPerson): string[] => everybody().flatMap((other) => (isAbove(other, person) ? [other.username] : []));
