import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { adminAreaNotHeldMessage, type AdminAreaGrant } from '../roles/adminAreas.js';
import { grantIn, roleGrantsIn } from '../roles/roleGrants.js';
import { adminAreasNotHeldIssue, SUPER_ADMIN_ONLY_MESSAGE, superAdminOnly } from './userAdmin.rules.js';

/**
 * The application lock every write to one user takes (`acquireLocks`): Admin › Users, My Profile, and the user's
 * security groups set from the user drawer.
 */
export const userLockKey = (id: number) => `user:id:${id}`;

/** Every role's admin areas, read on `db` (the write's transaction, or prisma outside one). */
export type RoleGrants = ReadonlyMap<string, AdminAreaGrant>;

const forbidden = (message: string, code: string, path?: string) =>
    new HttpError(message, StatusCodes.FORBIDDEN, { code, ...(path ? { errors: [{ message, path: [path] }] satisfies ApiFieldError[] } : {}) });

/**
 * Who may manage whom, wherever an admin acts on a person (Admin › Users, Sessions sign-outs, a company email set in
 * API Integrations, a set-password link re-sent from the Email Queue): 403 SUPER_ADMIN_ONLY when a non-Super Admin
 * touches a Super Admin (or gives / takes the role); 403 ADMIN_AREA_NOT_HELD (SEC-10) when an admin who isn't a full
 * admin touches a user whose role, before (`targetRole`) or after the change (`nextRole`), holds admin areas they
 * don't hold. Read on `db` so it sees the roles as the write does. Returns the role grants it read, for reuse.
 */
export async function assertMayManageUser(
    db: TransactionClient | typeof prisma,
    actor: AuthUser,
    targetRole: string | null,
    nextRole: string | null,
    path?: string,
): Promise<RoleGrants> {
    if (superAdminOnly(actor.role, targetRole, nextRole)) throw forbidden(SUPER_ADMIN_ONLY_MESSAGE, 'SUPER_ADMIN_ONLY', path);
    const grants = await roleGrantsIn(db);
    const missing = adminAreasNotHeldIssue(
        grantIn(grants, actor.role),
        targetRole === null ? null : grantIn(grants, targetRole),
        nextRole === null ? null : grantIn(grants, nextRole),
    );
    if (missing) throw forbidden(adminAreaNotHeldMessage(missing), 'ADMIN_AREA_NOT_HELD', path);
    return grants;
}
