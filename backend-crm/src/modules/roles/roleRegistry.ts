import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { reportsByManager } from '../assignment/assignmentRules.js';
import { teammatesByUser } from '../security-groups/securityGroup.tree.js';
import { FULL_ADMIN_AREAS, holdsAdminArea, holdsAnyAdminArea, NO_ADMIN_AREAS, parseAdminAreas, type AdminAreaKey } from './adminAreas.js';
import { FULL_PERMISSIONS, normalizePermissions } from './permissions.js';
import { FULL_PULSE, NO_PULSE, pulseRightsOf, TEAM_PULSE, type PulseRights } from './pulseRights.js';
import { adminGrantOf, isSuperAdminRole, LEGACY_ADMIN_ROLES, legacyRole, normalizeRole, type ResolvedRole } from './roleDefaults.js';

/**
 * In-process snapshot of Admin › Roles (every role with its permissions) and each user's current role, so the access
 * checks stay synchronous. `authenticate` calls `ensureFresh()` on every request: the snapshot is re-read when it is
 * older than REFRESH_MS, and at once in the process that saved a role or a user's role (`refresh()`). Another API
 * instance picks a change up within REFRESH_MS.
 *
 * Reading the user's role from here (not from the session token) means a renamed role or a changed permission applies
 * to signed-in users without signing them out.
 *
 * The snapshot also holds Admin › Security Groups as each user's teammates (security-groups/securityGroup.tree.ts), which
 * a role's "Group" level reads. Saving a group or its members refreshes it the same way. And each user's reports
 * (Reports to), for the assignment rules (SEC-07); saving a user refreshes it.
 */

const REFRESH_MS = 15_000;

interface Snapshot {
    loadedAt: number;
    roles: Map<string, ResolvedRole>;
    userRoles: Map<number, string>;
    /** Every user with their role, active or not. */
    everybody: readonly { username: string; role: string }[];
    /** Lower-cased username → usernames their "Group" level covers (themselves included); absent = in no active group. */
    teammates: Map<string, string[]>;
    /** Lower-cased username → everyone below them in Reports to (Admin › Users), at any depth; absent = nobody. */
    reports: Map<string, string[]>;
    /** Lower-cased username → the active helpdesk teams (SecurityGroup ids) they are a member of and those they lead. */
    helpdeskTeams: Map<string, HelpdeskTeamsOfUser>;
}

export interface HelpdeskTeamsOfUser {
    member: number[];
    lead: number[];
}

const NO_HELPDESK_TEAMS: HelpdeskTeamsOfUser = { member: [], lead: [] };

/** Each user's helpdesk teams from the groups, their members and the users (id → username). Archived teams count for nobody. Pure. */
export function helpdeskTeamsByUser(
    groups: readonly { id: number; isActive: boolean; isHelpdeskTeam: boolean; teamLeadId: number | null }[],
    members: readonly { groupId: number; username: string }[],
    users: readonly { id: number; username: string }[],
): Map<string, HelpdeskTeamsOfUser> {
    const teams = new Map(groups.filter((g) => g.isActive && g.isHelpdeskTeam).map((g) => [g.id, g]));
    const usernameOf = new Map(users.map((u) => [u.id, u.username]));
    const out = new Map<string, HelpdeskTeamsOfUser>();
    const entry = (username: string) => {
        const key = username.trim().toLowerCase();
        const found = out.get(key) ?? { member: [], lead: [] };
        out.set(key, found);
        return found;
    };
    for (const m of members) if (teams.has(m.groupId)) entry(m.username).member.push(m.groupId);
    for (const team of teams.values()) {
        const lead = team.teamLeadId === null ? undefined : usernameOf.get(team.teamLeadId);
        if (lead) entry(lead).lead.push(team.id);
    }
    return out;
}

let snapshot: Snapshot | null = null;
let loading: Promise<void> | null = null;

