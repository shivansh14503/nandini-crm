/**
 * Admin areas (admin plan SEC-10, Jira CRM-220): the sections of the admin home that a role can be given one by one
 * (Admin › Roles › Admin access), so HR can hold Users and security without Company or Customization. Pure and free of
 * imports, so roles, settings and the access checks can all read it without a cycle. Unit tested in adminAreas.test.ts.
 *
 * How a role stores them (`Roles.adminPanel` + `Roles.adminAreasJson`):
 *   - `adminPanel` off                      → no areas (whatever `adminAreasJson` holds);
 *   - `adminPanel` on, `adminAreasJson` NULL → full admin: every area, including areas added later (every role that
 *                                             opened the admin panel before SEC-10 reads this way);
 *   - `adminPanel` on, a JSON array          → only those areas (unknown keys dropped).
 * Super Admin is always a full admin. Writes keep `adminPanel` = "holds at least one area" (`storedAdminAreas`).
 */

/**
 * The area keys, in the admin home's order: the same keys as frontend `config/adminPages.tsx` ADMIN_AREAS
 * (settings.registry.test.ts checks). Roles store them: never rename one.
 */
export const ADMIN_AREA_KEYS = ['users', 'company', 'customization', 'automation', 'sales', 'service', 'channels', 'data', 'monitoring', 'pulse'] as const;
export type AdminAreaKey = (typeof ADMIN_AREA_KEYS)[number];

/** What error messages and the audit log call each area (the admin home's section titles). */
export const ADMIN_AREA_LABELS: Record<AdminAreaKey, string> = {
    users: 'Users and security',
    company: 'Company',
    customization: 'Customization',
    automation: 'Automation',
    sales: 'Sales setup',
    service: 'Service setup',
    channels: 'Channels and integrations',
    data: 'Data',
    monitoring: 'Monitoring',
    pulse: 'Pulse settings',
};

/**
 * What only somebody who holds it may give or manage: an admin area, or `seesEveryone`, a role that sees everybody's
 * activity in Pulse (roles/pulseRights.ts). That one opens no page of Admin, but is as much to be careful with.
 */
export const GUARDED_RIGHT_KEYS = [...ADMIN_AREA_KEYS, 'seesEveryone'] as const;
export type GuardedRight = (typeof GUARDED_RIGHT_KEYS)[number];

export const GUARDED_RIGHT_LABELS: Record<GuardedRight, string> = { ...ADMIN_AREA_LABELS, seesEveryone: 'Everyone’s activity in Pulse' };

/** The 403 message of an admin route or setting whose area the role doesn't hold. */
export const ADMIN_AREA_DENIED_MESSAGE = "You don't have access to this part of Admin.";

const KNOWN: ReadonlySet<string> = new Set(ADMIN_AREA_KEYS);

export function isAdminAreaKey(value: unknown): value is AdminAreaKey {
    return typeof value === 'string' && KNOWN.has(value);
}

/** The admin areas a role (or a user, through their role) holds. `areas` lists every key for a full admin. */
export interface AdminAreaGrant {
    /** Every area, including areas added later (the role's areas are not a list). */
    fullAdmin: boolean;
    areas: readonly AdminAreaKey[];
    /** The role sees everybody's activity in Pulse; guarded like an area (GUARDED_RIGHT_KEYS). */
    seesEveryone?: boolean;
}

export const NO_ADMIN_AREAS: AdminAreaGrant = Object.freeze({ fullAdmin: false, areas: Object.freeze([]) as readonly AdminAreaKey[] });
export const FULL_ADMIN_AREAS: AdminAreaGrant = Object.freeze({ fullAdmin: true, areas: ADMIN_AREA_KEYS });

/** Known keys only, each once, in ADMIN_AREA_KEYS order. */
export function cleanAdminAreas(values: readonly unknown[]): AdminAreaKey[] {
    const wanted = new Set(values.filter(isAdminAreaKey));
    return ADMIN_AREA_KEYS.filter((key) => wanted.has(key));
}

/**
 * The areas a stored role holds. `adminPanel` off → none; on with no list (NULL, or a JSON `null`) → full admin; on
 * with a list → those areas, even when the list names every key (it is still a list: an area added later is not
 * included). A list left empty by unknown keys, or a value that isn't a list (not valid JSON), holds no area.
 */
export function parseAdminAreas(adminPanel: boolean, json: string | null | undefined): AdminAreaGrant {
    if (!adminPanel) return NO_ADMIN_AREAS;
    if (json === null || json === undefined) return FULL_ADMIN_AREAS;
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        return NO_ADMIN_AREAS;
    }
    if (parsed === null) return FULL_ADMIN_AREAS;
    if (!Array.isArray(parsed)) return NO_ADMIN_AREAS;
    const areas = cleanAdminAreas(parsed);
    return areas.length ? { fullAdmin: false, areas } : NO_ADMIN_AREAS;
}

