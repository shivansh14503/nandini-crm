import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { invalidateUserCaches } from '../users/userEmail.service.js';
import {
    accessSummary,
    describeModulePermissions,
    FULL_PERMISSIONS,
    normalizePermissions,
    PERMISSION_MODULES,
    type RoleAccessSummary,
    type RolePermissions,
} from './permissions.js';
import {
    adminAreaNotHeldMessage,
    adminAreasAuditValue,
    adminRosterIssue,
    areasNotHeld,
    holdsAnyAdminArea,
    lacksAny,
    losesAdminAreas,
    storedAdminAreas,
    type AdminAreaGrant,
    type AdminAreaKey,
} from './adminAreas.js';
import { isSuperAdminRole, normalizeRole } from './roleDefaults.js';
import { noteAdminGrants, type AdminGrantChange } from '../security-alerts/securityAlert.signals.js';
import { gainedAdminAreas, gainsAny } from '../security-alerts/rules.js';
import { describePulseRights, FULL_PULSE, pulseRightsOf, TEAM_PULSE, type PulseRights } from './pulseRights.js';
import { grantIn, grantOfRow, roleGrantsIn } from './roleGrants.js';

export { grantIn, grantOfRow, roleGrantsIn };
import { requestedAdminAreas, type CreateRoleInput, type DeleteRoleInput, type UpdateRoleInput } from './role.validator.js';

/**
 * Admin › Roles (/api/admin/roles): create, edit, rename and delete roles, each with its admin areas (Admin access,
 * SEC-10: none, some areas or full admin; roles/adminAreas.ts) and per-module permissions (permissions.ts). `Users.role` holds the role's name: a rename renames it on its users, a
 * delete moves its users to another role, both in the same transaction. Super Admin is locked (full access).
 * Every write is audited (entity `Role`), serializes with Admin › Users on the admin-roster lock, and refreshes the
 * in-process role snapshot so the change applies to signed-in users at once (other API instances within 15 s).
 */

/** Shared with Admin › Users: changes that can take admin access from someone run one at a time. */
export const ADMIN_ROSTER_LOCK = 'user-admin:admins';

export interface RoleDto {
    id: number;
    name: string;
    description: string | null;
    /** Opens the admin panel: holds at least one admin area. */
    adminPanel: boolean;
    /** The admin areas the role holds (every key for a full admin). */
    adminAreas: AdminAreaKey[];
    /** Full admin: every area, including areas added later (Super Admin always). */
    fullAdmin: boolean;
    /** Super Admin: can't be edited, renamed or deleted. */
    isSystem: boolean;
    permissions: RolePermissions;
    /** Most rows one export may hold (DAT-05); null = only the system limit. */
    exportRowLimit: number | null;
    /** Whose activity the role sees in Pulse, and whether it may export it. */
    pulse: PulseRights;
    /** One-word summary for the list: admin panel, every record, own records, or a mix. */
    access: RoleAccessSummary;
    userCount: number;
    inactiveUserCount: number;
    createdAt: string;
    createdBy: string | null;
    updatedAt: string;
    updatedBy: string | null;
}

type RoleRow = {
    id: number;
    name: string;
    description: string | null;
    adminPanel: boolean;
    adminAreasJson: string | null;
    isSystem: boolean;
    permissionsJson: string;
    exportRowLimit: number | null;
    pulseView: string;
    pulseExport: boolean;
    pulseLocation: boolean;
    createdAt: Date;
    createdBy: string | null;
    updatedAt: Date;
    updatedBy: string | null;
};

const parse = (json: string): unknown => {
    try {
        return JSON.parse(json);
    } catch {
        return {};
    }
};

function permissionsOf(row: Pick<RoleRow, 'name' | 'permissionsJson'>): RolePermissions {
    return isSuperAdminRole(row.name) ? FULL_PERMISSIONS : normalizePermissions(parse(row.permissionsJson));
}

const pulseOf = (row: Pick<RoleRow, 'name' | 'pulseView' | 'pulseExport' | 'pulseLocation'>): PulseRights => (isSuperAdminRole(row.name) ? FULL_PULSE : pulseRightsOf(row));

