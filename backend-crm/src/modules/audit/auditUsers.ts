import { displayTime } from './audit.format.js';
import { actionLabel, moduleLabel } from './auditAdmin.present.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { outOfOfficeOf, type OutOfOfficeColumns, type OutOfOfficeDto } from '../preferences/preferences.dto.js';

/**
 * Admin › Audit Log › Users: one row per person who can appear in the log, with what they did in the chosen range
 * and when they were last active. Pure (unit tested in auditUsers.test.ts); the service reads the rows.
 */

/** The `Users` columns the tab shows. */
export interface DirectoryUser {
    username: string;
    fullName: string;
    role: string;
    department: string | null;
    email: string | null;
    isActive: boolean;
    isGroupUser: boolean;
    onLeave: boolean;
    lastLoginAt: Date | null;
    /** Only the profile photo's id (never the bytes); absent or null when the user has none. */
    photo?: { id: string } | null;
    /** The out-of-office columns of their UserPreference (`OUT_OF_OFFICE_SELECT`); absent or null when never saved. */
    preference?: OutOfOfficeColumns | null;
}

/** Entries of one user and category in the range. */
export interface UserRangeRow {
    changedBy: string;
    category: string;
    count: number;
    signIns: number;
    failedSignIns: number;
}

/** A user's newest entry, any time. */
export interface UserLastRow {
    username: string;
    lastAt: Date | null;
    action: string | null;
    module: string | null;
}

/**
 * `active` / `inactive`: a CRM user. `system`: the background jobs. `unknown`: entries under a username that isn't in
 * the user list any more.
 */
export type AuditUserStatus = 'active' | 'inactive' | 'system' | 'unknown';

export interface AuditUserActivity {
    username: string;
    name: string;
    role: string | null;
    department: string | null;
    email: string | null;
    status: AuditUserStatus;
    onLeave: boolean;
    /** Their out-of-office as Admin › Users shows it: null when unset or ended (and for `system` / `unknown`). */
    outOfOffice: OutOfOfficeDto | null;
    isGroupUser: boolean;
    /** `/api/user-photos/<id>`; null when the user has no photo (and for `system` / `unknown`). */
    photoUrl: string | null;
    lastLoginAt: string | null;
    /** In the business timezone. */
    lastLogin: string | null;
    lastActivityAt: string | null;
    lastActivity: string | null;
    /** What the newest entry was, e.g. `Updated · Leads`. */
    lastActivityLabel: string | null;
    /** Entries in the range, in total and per category. */
    total: number;
    data: number;
    config: number;
    security: number;
    signIns: number;
    failedSignIns: number;
}

export const SYSTEM_USER = 'system';
/** The actor of every change a workflow rule makes (AUT-01, modules/workflows). */
export const WORKFLOW_USER = 'workflow';
/** The actor of what the approvals engine does by itself (AUT-03, modules/approvals): a request it cancels or passes with nobody to ask. */
export const APPROVAL_USER = 'approval';
/** The actor of the changes an SLA breach makes to a ticket (AUT-04, modules/sla): reassigned, priority raised. */
export const SLA_USER = 'sla';
/** The actor of the tickets email to ticket opens and the replies it adds (SVC-02, modules/email-to-ticket). */
export const EMAIL_TICKET_USER = 'email-to-ticket';

/** The CRM's own actors, listed once they have entries. */
const BACKGROUND_ACTORS = [
    { username: SYSTEM_USER, name: 'System', role: 'Background jobs' },
    { username: WORKFLOW_USER, name: 'Workflows', role: 'Workflow rules' },
    { username: APPROVAL_USER, name: 'Approvals', role: 'Approval processes' },
    { username: SLA_USER, name: 'SLA policies', role: 'SLA escalation' },
    { username: EMAIL_TICKET_USER, name: 'Email to ticket', role: 'Support mailboxes' },
] as const;
export const BACKGROUND_KEYS: ReadonlySet<string> = new Set(BACKGROUND_ACTORS.map((a) => a.username));

const key = (username: string) => username.toLowerCase();

