import type { User } from '@/types/auth.types';
import type { PulseRights } from '@/types/role.types';
import { ADMIN_AREAS, type AdminAreaKey } from '@/config/adminPages';

/** Roles that opened the admin panel before Admin › Roles; only a fallback for a user object without `access`. */
const LEGACY_ADMIN_ROLES: ReadonlySet<string> = new Set(['admin', 'administrator', 'super admin']);

/** Every admin area key, in the admin home's order. */
export const ALL_ADMIN_AREA_KEYS: readonly AdminAreaKey[] = ADMIN_AREAS.map((a) => a.key);

/**
 * Short names of the areas for badges ("Admin: Users, Data"); the admin home and the Roles editor use the full titles
 * of ADMIN_AREAS. A Record, so a new area can't be added without its short name.
 */
const ADMIN_AREA_SHORT_TITLES: Record<AdminAreaKey, string> = {
    users: 'Users',
    company: 'Company',
    customization: 'Customization',
    automation: 'Automation',
    sales: 'Sales',
    service: 'Service',
    channels: 'Channels',
    data: 'Data',
    monitoring: 'Monitoring',
    pulse: 'Pulse',
};

/** The admin side of a user's or a role's access, as the API sends it (older servers send `adminPanel` alone). */
export interface AdminAccessLike {
    adminPanel?: boolean;
    adminAreas?: readonly string[] | null;
    fullAdmin?: boolean;
    superAdmin?: boolean;
    /** Whose activity it sees in Pulse; seeing everyone is guarded like an admin area. */
    pulse?: Pick<PulseRights, 'view'>;
}

/** What an admin holds, and so may give and manage: admin areas, and seeing everyone in Pulse. */
export interface AdminGrant {
    fullAdmin: boolean;
    areas: AdminAreaKey[];
    seesEveryone: boolean;
}

type UserLike = Pick<User, 'role' | 'access'> | null | undefined;

/** Which admin areas an access holds: every area for a full admin, the known listed areas otherwise. Pure. */
export function adminAreasOfAccess(access: AdminAccessLike | null | undefined): { fullAdmin: boolean; areas: AdminAreaKey[] } {
    if (!access) return { fullAdmin: false, areas: [] };
    // Super Admin is always a full admin. An older payload (adminPanel without adminAreas) meant every area.
    const full = Boolean(access.superAdmin) || (Boolean(access.adminPanel) && (access.fullAdmin ?? access.adminAreas == null));
    if (full) return { fullAdmin: true, areas: [...ALL_ADMIN_AREA_KEYS] };
    if (!access.adminPanel) return { fullAdmin: false, areas: [] };
    const held = new Set(access.adminAreas ?? []);
    return { fullAdmin: false, areas: ALL_ADMIN_AREA_KEYS.filter((key) => held.has(key)) };
}

/** The user's access, or the legacy fallback for a user object without one (old admin role names = full admin). */
function accessOf(user: UserLike): AdminAccessLike | null {
    if (!user) return null;
    if (user.access) return user.access;
    return LEGACY_ADMIN_ROLES.has((user.role ?? '').trim().toLowerCase()) ? { adminPanel: true } : null;
}

/** The admin areas the signed-in user holds (every area for a full admin), in the admin home's order. */
export function adminAreasOf(user: UserLike): AdminAreaKey[] {
    return adminAreasOfAccess(accessOf(user)).areas;
}

/** Full admin: every admin area, including areas added later (the API's `isFullAdmin`). */
export function isFullAdmin(user: UserLike): boolean {
    return adminAreasOfAccess(accessOf(user)).fullAdmin;
}

/**
 * Whether the user holds the admin area, or any of the areas of a list (the API's `hasAdminArea` /
 * `requireAdminArea`). A full admin holds every area.
 */
export function hasAdminArea(user: UserLike, area: AdminAreaKey | readonly AdminAreaKey[]): boolean {
    const wanted: readonly AdminAreaKey[] = typeof area === 'string' ? [area] : area;
    const held = adminAreasOf(user);
    return wanted.some((key) => held.includes(key));
}

