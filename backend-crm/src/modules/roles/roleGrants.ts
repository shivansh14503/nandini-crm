import type { prisma, TransactionClient } from '../../config/prisma.js';
import { FULL_ADMIN_AREAS, NO_ADMIN_AREAS, parseAdminAreas, type AdminAreaGrant } from './adminAreas.js';
import { isSuperAdminRole, normalizeRole } from './roleDefaults.js';

/**
 * Admin areas read from the Roles table (SEC-10), for the checks that must see the database as the write sees it
 * (Admin › Roles, Admin › Users, and every other place an admin manages a person): not the in-process snapshot, which
 * another instance may hold up to 15 s stale. Free of service imports, so any module can use it without a cycle.
 */

/** The admin areas a stored role holds (Super Admin: full admin). */
export function grantOfRow(row: { name: string; adminPanel: boolean; adminAreasJson: string | null }): AdminAreaGrant {
    return isSuperAdminRole(row.name) ? FULL_ADMIN_AREAS : parseAdminAreas(row.adminPanel, row.adminAreasJson);
}

/** Every role's admin areas, read on `db` (the write's transaction, or prisma outside one), by `normalizeRole` key. */
export async function roleGrantsIn(db: TransactionClient | typeof prisma): Promise<Map<string, AdminAreaGrant>> {
    const rows = await db.role.findMany({ select: { name: true, adminPanel: true, adminAreasJson: true } });
    return new Map(rows.map((r) => [normalizeRole(r.name), grantOfRow(r)]));
}

/** The areas `roleName` holds in `grants`: Super Admin always all; a name no role matches none (as access is). */
export function grantIn(grants: ReadonlyMap<string, AdminAreaGrant>, roleName: string | null | undefined): AdminAreaGrant {
    if (isSuperAdminRole(roleName)) return FULL_ADMIN_AREAS;
    return grants.get(normalizeRole(roleName ?? '')) ?? NO_ADMIN_AREAS;
}
