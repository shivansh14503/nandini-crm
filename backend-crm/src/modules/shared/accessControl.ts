import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';

import type { AdminAreaKey } from '../roles/adminAreas.js';
import { PERMISSION_ACTION_LABELS, PERMISSION_MODULE_BY_KEY, levelOf, openLevel, type AccessLevel, type PermissionAction, type PermissionModule } from '../roles/permissions.js';
import { GLOBAL_ACCESS_ROLES, normalizeRole, type ResolvedRole } from '../roles/roleDefaults.js';
import { resolveRole, teammatesOf } from '../roles/roleRegistry.js';
import { assertMayAssign, loadAssignScope, type AssignScope } from '../assignment/assignmentPolicy.js';

export { GLOBAL_ACCESS_ROLES, normalizeRole };
export type { PermissionAction, PermissionModule };

/**
 * What an access check asks about: a role action, or `list`. View only decides the module's list (its table and list
 * route, the reports and exports built on it): that is `list`. Opening a single record (record page, drawer, search,
 * pickers, related lists) is `view`, which any of View / Edit / Delete gives at its scope (`openLevel`), so a role
 * can edit records it reaches by search or a link even with the list hidden (CRM-480).
 */
export type AccessAction = PermissionAction | 'list';

/**
 * Row-level access for the CRM modules, decided by the user's role in Admin › Roles (roles/permissions.ts): each
 * module's View / Edit / Delete is `all` (every record), `group` (records owned or created by anyone who shares a
 * security group with the user, Admin › Security Groups: `teammatesOf`), `own` (records the user owns, `assignedTo`, or
 * created) or `none`. Super Admin (the developer role) always has full access. Activities extend the rule with their attendees: an
 * invited colleague sees the activity but may only reply to it (see activities/activity.access.ts). The route guard
 * (`requirePermission`) answers 403 before a service runs when the level is `none`; the checks here are the record
 * filter behind it. A record opens (`view`) at the most generous of View / Edit / Delete; the list (`list`) follows View
 * alone (AccessAction).
 */

/** Column holding a record's owner (`assignedTo` on every module). */
export type OwnerField = 'assignedTo';

/** The user's role as the access checks see it. */
export function roleOf(user: Pick<AuthUser, 'role'>): ResolvedRole {
    return resolveRole(user.role);
}

/** Most rows one export may hold for the user's role (DAT-05, Admin › Roles); null = only the system limit. */
export function exportRowLimitOf(user: Pick<AuthUser, 'role'>): number | null {
    return roleOf(user).exportRowLimit ?? null;
}

/** The level the user's role gives `action` on `module` (`list`: View; `view`: opening a record, see AccessAction). */
export function accessLevel(user: Pick<AuthUser, 'role'>, module: PermissionModule, action: AccessAction): AccessLevel {
    const permissions = roleOf(user).permissions;
    if (action === 'list') return levelOf(permissions, module, 'view');
    if (action === 'view') return openLevel(permissions, module);
    return levelOf(permissions, module, action);
}

/** Whether the user may do `action` on `module` at all (any level but `none`). */
export function canDo(user: Pick<AuthUser, 'role'>, module: PermissionModule, action: AccessAction): boolean {
    return accessLevel(user, module, action) !== 'none';
}

/** Whether the role opens the admin panel: holds at least one admin area (Admin › Roles › Admin access). */
export function isAdminUser(user: Pick<AuthUser, 'role'>): boolean {
    return roleOf(user).adminPanel;
}

/** Whether the role is a full admin: every admin area, including areas added later (Super Admin always). */
export function isFullAdmin(user: Pick<AuthUser, 'role'>): boolean {
    return roleOf(user).fullAdmin;
}

/** Whether the role holds the admin area `area` (a full admin holds every area). */
export function hasAdminArea(user: Pick<AuthUser, 'role'>, area: AdminAreaKey): boolean {
    const role = roleOf(user);
    return role.fullAdmin || role.adminAreas.includes(area);
}

/** The 403 message for an action the role doesn't allow, e.g. "Your role doesn't allow you to delete Leads." */
export function permissionDeniedMessage(module: PermissionModule, action: AccessAction): string {
    if (action === 'list') return `Your role doesn't allow you to see the ${PERMISSION_MODULE_BY_KEY[module].label} list.`;
    return `Your role doesn't allow you to ${PERMISSION_ACTION_LABELS[action].toLowerCase()} ${PERMISSION_MODULE_BY_KEY[module].label}.`;
}

/** Throws 403 unless the role allows `action` on `module` at some level. */
export function assertPermission(user: Pick<AuthUser, 'role'>, module: PermissionModule, action: AccessAction): void {
    if (!canDo(user, module, action)) throw HttpError.forbidden(permissionDeniedMessage(module, action));
}

/** True when the role gives `action` on every record of `module`. */
export function hasGlobalAccess(user: Pick<AuthUser, 'role'>, module: PermissionModule, action: AccessAction): boolean {
    return accessLevel(user, module, action) === 'all';
}

/** Matches no owner: usernames can't contain '#'. */
const NO_ACCESS_OWNER = '#no-access#';

/** Who a scope matches: one username, or (Group level) any of a list of usernames. */
export type OwnerMatch = string | { in: string[] };

/** `{}` for `all`, otherwise "owned by or created by the user / their teammates" (nobody's records for `none`). */
export type AccessScopeWhere<F extends OwnerField> =
    | Record<string, never>
    | { OR: [{ [K in F]: OwnerMatch }, { createdBy: OwnerMatch }] };

/**
 * The owners a level covers for `user`: null for `all` (anyone), the user's teammates for `group` (themselves included),
 * the user for `own`, nobody for `none`.
 */