/**
 * Whether the signed-in user's role opens the admin panel (holds at least one admin area), as the API's
 * `requireAdmin` decides it. Reads `user.access`; a user object without it (an older cached sign-in) falls back to the
 * old role names.
 */
export function isAdminUser(user: UserLike): boolean {
    return adminAreasOf(user).length > 0;
}

/** The area's title on the admin home ("Users and security"). */
export function adminAreaTitle(area: AdminAreaKey): string {
    return ADMIN_AREAS.find((a) => a.key === area)?.title ?? area;
}

/**
 * The note an admin who holds other areas but not this page's sees ("Your admin access doesn't include
 * Customization."). Pure.
 */
export function missingAreaMessage(area: AdminAreaKey | readonly AdminAreaKey[]): string {
    const titles = (typeof area === 'string' ? [area] : area).map(adminAreaTitle);
    const named = titles.length > 1 ? `${titles.slice(0, -1).join(', ')} or ${titles[titles.length - 1]}` : titles[0];
    return `Your admin access doesn't include ${named}. Ask an Admin or Super Admin to add it to your role.`;
}

/** The areas' short names, in the admin home's order ("Users, Data"). Pure. */
export function adminAreasShortLabel(areas: readonly string[]): string {
    return ALL_ADMIN_AREA_KEYS.filter((key) => areas.includes(key))
        .map((key) => ADMIN_AREA_SHORT_TITLES[key])
        .join(', ');
}

/** How many area names a role badge spells out before it sums up the rest as "+N more". */
const BADGE_AREA_NAMES = 2;

/**
 * The areas' short names for a badge, kept short enough for a role card or a table cell: the first two in the admin
 * home's order, then "+N more" ("Users, Company +3 more"). The full list goes in the badge's tooltip. Pure.
 */
export function adminAreasBadgeLabel(areas: readonly string[]): string {
    const names = ALL_ADMIN_AREA_KEYS.filter((key) => areas.includes(key)).map((key) => ADMIN_AREA_SHORT_TITLES[key]);
    if (names.length <= BADGE_AREA_NAMES) return names.join(', ');
    return `${names.slice(0, BADGE_AREA_NAMES).join(', ')} +${names.length - BADGE_AREA_NAMES} more`;
}

/**
 * Of the areas a role would get (null = full admin), the ones the acting admin doesn't hold, so may not grant (the
 * API's `ADMIN_AREA_NOT_HELD`): 'full' when the role would be a full admin and the actor isn't one. A full admin
 * lacks nothing. Pure.
 */
export function adminAreasNotHeld(actor: { fullAdmin: boolean; areas: readonly AdminAreaKey[] }, wanted: readonly AdminAreaKey[] | null): AdminAreaKey[] | 'full' {
    if (actor.fullAdmin) return [];
    if (wanted === null) return 'full';
    return wanted.filter((key) => !actor.areas.includes(key));
}

/** Whether the acting admin may give or manage a role that sees everyone in Pulse: they do themselves, or are a full admin. Pure. */
export const mayGiveEveryone = (actor: AdminGrant): boolean => actor.fullAdmin || actor.seesEveryone;

/**
 * Whether the acting admin holds everything of a role (or of a user's role) that only its holders may give, so may give
 * it, edit it or manage its people (the API's ADMIN_AREA_NOT_HELD). A full admin may always; a role nobody knows is left
 * to the API. Pure.
 */
export function mayManageRole(actor: AdminGrant, role: AdminAccessLike | null | undefined): boolean {
    if (!role) return true;
    if (role.pulse?.view === 'all' && !mayGiveEveryone(actor)) return false;
    const grant = adminAreasOfAccess(role);
    const missing = adminAreasNotHeld(actor, grant.fullAdmin ? null : grant.areas);
    return missing !== 'full' && missing.length === 0;
}

/** The acting admin's own grant, for `mayManageRole` / `adminAreasNotHeld`. */
export function adminGrantOf(user: UserLike): AdminGrant {
    const access = accessOf(user);
    return { ...adminAreasOfAccess(access), seesEveryone: access?.pulse?.view === 'all' };
}