/** Every username whose newest entry is looked up: the user list, the background jobs and anyone else active in the range. */
export function activityUsernames(directory: DirectoryUser[], rangeRows: UserRangeRow[]): string[] {
    const names = new Map<string, string>();
    for (const user of directory) names.set(key(user.username), user.username);
    for (const actor of BACKGROUND_ACTORS) names.set(actor.username, actor.username);
    for (const row of rangeRows) if (!names.has(key(row.changedBy))) names.set(key(row.changedBy), row.changedBy);
    return [...names.values()];
}

/**
 * One row per user: everyone in the user list (group accounts only when they did something), the background jobs
 * once they have entries, and usernames with entries in the range that aren't users any more. Most active first,
 * then the most recently active, then by name. `today`: the business day (`YYYY-MM-DD`) an ended out-of-office is
 * dropped by.
 */
export function buildUserActivity(
    directory: DirectoryUser[],
    rangeRows: UserRangeRow[],
    lastRows: UserLastRow[],
    today: string,
    format: (date: Date) => string = displayTime,
): AuditUserActivity[] {
    const counts = new Map<string, Pick<AuditUserActivity, 'total' | 'data' | 'config' | 'security' | 'signIns' | 'failedSignIns'>>();
    const rangeNames = new Map<string, string>();
    for (const row of rangeRows) {
        const k = key(row.changedBy);
        rangeNames.set(k, rangeNames.get(k) ?? row.changedBy);
        const c = counts.get(k) ?? { total: 0, data: 0, config: 0, security: 0, signIns: 0, failedSignIns: 0 };
        const n = Number(row.count);
        c.total += n;
        if (row.category === 'DATA') c.data += n;
        else if (row.category === 'CONFIG') c.config += n;
        else if (row.category === 'SECURITY') c.security += n;
        c.signIns += Number(row.signIns);
        c.failedSignIns += Number(row.failedSignIns);
        counts.set(k, c);
    }
    const last = new Map(lastRows.map((row) => [key(row.username), row]));

    const result: AuditUserActivity[] = [];
    const seen = new Set<string>();
    const add = (base: Omit<AuditUserActivity, 'lastActivityAt' | 'lastActivity' | 'lastActivityLabel' | 'total' | 'data' | 'config' | 'security' | 'signIns' | 'failedSignIns'>) => {
        const k = key(base.username);
        seen.add(k);
        const newest = last.get(k);
        const lastAt = newest?.lastAt ?? null;
        result.push({
            ...base,
            lastActivityAt: lastAt ? lastAt.toISOString() : null,
            lastActivity: lastAt ? format(lastAt) : null,
            lastActivityLabel: lastAt && newest?.action ? [actionLabel(newest.action), newest.module ? moduleLabel(newest.module) : null].filter(Boolean).join(' · ') : null,
            ...(counts.get(k) ?? { total: 0, data: 0, config: 0, security: 0, signIns: 0, failedSignIns: 0 }),
        });
    };

    for (const user of directory) {
        const k = key(user.username);
        if (BACKGROUND_KEYS.has(k) || seen.has(k)) continue;
        if (user.isGroupUser && !counts.has(k) && !last.get(k)?.lastAt) continue;
        add({
            username: user.username,
            name: user.fullName.trim() || user.username,
            role: user.role || null,
            department: user.department,
            email: user.email,
            status: user.isActive ? 'active' : 'inactive',
            onLeave: user.onLeave,
            outOfOffice: outOfOfficeOf(user.preference, today),
            isGroupUser: user.isGroupUser,
            photoUrl: photoUrlOf(user.photo?.id),
            lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
            lastLogin: user.lastLoginAt ? format(user.lastLoginAt) : null,
        });
    }
    for (const actor of BACKGROUND_ACTORS) {
        if (!counts.has(actor.username) && !last.get(actor.username)?.lastAt) continue;
        add({ ...actor, department: null, email: null, status: 'system', onLeave: false, outOfOffice: null, isGroupUser: false, photoUrl: null, lastLoginAt: null, lastLogin: null });
    }
    for (const [k, username] of rangeNames) {
        if (seen.has(k)) continue;
        add({ username, name: username, role: null, department: null, email: null, status: 'unknown', onLeave: false, outOfOffice: null, isGroupUser: false, photoUrl: null, lastLoginAt: null, lastLogin: null });
    }

    return result.sort(
        (a, b) => b.total - a.total || (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '') || a.name.localeCompare(b.name),
    );
}