export function ownersFor(user: Pick<AuthUser, 'username'>, level: AccessLevel): string[] | null {
    if (level === 'all') return null;
    if (level === 'group') return teammatesOf(user.username);
    if (level === 'own') return [user.username];
    return [];
}

/**
 * Prisma `where` fragment limiting a query to the records `user` may `action` (default View) in `module`. Combine it
 * with `AND` (it carries its own `OR`, which would otherwise collide with a search clause):
 * `{ isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'leads')] }`.
 * SQL Server's default collation compares case-insensitively, matching `assertRecordAccess`.
 */
export function buildAccessScopeWhere<F extends OwnerField>(
    user: AuthUser,
    ownerField: F,
    module: PermissionModule,
    action: AccessAction = 'view',
): AccessScopeWhere<F> {
    const owners = ownersFor(user, accessLevel(user, module, action));
    if (owners === null) return {};
    // One owner stays a plain equality (the query plan Own always had); Group matches the teammates with IN.
    const who: OwnerMatch = owners.length === 0 ? NO_ACCESS_OWNER : owners.length === 1 ? owners[0] : { in: owners };
    return { OR: [{ [ownerField]: who } as { [K in F]: OwnerMatch }, { createdBy: who }] };
}

const sameUser = (a: string | null | undefined, b: string) => typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether `user` owns (assignee) or created `record`. */
export function ownsRecord(user: AuthUser, record: { assignedTo?: string | null; createdBy?: string | null }): boolean {
    return sameUser(record.assignedTo, user.username) || sameUser(record.createdBy, user.username);
}

/** True when `user` may `action` (default View) `record` of `module`. */
export function canAccessRecord(
    user: AuthUser,
    record: { assignedTo?: string | null; createdBy?: string | null },
    module: PermissionModule,
    action: AccessAction = 'view',
): boolean {
    const owners = ownersFor(user, accessLevel(user, module, action));
    if (owners === null) return true;
    if (owners.length === 0) return false;
    if (ownsRecord(user, record)) return true;
    return owners.some((name) => sameUser(record.assignedTo, name) || sameUser(record.createdBy, name));
}

/** Throws 403 unless `user` may `action` (default View) `record` of `module`. Call it after the not-found check. */
export function assertRecordAccess(
    user: AuthUser,
    record: { assignedTo?: string | null; createdBy?: string | null },
    module: PermissionModule,
    action: AccessAction = 'view',
): void {
    if (canAccessRecord(user, record, module, action)) return;
    throw HttpError.forbidden(
        canDo(user, module, action)
            ? 'You do not have permission to access or modify this record.'
            : permissionDeniedMessage(module, action),
    );
}

/** Display suffix the user pickers append to the signed-in user, which older clients / data sometimes submitted. */
const YOU_SUFFIX = /\s*\(you\)\s*$/i;

/** `"mittal.sharma (You)"` → `"mittal.sharma"`; blank → null. */
export function normalizeAssignee(username: string | null | undefined): string | null {
    const cleaned = (username ?? '').replace(YOU_SUFFIX, '').trim();
    return cleaned || null;
}

export interface AssigneeCheckOptions {
    /** The record's stored assignee: an unchanged assignee is accepted even if that user was since deactivated. */
    previous?: string | null;
    /** Form field to flag on failure. */
    path?: OwnerField;
    /**
     * Active users (lowercased username → username as stored), prefetched for bulk writes (imports) to skip the
     * per-row query. The stored spelling is returned, as the per-row query does.
     */
    activeUsernames?: ReadonlyMap<string, string>;
    /**
     * The person choosing the assignee: a changed assignee must be allowed by the company's assignment rules (SEC-07,
     * themselves always are). Left out only by system writes (calendar sync, follow-ups), which copy an owner as is.
     */
    actor?: Pick<AuthUser, 'username' | 'role'> | null;
    /** The actor's assignment scope, worked out once for a bulk write (imports); read per call otherwise (on `tx`). */
    assignScope?: AssignScope;
    /** An assignee copied from a related record (Convert Lead: the lead's): allowed whatever the rules say. */
    inherited?: string | null;
}

/**
 * Verifies an assignee is an existing, active user (and, with `actor`, one the company's assignment rules let them
 * pick) and returns it cleaned (`" (You)"` stripped), or null when blank. An unchanged assignee (`previous`) is always
 * accepted. Callers store the returned value. Run it inside the write transaction.
 */
export async function assertAssigneeValid(
    tx: TransactionClient,
    username: string | null | undefined,
    options: AssigneeCheckOptions = {},
): Promise<string | null> {
    const cleaned = normalizeAssignee(username);
    if (!cleaned) return null;
    const previous = normalizeAssignee(options.previous);
    if (previous && sameUser(previous, cleaned)) return previous;

    let exists: boolean;
    let stored = cleaned;
    if (options.activeUsernames) {
        const known = options.activeUsernames.get(cleaned.toLowerCase());
        exists = known !== undefined;
        if (known) stored = known;
    } else {
        const user = await tx.user.findFirst({ where: { username: cleaned, isActive: true }, select: { username: true } });
        exists = Boolean(user);
        if (user) stored = user.username;
    }
    if (!exists) {
        const message = `"${cleaned}" is not an active user.`;
        throw HttpError.badRequest(message, [{ message: 'Select an active user.', path: [options.path ?? 'assignedTo'] }]);
    }
    const actor = options.actor;
    const inherited = normalizeAssignee(options.inherited);
    if (actor && !sameUser(actor.username, stored) && !(inherited && sameUser(inherited, stored))) {
        assertMayAssign(options.assignScope ?? (await loadAssignScope(actor, { db: tx })), stored, options.path ?? 'assignedTo');
    }
    return stored;
}