/** The columns to store. */
const storedPulse = ({ view, export: mayExport, location }: PulseRights) => ({ pulseView: view, pulseExport: view !== 'none' && mayExport, pulseLocation: view !== 'none' && location });

function toDto(row: RoleRow, counts: { active: number; inactive: number }): RoleDto {
    const permissions = permissionsOf(row);
    const grant = grantOfRow(row);
    const adminPanel = holdsAnyAdminArea(grant);
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        adminPanel,
        adminAreas: [...grant.areas],
        fullAdmin: grant.fullAdmin,
        isSystem: row.isSystem || isSuperAdminRole(row.name),
        permissions,
        exportRowLimit: isSuperAdminRole(row.name) ? null : row.exportRowLimit,
        pulse: pulseOf(row),
        access: accessSummary(adminPanel, permissions),
        userCount: counts.active,
        inactiveUserCount: counts.inactive,
        createdAt: row.createdAt.toISOString(),
        createdBy: row.createdBy,
        updatedAt: row.updatedAt.toISOString(),
        updatedBy: row.updatedBy,
    };
}

const fieldError = (message: string, status: number, code: string, path?: string) =>
    new HttpError(message, status, { code, ...(path ? { errors: [{ message, path: [path] }] satisfies ApiFieldError[] } : {}) });

const roleNotFound = () => HttpError.notFound('Role not found.');
const systemRole = () => fieldError('Super Admin always has full access and cannot be changed.', StatusCodes.BAD_REQUEST, 'SYSTEM_ROLE');

/** Users per role key (`normalizeRole`), split by active / inactive. */
async function countsByRole(client: TransactionClient | typeof prisma): Promise<Map<string, { active: number; inactive: number }>> {
    const groups = await client.user.groupBy({ by: ['role', 'isActive'], _count: { _all: true } });
    const out = new Map<string, { active: number; inactive: number }>();
    for (const g of groups) {
        const key = normalizeRole(g.role);
        const entry = out.get(key) ?? { active: 0, inactive: 0 };
        if (g.isActive) entry.active += g._count._all;
        else entry.inactive += g._count._all;
        out.set(key, entry);
    }
    return out;
}

const NO_USERS = { active: 0, inactive: 0 };

/** 409 DUPLICATE_RECORD when another role has the same name (any case, any dash style). */
async function assertNameFree(tx: TransactionClient, name: string, excludeId: number | null): Promise<void> {
    const key = normalizeRole(name);
    const rows = await tx.role.findMany({ select: { id: true, name: true } });
    if (rows.some((r) => r.id !== excludeId && normalizeRole(r.name) === key)) {
        throw fieldError(`A role named "${name}" already exists.`, StatusCodes.CONFLICT, 'DUPLICATE_RECORD', 'name');
    }
}

/** Users holding the role (matched by `normalizeRole`, as access is). */
async function holdersOf(tx: TransactionClient, roleName: string): Promise<{ id: number; isActive: boolean }[]> {
    const key = normalizeRole(roleName);
    const users = await tx.user.findMany({ select: { id: true, role: true, isActive: true } });
    return users.filter((u) => normalizeRole(u.role) === key).map(({ id, isActive }) => ({ id, isActive }));
}

export const ADMIN_ROSTER_MESSAGES = {
    SELF_LOCKOUT: 'This would take away admin access you hold yourself. Ask another admin to do it.',
    LAST_ADMIN: 'No active user would be left with full admin access.',
} as const;

/**
 * 403 ADMIN_AREA_NOT_HELD (SEC-10) unless the actor holds every admin area of each grant: an admin who isn't a full
 * admin can't give, take or manage admin access they don't hold. Full admins and Super Admin are never limited.
 */
function assertAreasHeld(actorGrant: AdminAreaGrant, grants: readonly AdminAreaGrant[], path?: string): void {
    for (const grant of grants) {
        const missing = areasNotHeld(actorGrant, grant);
        if (!lacksAny(missing)) continue;
        // Only the Pulse right is missing: the message belongs under Pulse.
        const field = path === 'adminAreas' && missing !== 'full' && missing.every((right) => right === 'seesEveryone') ? 'pulse' : path;
        throw fieldError(adminAreaNotHeldMessage(missing), StatusCodes.FORBIDDEN, 'ADMIN_AREA_NOT_HELD', field);
    }
}

