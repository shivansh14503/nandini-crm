'use client';

import { useCallback, useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { isAdminUser } from '@/utils/adminRoles';
import {
    levelAllowsRecord,
    levelOf,
    openLevel,
    type AccessLevel,
    type OwnedRecord,
    type PermissionAction,
    type PermissionModule,
} from '@/utils/permissions';

export interface Permissions {
    /**
     * The level the signed-in user's role gives `action` on `module` (All when the role's set isn't known yet). `view`
     * is opening a record: the most generous of View, Edit and Delete (CRM-480); `canList` is the list itself.
     */
    level(module: PermissionModule, action: PermissionAction): AccessLevel;
    /** Whether the role shows the module's list (its View is not None). */
    canList(module: PermissionModule): boolean;
    /** Whether the role allows `action` on `module` at all. */
    can(module: PermissionModule, action: PermissionAction): boolean;
    /** Whether the role allows `action` on this record (Own: the user's own or created records; Group: their teammates' too). */
    canRecord(module: PermissionModule, action: PermissionAction, record: OwnedRecord | null | undefined): boolean;
    /** Whether the opportunity is locked for the role: it has a sub-opportunity and the role lacks Edit after sub-opportunity (CRM-694). */
    parentLocked(opportunity: { hasSubOpportunities?: boolean } | null | undefined): boolean;
    /** Opens the admin panel. */
    isAdmin: boolean;
}

/**
 * What the signed-in user's role allows (Admin › Roles), to hide buttons and menu items the role can't use. The API
 * enforces the same rules, so a hidden button is a convenience, never the only check.
 */
export function usePermissions(): Permissions {
    const { user } = useAuth();
    const permissions = user?.access?.permissions;
    const username = user?.username ?? '';
    const teammates = user?.access?.teammates;
    const level = useCallback(
        (module: PermissionModule, action: PermissionAction): AccessLevel =>
            !permissions ? 'all' : action === 'view' ? openLevel(permissions, module) : levelOf(permissions, module, action),
        [permissions],
    );
    const isAdmin = isAdminUser(user);
    return useMemo(
        () => ({
            level,
            can: (module, action) => level(module, action) !== 'none',
            canList: (module) => !permissions || levelOf(permissions, module, 'view') !== 'none',
            canRecord: (module, action, record) => levelAllowsRecord(level(module, action), username, record, teammates),
            parentLocked: (opportunity) => Boolean(opportunity?.hasSubOpportunities) && level('opportunities', 'editParent') === 'none',
            isAdmin,
        }),
        [level, permissions, username, teammates, isAdmin],
    );
}