function toResolved(row: { name: string; adminPanel: boolean; adminAreasJson: string | null; permissionsJson: string; exportRowLimit?: number | null; pulseView: string; pulseExport: boolean; pulseLocation: boolean }): ResolvedRole {
    const superAdmin = isSuperAdminRole(row.name);
    const areas = superAdmin ? FULL_ADMIN_AREAS : parseAdminAreas(row.adminPanel, row.adminAreasJson);
    let parsed: unknown = {};
    try {
        parsed = JSON.parse(row.permissionsJson);
    } catch {
        logger.warn({ role: row.name }, 'Role permissions are not valid JSON; treating them as no access');
    }
    return {
        name: row.name,
        adminPanel: holdsAnyAdminArea(areas),
        adminAreas: areas.areas,
        fullAdmin: areas.fullAdmin,
        superAdmin,
        permissions: superAdmin ? FULL_PERMISSIONS : normalizePermissions(parsed),
        exportRowLimit: superAdmin ? null : (row.exportRowLimit ?? null),
        pulse: superAdmin ? FULL_PULSE : pulseRightsOf(row),
    };
}

async function load(): Promise<void> {
    const [roles, users, groups, members] = await Promise.all([
        prisma.role.findMany({ select: { name: true, adminPanel: true, adminAreasJson: true, permissionsJson: true, exportRowLimit: true, pulseView: true, pulseExport: true, pulseLocation: true } }),
        prisma.user.findMany({ select: { id: true, role: true, username: true, reportsToId: true } }),
        prisma.securityGroup.findMany({ select: { id: true, parentId: true, isActive: true, isHelpdeskTeam: true, teamLeadId: true } }),
        prisma.securityGroupMember.findMany({ select: { groupId: true, user: { select: { username: true } } } }),
    ]);
    snapshot = {
        loadedAt: Date.now(),
        roles: new Map(roles.map((r) => [normalizeRole(r.name), toResolved(r)])),
        userRoles: new Map(users.map((u) => [u.id, u.role])),
        everybody: users.map(({ username, role }) => ({ username, role })),
        teammates: teammatesByUser(
            groups,
            members.map((m) => ({ groupId: m.groupId, username: m.user.username })),
        ),
        reports: reportsByManager(users),
        helpdeskTeams: helpdeskTeamsByUser(
            groups,
            members.map((m) => ({ groupId: m.groupId, username: m.user.username })),
            users,
        ),
    };
}

/** Reads the snapshot, or waits for the read that is under way. Never throws: a failed read keeps the old one. */
function read(): Promise<void> {
    loading ??= load()
        .catch((err: Error) => logger.warn({ err: err.message }, 'Could not load roles; keeping the previous snapshot'))
        .finally(() => {
            loading = null;
        });
    return loading;
}

/** The read after the one under way, for everybody who saved something meanwhile. */
let next: Promise<void> | null = null;

/**
 * Re-reads the snapshot now (after a role or a user's role is saved). A read that is under way already may have begun before
 * the save and not know of it: then it is read once more. Never throws.
 */
export async function refresh(): Promise<void> {
    if (!loading) return read();
    next ??= loading.then(() => {
        next = null;
        return read();
    });
    return next;
}

/** Loads the snapshot when it is missing or older than REFRESH_MS. */
export async function ensureFresh(): Promise<void> {
    if (snapshot && Date.now() - snapshot.loadedAt < REFRESH_MS) return;
    await read();
}

/** Whether a snapshot has been loaded (false in unit tests and before the first request). */
export function isLoaded(): boolean {
    return snapshot !== null;
}

/**
 * The role `name` resolves to: the Admin › Roles row with the same `normalizeRole` key; Super Admin always has full
 * access; a name no row matches gets what it gave before Admin › Roles (`legacyRole`) until the snapshot is loaded,
 * and own-records access without the admin panel after.
 */
