import { reportsOf, resolveRole } from './roleRegistry.js';

/**
 * How user pickers label a person (CRM-500): `admin` = a role with full admin panel access (Super Admin included);
 * `manager` = anyone else whose role name says Manager or who has people reporting to them (Admin › Users › Reports
 * to); `team` = everyone else. A label only: access is always decided by the role itself.
 */
export type UserRoleTier = 'admin' | 'manager' | 'team';

const MANAGER_ROLE = /\bmanager\b/i;

/** The tier of `username` holding `role`, from the Admin › Roles and Reports to snapshot. */
export function userRoleTier(role: string, username: string): UserRoleTier {
    const resolved = resolveRole(role);
    if (resolved.superAdmin || (resolved.adminPanel && resolved.fullAdmin)) return 'admin';
    if (MANAGER_ROLE.test(role) || reportsOf(username).length > 0) return 'manager';
    return 'team';
}