/**
 * The columns to store for the areas an admin picked: null = full admin. A list that ticks every area is stored as full
 * admin too (it then also gets areas added later), and an empty one as no admin access.
 */
export function storedAdminAreas(input: readonly AdminAreaKey[] | null): { adminPanel: boolean; adminAreasJson: string | null } {
    if (input === null) return { adminPanel: true, adminAreasJson: null };
    const areas = cleanAdminAreas(input);
    if (areas.length === 0) return { adminPanel: false, adminAreasJson: null };
    if (areas.length === ADMIN_AREA_KEYS.length) return { adminPanel: true, adminAreasJson: null };
    return { adminPanel: true, adminAreasJson: JSON.stringify(areas) };
}

/** Whether the grant holds `area` (a full admin holds every area). */
export function holdsAdminArea(grant: AdminAreaGrant, area: AdminAreaKey): boolean {
    return grant.fullAdmin || grant.areas.includes(area);
}

/** Whether the grant holds at least one area (it opens the admin panel). */
export const holdsAnyAdminArea = (grant: AdminAreaGrant): boolean => grant.fullAdmin || grant.areas.length > 0;

/**
 * What `wanted` holds that `actor` doesn't: `'full'` when `wanted` is a full admin and the actor isn't (a non-full
 * admin never holds "every area, including later ones"), else the missing areas and rights (empty = nothing missing). A
 * full admin holds everything: one whose own role doesn't see everyone in Pulse can still give that right.
 */
export function areasNotHeld(actor: AdminAreaGrant, wanted: AdminAreaGrant): GuardedRight[] | 'full' {
    if (actor.fullAdmin) return [];
    if (wanted.fullAdmin) return 'full';
    return [...wanted.areas.filter((area) => !actor.areas.includes(area)), ...(wanted.seesEveryone && !actor.seesEveryone ? (['seesEveryone'] as const) : [])];
}

/** Whether `areasNotHeld` found anything. */
export const lacksAny = (missing: GuardedRight[] | 'full'): boolean => missing === 'full' || missing.length > 0;

/** Whether going from `before` to `after` takes away any area (or full admin) `before` held. Seeing everyone in Pulse is no admin access. */
export function losesAdminAreas(before: AdminAreaGrant, after: AdminAreaGrant): boolean {
    const missing = areasNotHeld(after, before);
    return missing === 'full' || missing.some(isAdminAreaKey);
}

/** "Users and security, Data" / "full admin access" for messages. */
export function describeAdminAreas(missing: readonly GuardedRight[] | 'full'): string {
    if (missing === 'full') return 'full admin access';
    return missing.map((right) => GUARDED_RIGHT_LABELS[right]).join(', ');
}

/** The 403 ADMIN_AREA_NOT_HELD message: an admin may only give or manage admin access they hold themselves. */
export function adminAreaNotHeldMessage(missing: readonly GuardedRight[] | 'full'): string {
    if (missing === 'full') return 'Only a full admin can give or manage full admin access.';
    return `You can only give or manage admin access you hold yourself. You don't hold: ${describeAdminAreas(missing)}.`;
}

/** The audit log's value for a grant: 'all' for a full admin, else the area keys (empty = no admin access). */
export const adminAreasAuditValue = (grant: AdminAreaGrant): 'all' | AdminAreaKey[] => (grant.fullAdmin ? 'all' : [...grant.areas]);

// ── Keeping someone able to administer ───────────────────────────────────────

export type AdminRosterIssue = 'SELF_LOCKOUT' | 'LAST_ADMIN';

/** An active user, with the areas they hold before a change and after it (`after` null = deactivated by it). */
export interface AdminRosterEntry {
    id: number;
    before: AdminAreaGrant;
    after: AdminAreaGrant | null;
}

/**
 * Whether a change (a role's areas, a user's role, a deactivation) would leave the company unable to administer:
 * `SELF_LOCKOUT` when it takes away any area the actor holds now (or their full admin), `LAST_ADMIN` when no active user
 * would be left a full admin (and one was before). `users` = every active user before the change. Null when it is fine.
 */
export function adminRosterIssue(actorId: number, users: readonly AdminRosterEntry[]): AdminRosterIssue | null {
    const me = users.find((u) => u.id === actorId);
    if (me && losesAdminAreas(me.before, me.after ?? NO_ADMIN_AREAS)) return 'SELF_LOCKOUT';
    const fullBefore = users.some((u) => u.before.fullAdmin);
    const fullAfter = users.some((u) => u.after?.fullAdmin === true);
    if (fullBefore && !fullAfter) return 'LAST_ADMIN';
    return null;
}
