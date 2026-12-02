import type { AdminAreaKey } from '@/config/adminPages';
import type { RoleDto } from '@/types/role.types';
import { ALL_ADMIN_AREA_KEYS, adminAreasOfAccess } from '@/utils/adminRoles';

/** The Roles editor's "Admin access" choice (SEC-10). */
export type AdminAccessMode = 'none' | 'full' | 'some';

/** The choice a stored value shows: null = full admin, [] = no admin access, a list = some areas. Pure. */
export function adminAccessModeOf(adminAreas: readonly AdminAreaKey[] | null): AdminAccessMode {
    if (adminAreas === null) return 'full';
    return adminAreas.length === 0 ? 'none' : 'some';
}

/**
 * What the editor sends as `adminAreas` for a choice and the ticked areas (null = full admin), in the admin home's
 * order. "Some areas" with nothing ticked is no admin access, as the API stores it. Pure.
 */
export function adminAreasPayload(mode: AdminAccessMode, ticked: readonly AdminAreaKey[]): AdminAreaKey[] | null {
    if (mode === 'full') return null;
    if (mode === 'none') return [];
    return ALL_ADMIN_AREA_KEYS.filter((key) => ticked.includes(key));
}

/** A role's admin areas as the editor's payload value: null for a full admin (Super Admin always is one). Pure. */
export function roleAdminAreas(role: Pick<RoleDto, 'adminPanel' | 'adminAreas' | 'fullAdmin' | 'isSystem'>): AdminAreaKey[] | null {
    const { fullAdmin, areas } = adminAreasOfAccess({ ...role, superAdmin: role.isSystem });
    return fullAdmin ? null : areas;
}
