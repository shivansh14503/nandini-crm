/**
 * Assignment rules (admin plan SEC-07, Admin › Assignment rules): who a person may assign records to, and whether user
 * pickers list only the people in their security groups. Pure and dependency-free; assignmentPolicy.ts is the company
 * setting and the per-person scope.
 */

/** Who a person may pick as a record's Assigned To (besides themselves, always allowed). */
export const ASSIGN_TO_OPTIONS = ['anyone', 'myGroups', 'myReports'] as const;
export type AssignTo = (typeof ASSIGN_TO_OPTIONS)[number];

export const ASSIGN_TO_LABELS: Readonly<Record<AssignTo, string>> = {
    anyone: 'Anyone',
    myGroups: 'People in their security groups',
    myReports: 'The people who report to them',
};

/** The company setting `security.assignmentRules`. */
export interface AssignmentPolicy {
    assignTo: AssignTo;
    /** User pickers (Assigned To, filters, attendees, calendars) list only people in the same security groups. */
    pickersMyGroupsOnly: boolean;
}

/** Before an admin saves rules: what the CRM always did (anyone, every user listed). */
export const DEFAULT_ASSIGNMENT_POLICY: Readonly<AssignmentPolicy> = Object.freeze({ assignTo: 'anyone', pickersMyGroupsOnly: false });

/** What one person may do, as lowercased usernames; null = no limit. Always includes the person themselves. */
export interface AssignScope {
    assignTo: AssignTo;
    /** Who they may assign records to. */
    assign: ReadonlySet<string> | null;
    /** Who user pickers list for them. */
    listed: ReadonlySet<string> | null;
}

export const UNRESTRICTED_SCOPE: AssignScope = Object.freeze({ assignTo: 'anyone', assign: null, listed: null });

const key = (username: string) => username.trim().toLowerCase();

const setOf = (self: string, others: readonly string[]) => new Set([key(self), ...others.map(key)]);

/**
 * The scope of a person under `policy`. Admins (`isAdmin`: roles holding the Users and security admin area, SEC-10)
 * are never limited. `teammates`: everyone
 * sharing an active security group with them, sub-groups included (roleRegistry `teammatesOf`); `reports`: everyone
 * below them in Reports to, at any depth.
 */
export function scopeFor(
    person: { username: string; isAdmin: boolean; teammates: readonly string[]; reports: readonly string[] },
    policy: AssignmentPolicy,
): AssignScope {
    if (person.isAdmin) return UNRESTRICTED_SCOPE;
    const assign =
        policy.assignTo === 'myGroups' ? setOf(person.username, person.teammates) : policy.assignTo === 'myReports' ? setOf(person.username, person.reports) : null;
    const listed = policy.pickersMyGroupsOnly ? setOf(person.username, person.teammates) : null;
    return { assignTo: policy.assignTo, assign, listed };
}

/** Whether the scope allows `username` as an assignee. */
export const mayAssign = (scope: AssignScope, username: string): boolean => scope.assign === null || scope.assign.has(key(username));

/** Whether user pickers list `username`. */
export const isListed = (scope: AssignScope, username: string): boolean => scope.listed === null || scope.listed.has(key(username));

/** The message when an assignee is outside the rules. */
export function assigneeNotAllowedMessage(assignTo: AssignTo): string {
    if (assignTo === 'myGroups') return 'You can assign records only to yourself and people in your security groups.';
    if (assignTo === 'myReports') return 'You can assign records only to yourself and the people who report to you.';
    return 'You can’t assign records to this person.';
}

/** Reports to may not be deeper than this (user-admin MAX_MANAGER_DEPTH); also a guard against a cycle in old data. */
const MAX_DEPTH = 50;

/**
 * Lowercased username → everyone below them in Reports to (direct and indirect, usernames as stored). People with no
 * reports are absent. Pure.
 */
export function reportsByManager(users: readonly { id: number; username: string; reportsToId: number | null }[]): Map<string, string[]> {
    const children = new Map<number, number[]>();
    for (const u of users) {
        if (u.reportsToId === null || u.reportsToId === u.id) continue;
        children.set(u.reportsToId, [...(children.get(u.reportsToId) ?? []), u.id]);
    }
    const byId = new Map(users.map((u) => [u.id, u]));
    const out = new Map<string, string[]>();
    for (const manager of users) {
        if (!children.has(manager.id)) continue;
        const seen = new Set<number>([manager.id]);
        const below: string[] = [];
        let level = children.get(manager.id) ?? [];
        for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
            const next: number[] = [];
            for (const id of level) {
                if (seen.has(id)) continue;
                seen.add(id);
                const user = byId.get(id);
                if (user) below.push(user.username);
                next.push(...(children.get(id) ?? []));
            }
            level = next;
        }
        if (below.length) out.set(key(manager.username), below);
    }
    return out;
}