export function resolveRole(name: string | null | undefined): ResolvedRole {
    const text = (name ?? '').trim();
    const found = snapshot?.roles.get(normalizeRole(text));
    if (found) return found;
    if (!snapshot || isSuperAdminRole(text)) return legacyRole(text);
    return { ...legacyRole(text), adminPanel: false, adminAreas: NO_ADMIN_AREAS.areas, fullAdmin: false, permissions: legacyRole('').permissions, pulse: NO_PULSE };
}

/** The user's current role (the snapshot's), else `fallback` (the role in their session token). */
export function currentRoleOf(userId: number, fallback: string): string {
    return snapshot?.userRoles.get(userId) ?? fallback;
}

/**
 * The usernames a "Group" access level covers for `username`: everyone who shares an active security group with them
 * (and the members of those groups' sub-groups), themselves included. Just `[username]` when they are in no group, so
 * Group then works like Own.
 */
export function teammatesOf(username: string): string[] {
    return snapshot?.teammates.get(username.trim().toLowerCase()) ?? [username];
}

/** Every user with their role; empty before the snapshot loads. */
export function everybody(): readonly { username: string; role: string }[] {
    return snapshot?.everybody ?? [];
}

/** Everyone below `username` in Reports to (direct and indirect reports); empty when nobody reports to them. */
export function reportsOf(username: string): string[] {
    return snapshot?.reports.get(username.trim().toLowerCase()) ?? [];
}

/** The active helpdesk teams `username` is a member of and those they lead (SVC-01); none before the snapshot loads. */
export function helpdeskTeamsOf(username: string): HelpdeskTeamsOfUser {
    return snapshot?.helpdeskTeams.get(username.trim().toLowerCase()) ?? NO_HELPDESK_TEAMS;
}

/**
 * Names of the roles that hold `area` (any admin area when left out), for "notify the admins" queries. Before the
 * snapshot loads: the admin roles of old (full admins).
 */
export function adminRoleNames(area?: AdminAreaKey): string[] {
    if (!snapshot) return [...LEGACY_ADMIN_ROLES];
    return [...snapshot.roles.values()]
        .filter((r) => (area ? holdsAdminArea(adminGrantOf(r), area) : r.adminPanel))
        .map((r) => r.name);
}

/**
 * Test hook: replaces the snapshot (null clears it). A role's `adminAreas` left out or null with `adminPanel` on is a
 * full admin; a list holds only those areas. `pulse` left out: what a new role starts with.
 */
export function setSnapshotForTests(
    roles: { name: string; adminPanel: boolean; permissions: unknown; adminAreas?: string[] | null; exportRowLimit?: number | null; pulse?: PulseRights }[] | null,
    userRoles: [number, string][] = [],
    teammates: [string, string[]][] = [],
    reports: [string, string[]][] = [],
    helpdeskTeams: [string, HelpdeskTeamsOfUser][] = [],
    everybody: { username: string; role: string }[] = [],
): void {
    snapshot = roles
        ? {
              loadedAt: Date.now(),
              roles: new Map(
                  roles.map((r) => [
                      normalizeRole(r.name),
                      toResolved({
                          name: r.name,
                          adminPanel: r.adminPanel,
                          adminAreasJson: r.adminAreas ? JSON.stringify(r.adminAreas) : null,
                          permissionsJson: JSON.stringify(r.permissions),
                          exportRowLimit: r.exportRowLimit ?? null,
                          pulseView: (r.pulse ?? TEAM_PULSE).view,
                          pulseExport: (r.pulse ?? TEAM_PULSE).export,
                          pulseLocation: (r.pulse ?? TEAM_PULSE).location,
                      }),
                  ]),
              ),
              userRoles: new Map(userRoles),
              everybody,
              teammates: new Map(teammates.map(([user, names]) => [user.toLowerCase(), names])),
              reports: new Map(reports.map(([user, names]) => [user.toLowerCase(), names])),
              helpdeskTeams: new Map(helpdeskTeams.map(([user, teams]) => [user.toLowerCase(), teams])),
          }
        : null;
}