/**
 * 400 SELF_LOCKOUT / LAST_ADMIN when, after the change, the actor would lose any admin area they hold, or no active user
 * would be left a full admin (adminAreas.ts `adminRosterIssue`). `grantAfter(user)` gives an active user's areas after
 * the change; `grantBefore` before it. Users are read in the transaction.
 */
async function assertAdminsKept(
    tx: TransactionClient,
    actor: AuthUser,
    grantBefore: (user: { role: string }) => AdminAreaGrant,
    grantAfter: (user: { role: string }) => AdminAreaGrant,
): Promise<void> {
    const users = await tx.user.findMany({ where: { isActive: true }, select: { id: true, role: true } });
    const issue = adminRosterIssue(
        actor.id,
        users.map((u) => ({ id: u.id, before: grantBefore(u), after: grantAfter(u) })),
    );
    if (issue) throw fieldError(ADMIN_ROSTER_MESSAGES[issue], StatusCodes.BAD_REQUEST, issue, 'adminAreas');
}

/** Audit snapshot: name, description, admin areas ('all' for a full admin), Pulse and one readable line per module. */
function snapshot(row: { name: string; description: string | null; grant: AdminAreaGrant; permissions: RolePermissions; exportRowLimit?: number | null; pulse: PulseRights }): Record<string, unknown> {
    const out: Record<string, unknown> = { name: row.name, description: row.description, adminAreas: adminAreasAuditValue(row.grant), exportRowLimit: row.exportRowLimit ?? null, pulse: describePulseRights(row.pulse) };
    for (const m of PERMISSION_MODULES) out[`permissions.${m.key}`] = describeModulePermissions(m, row.permissions[m.key]);
    return out;
}

function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { from: unknown; to: unknown }> {
    const out: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) out[key] = { from: before[key] ?? null, to: after[key] ?? null };
    }
    return out;
}

const audit = (tx: TransactionClient, actor: AuthUser, id: number, action: 'CREATE' | 'UPDATE' | 'DELETE', changes: unknown) =>
    auditService.record(tx, { entityType: 'Role', entityId: String(id), action, changedBy: actor.username, changes });

/** After a write: the user lookups (they show role names) and the role snapshot every access check reads. */
async function afterWrite(): Promise<void> {
    await invalidateUserCaches();
}

/**
 * The active people of `roleName` when going from `before` to `after` gives them admin areas they didn't hold (for the
 * admin access granted alert, SEC-12); empty otherwise (no query). `role`: their role after the change.
 */
async function grantChangesOf(tx: TransactionClient, roleName: string, role: string, before: AdminAreaGrant, after: AdminAreaGrant): Promise<AdminGrantChange[]> {
    if (!gainsAny(gainedAdminAreas(before, after))) return [];
    const key = normalizeRole(roleName);
    const users = await tx.user.findMany({ where: { isActive: true }, select: { username: true, fullName: true, role: true } });
    return users.filter((u) => normalizeRole(u.role) === key).map((u) => ({ username: u.username, name: u.fullName, role, before, after }));
}

