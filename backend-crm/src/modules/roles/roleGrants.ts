import type { prisma, TransactionClient } from '../../config/prisma.js';
import { FULL_ADMIN_AREAS, NO_ADMIN_AREAS, parseAdminAreas, type AdminAreaGrant } from './adminAreas.js';
import { pulseRightsOf } from './pulseRights.js';
import { isSuperAdminRole, normalizeRole } from './roleDefaults.js';

/**
 * Admin areas read from the Roles table (SEC-10), for the checks that must see the database as the write sees it
 * (Admin › Roles, Admin › Users, and every other place an admin manages a person): not the in-process snapshot, which
 * another instance may hold up to 15 s stale. Free of service imports, so any module can use it without a cycle.
 */

const SUPER_ADMIN_GRANT: AdminAreaGrant = Object.freeze({ ...FULL_ADMIN_AREAS, seesEveryone: true });

/** What `grantOfRow` reads of a role. */
export const GRANT_COLUMNS = { name: true, adminPanel: true, adminAreasJson: true, pulseView: true, pulseExport: true, pulseLocation: true } as const;

/** The admin areas a stored role holds, and whether it sees everyone in Pulse (Super Admin: full admin). */
export function grantOfRow(row: { name: string; adminPanel: boolean; adminAreasJson: string | null; pulseView: string; pulseExport: boolean; pulseLocation: boolean }): AdminAreaGrant {
    if (isSuperAdminRole(row.name)) return SUPER_ADMIN_GRANT;
    return { ...parseAdminAreas(row.adminPanel, row.adminAreasJson), seesEveryone: pulseRightsOf(row).view === 'all' };
}

/** Every role's admin areas, read on `db` (the write's transaction, or prisma outside one), by `normalizeRole` key. */
export async function roleGrantsIn(db: TransactionClient | typeof prisma): Promise<Map<string, AdminAreaGrant>> {
    const rows = await db.role.findMany({ select: GRANT_COLUMNS });
    return new Map(rows.map((r) => [normalizeRole(r.name), grantOfRow(r)]));
}

/** The areas `roleName` holds in `grants`: Super Admin always all; a name no role matches none (as access is). */
export function grantIn(grants: ReadonlyMap<string, AdminAreaGrant>, roleName: string | null | undefined): AdminAreaGrant {
    if (isSuperAdminRole(roleName)) return SUPER_ADMIN_GRANT;
    return grants.get(normalizeRole(roleName ?? '')) ?? NO_ADMIN_AREAS;
}
