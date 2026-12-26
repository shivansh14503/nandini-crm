import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    areasNotHeld,
    GUARDED_RIGHT_KEYS,
    losesAdminAreas,
    NO_ADMIN_AREAS,
    type AdminAreaGrant,
    type AdminRosterIssue,
    type GuardedRight,
} from '../roles/adminAreas.js';
import { isSuperAdminRole } from './roles.js';

/** Pure rules of Admin › Users (no database), unit tested in userAdmin.rules.test.ts. */

// ── Reports to ───────────────────────────────────────────────────────────────

/** Longest manager chain walked when checking for a cycle; a longer chain is refused as if it were one. */
export const MAX_MANAGER_DEPTH = 50;

export type ManagerIssue = 'self' | 'cycle';

/**
 * Whether `userId` may report to `managerId`, given every user's current manager (`reportsTo`: id → manager id).
 * `self` when they are the same user; `cycle` when `userId` already appears up `managerId`'s chain (the manager
 * reports, directly or not, to the user), or the chain is longer than MAX_MANAGER_DEPTH. `userId` null = a new user
 * (nobody can report to them yet, so only the depth matters). Null when the manager is fine.
 */
export function managerIssue(userId: number | null, managerId: number, reportsTo: ReadonlyMap<number, number | null>): ManagerIssue | null {
    if (userId !== null && userId === managerId) return 'self';
    const seen = new Set<number>();
    let current: number | null | undefined = managerId;
    for (let depth = 0; current !== null && current !== undefined; depth++) {
        if (depth >= MAX_MANAGER_DEPTH || seen.has(current)) return 'cycle';
        if (userId !== null && current === userId) return 'cycle';
        seen.add(current);
        current = reportsTo.get(current);
    }
    return null;
}

export const MANAGER_MESSAGES: Record<ManagerIssue | 'missing' | 'inactive' | 'group', string> = {
    self: 'A user cannot report to themselves.',
    cycle: 'This manager already reports to this user (directly or through others). Pick someone else.',
    missing: 'This manager was not found.',
    inactive: 'This manager is inactive. Pick an active user.',
    group: 'A shared (group) login cannot be a manager.',
};

// ── Admins ───────────────────────────────────────────────────────────────────

export type AdminGuardIssue = AdminRosterIssue;

export interface AdminGuardInput {
    /** The admin making the change. */
    actorId: number;
    /** The user changed, with the admin areas their role holds now. */
    target: { id: number; grant: AdminAreaGrant; isActive: boolean };
    /** The admin areas their role holds after the change, and their active flag. */
    next: { grant: AdminAreaGrant; isActive: boolean };
    /** Active full admins now, the target included when it is one. */
    activeFullAdminCount: number;
}

/** Whether an active user loses any admin area (or full admin) they hold: a role with fewer areas, or deactivated. */
export function losesAdminAccess(target: { grant: AdminAreaGrant; isActive: boolean }, next: { grant: AdminAreaGrant; isActive: boolean }): boolean {
    return target.isActive && losesAdminAreas(target.grant, next.isActive ? next.grant : NO_ADMIN_AREAS);
}

/**
 * Whether a change would leave the company unable to administer (SEC-10): `SELF_LOCKOUT` when admins take away any
 * admin area they hold themselves (a role with fewer areas, or deactivating themselves), `LAST_ADMIN` when the target is
 * the only active full admin and stops being one. Null when the change is fine.
 */
export function adminGuardIssue({ actorId, target, next, activeFullAdminCount }: AdminGuardInput): AdminGuardIssue | null {
    if (!losesAdminAccess(target, next)) return null;
    if (target.id === actorId) return 'SELF_LOCKOUT';
    const staysFull = next.isActive && next.grant.fullAdmin;
    if (target.grant.fullAdmin && !staysFull && activeFullAdminCount <= 1) return 'LAST_ADMIN';
    return null;
}

export const ADMIN_GUARD_MESSAGES: Record<AdminGuardIssue, string> = {
    SELF_LOCKOUT: 'You cannot take away admin access you hold yourself. Ask another admin to do it.',
    LAST_ADMIN: 'This is the last active full admin. Give another active user a full admin role first.',
};

/**
 * What admin access a user change involves that the actor doesn't hold (SEC-10): the target's role before the change
 * (`target`, null for a new user) and after it (`next`, null when the role doesn't change). `'full'` when either is a
 * full admin and the actor isn't; else the missing areas; null when the actor holds everything involved (full admins
 * always do). Refused as 403 ADMIN_AREA_NOT_HELD alongside SUPER_ADMIN_ONLY.
 */
export function adminAreasNotHeldIssue(actor: AdminAreaGrant, target: AdminAreaGrant | null, next: AdminAreaGrant | null): GuardedRight[] | 'full' | null {
    let missing: GuardedRight[] = [];
    for (const grant of [target, next]) {
        if (!grant) continue;
        const lacks = areasNotHeld(actor, grant);
        if (lacks === 'full') return 'full';
        missing = [...missing, ...lacks.filter((a) => !missing.includes(a))];
    }
    return missing.length ? GUARDED_RIGHT_KEYS.filter((right) => missing.includes(right)) : null;
}

// ── Super Admin ──────────────────────────────────────────────────────────────

/**
 * Only a Super Admin may create a Super Admin, give or take the Super Admin role, or edit, deactivate, activate or
 * send a set-password link to a Super Admin. `targetRole` is the user's role before the change (null for a new user),
 * `nextRole` after it. True when the change is refused.
 */
export function superAdminOnly(actorRole: string, targetRole: string | null, nextRole: string | null): boolean {
    if (isSuperAdminRole(actorRole)) return false;
    return isSuperAdminRole(targetRole) || isSuperAdminRole(nextRole);
}

export const SUPER_ADMIN_ONLY_MESSAGE = 'Only a Super Admin can add or manage Super Admin users.';

// ── Names ────────────────────────────────────────────────────────────────────

/**
 * The combined-name rule of My Profile (profile.service.ts): `fullName` (first + ' ' + last) must fit the column.
 * Null when it fits.
 */
export function fullNameLengthIssue(fullName: string): string | null {
    return fullName.length > L.personName ? `First and last name together cannot exceed ${L.personName - 1} characters.` : null;
}