export const roleService = {
    async list(): Promise<RoleDto[]> {
        const [rows, counts] = await Promise.all([prisma.role.findMany(), countsByRole(prisma)]);
        return rows
            .map((row) => toDto(row, counts.get(normalizeRole(row.name)) ?? NO_USERS))
            .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    },

    async get(id: number): Promise<RoleDto> {
        const row = await prisma.role.findUnique({ where: { id } });
        if (!row) throw roleNotFound();
        const counts = await countsByRole(prisma);
        return toDto(row, counts.get(normalizeRole(row.name)) ?? NO_USERS);
    },

    /**
     * 409 DUPLICATE_RECORD (name); 403 ADMIN_AREA_NOT_HELD (adminAreas) when an admin who isn't a full admin gives it
     * areas they don't hold (or full admin). A new role has no users, so it can't lock anybody out.
     */
    async create(actor: AuthUser, input: CreateRoleInput): Promise<RoleDto> {
        const permissions = normalizePermissions(input.permissions);
        // null = full admin; nothing asked = no admin access.
        const requested = requestedAdminAreas(input);
        const stored = { ...storedAdminAreas(requested === undefined ? [] : requested), ...storedPulse(input.pulse ?? TEAM_PULSE) };
        const row = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [ADMIN_ROSTER_LOCK]);
            await assertNameFree(tx, input.name, null);
            if (isSuperAdminRole(input.name)) throw fieldError('Super Admin is a built-in role.', StatusCodes.CONFLICT, 'DUPLICATE_RECORD', 'name');
            const grants = await roleGrantsIn(tx);
            assertAreasHeld(grantIn(grants, actor.role), [grantOfRow({ name: input.name, ...stored })], 'adminAreas');
            const created = await tx.role.create({
                data: {
                    name: input.name,
                    description: input.description ?? null,
                    ...stored,
                    permissionsJson: JSON.stringify(permissions),
                    exportRowLimit: input.exportRowLimit ?? null,
                    createdBy: actor.username,
                    updatedBy: actor.username,
                },
            });
            await audit(tx, actor, created.id, 'CREATE', snapshot({ ...created, grant: grantOfRow(created), permissions, pulse: pulseOf(created) }));
            return created;
        });
        await afterWrite();
        return toDto(row, NO_USERS);
    },

    /**
     * Saves the role. A rename renames it on its users. Taking admin areas away: 400 SELF_LOCKOUT when the actor holds
     * the role, 400 LAST_ADMIN when no active user would be left a full admin. 403 ADMIN_AREA_NOT_HELD (adminAreas) when
     * an admin who isn't a full admin edits a role holding areas they don't hold, or gives it such areas. 400 SYSTEM_ROLE
     * for Super Admin.
     */
    async update(actor: AuthUser, id: number, input: UpdateRoleInput): Promise<RoleDto> {
        const row = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [ADMIN_ROSTER_LOCK]);
            const before = await tx.role.findUnique({ where: { id } });
            if (!before) throw roleNotFound();
            if (before.isSystem || isSuperAdminRole(before.name)) throw systemRole();

            const name = input.name ?? before.name;
            if (name !== before.name) {
                await assertNameFree(tx, name, id);
                if (isSuperAdminRole(name)) throw fieldError('Super Admin is a built-in role.', StatusCodes.CONFLICT, 'DUPLICATE_RECORD', 'name');
            }
            const beforePermissions = permissionsOf(before);
            const permissions = input.permissions ? normalizePermissions(input.permissions) : beforePermissions;
            const requested = requestedAdminAreas(input, before);
            const pulse = input.pulse ?? pulseOf(before);
            const stored = {
                ...(requested === undefined ? { adminPanel: before.adminPanel, adminAreasJson: before.adminAreasJson } : storedAdminAreas(requested)),
                ...storedPulse(pulse),
            };
            const description = input.description !== undefined ? input.description : before.description;
            const exportRowLimit = input.exportRowLimit !== undefined ? input.exportRowLimit : before.exportRowLimit;

            const grants = await roleGrantsIn(tx);
            const beforeGrant = grantOfRow(before);
            const afterGrant = grantOfRow({ name, ...stored });
            assertAreasHeld(grantIn(grants, actor.role), [beforeGrant, afterGrant], 'adminAreas');
            if (losesAdminAreas(beforeGrant, afterGrant)) {
                const key = normalizeRole(before.name);
                await assertAdminsKept(
                    tx,
                    actor,
                    (u) => grantIn(grants, u.role),
                    (u) => (normalizeRole(u.role) === key ? afterGrant : grantIn(grants, u.role)),
                );
            }

            const changes = diff(
                snapshot({ ...before, grant: beforeGrant, permissions: beforePermissions, pulse: pulseOf(before) }),
                snapshot({ name, description, grant: afterGrant, permissions, exportRowLimit, pulse: pulseRightsOf(stored) }),
            );
            if (Object.keys(changes).length === 0) return { row: before, granted: [] as AdminGrantChange[] };

            // Read before the rename moves the holders to the new name.
            const granted = await grantChangesOf(tx, before.name, name, beforeGrant, afterGrant);
            const updated = await tx.role.update({
                where: { id },
                data: { name, description, ...stored, permissionsJson: JSON.stringify(permissions), exportRowLimit, updatedBy: actor.username },
            });
            if (name !== before.name) {
                const holders = await holdersOf(tx, before.name);
                if (holders.length) await tx.user.updateMany({ where: { id: { in: holders.map((h) => h.id) } }, data: { role: name } });
            }
            await audit(tx, actor, id, 'UPDATE', changes);
            return { row: updated, granted };
        });
        await afterWrite();
        // Its people gained admin areas: one security alert listing them (SEC-12).
        if (row.granted.length) void noteAdminGrants(actor.username, row.granted, { via: 'role_updated', roleEdited: row.row.name });
        return this.get(row.row.id);
    },

    /**
     * Deletes the role, moving its users (active and inactive) to `reassignTo`. 400 ROLE_IN_USE when it has users and no
     * `reassignTo`; 400 SELF_LOCKOUT / LAST_ADMIN when the move takes admin areas from the actor / leaves no active full
     * admin; 403 SUPER_ADMIN_ONLY when a non-Super Admin moves users to Super Admin; 403 ADMIN_AREA_NOT_HELD when an
     * admin who isn't a full admin deletes a role holding areas they don't hold, or moves its users to one; 400
     * SYSTEM_ROLE for Super Admin.
     */
    async remove(actor: AuthUser, id: number, input: DeleteRoleInput): Promise<{ id: number; movedUsers: number }> {
        const moved = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [ADMIN_ROSTER_LOCK]);
            const role = await tx.role.findUnique({ where: { id } });
            if (!role) throw roleNotFound();
            if (role.isSystem || isSuperAdminRole(role.name)) throw systemRole();
            const grants = await roleGrantsIn(tx);
            const actorGrant = grantIn(grants, actor.role);
            const fromGrant = grantOfRow(role);
            assertAreasHeld(actorGrant, [fromGrant]);
            const holders = await holdersOf(tx, role.name);

            let target: { id: number; name: string } | null = null;
            let granted: AdminGrantChange[] = [];
            if (holders.length) {
                if (!input.reassignTo) {
                    const n = holders.length;
                    throw fieldError(
                        `${n} ${n === 1 ? 'user has' : 'users have'} this role. Pick the role to move ${n === 1 ? 'them' : 'them'} to.`,
                        StatusCodes.BAD_REQUEST,
                        'ROLE_IN_USE',
                        'reassignTo',
                    );
                }
                if (input.reassignTo === id) throw fieldError('Pick a different role.', StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'reassignTo');
                target = await tx.role.findUnique({ where: { id: input.reassignTo }, select: { id: true, name: true } });
                if (!target) throw fieldError('The role to move users to no longer exists.', StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'reassignTo');
                if (isSuperAdminRole(target.name) && !isSuperAdminRole(actor.role)) {
                    throw fieldError('Only a Super Admin can give users the Super Admin role.', StatusCodes.FORBIDDEN, 'SUPER_ADMIN_ONLY', 'reassignTo');
                }
                const toGrant = grantIn(grants, target.name);
                assertAreasHeld(actorGrant, [toGrant], 'reassignTo');
                if (losesAdminAreas(fromGrant, toGrant)) {
                    const fromKey = normalizeRole(role.name);
                    await assertAdminsKept(
                        tx,
                        actor,
                        (u) => grantIn(grants, u.role),
                        (u) => (normalizeRole(u.role) === fromKey ? toGrant : grantIn(grants, u.role)),
                    );
                }
                granted = await grantChangesOf(tx, role.name, target.name, fromGrant, toGrant);
                await tx.user.updateMany({ where: { id: { in: holders.map((h) => h.id) } }, data: { role: target.name } });
            }
            await tx.role.delete({ where: { id } });
            await audit(tx, actor, id, 'DELETE', {
                ...snapshot({ ...role, grant: fromGrant, permissions: permissionsOf(role), pulse: pulseOf(role) }),
                ...(target ? { reassignedTo: target.name, movedUsers: holders.length } : {}),
            });
            return { moved: holders.length, granted };
        });
        await afterWrite();
        // Its people moved to a role holding more admin areas: one security alert listing them (SEC-12).
        if (moved.granted.length) void noteAdminGrants(actor.username, moved.granted, { via: 'role_removed' });
        return { id, movedUsers: moved.moved };
    },
};
