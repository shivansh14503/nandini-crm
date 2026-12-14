import { prisma } from '../../config/prisma.js';
import { sessionService } from '../auth/session.service.js';
import { auditAdminService } from '../audit/auditAdmin.service.js';
import type { AuditListItem } from '../audit/auditAdmin.present.js';
import { leaverService } from '../mass-actions/leaver.service.js';
import type { MassActionDto } from '../mass-actions/massAction.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { AdminUserDto } from './userAdmin.dto.js';
import { userAdminService } from './userAdmin.service.js';

/**
 * GET /api/admin/users/:id/details (CRM-497): everything Admin › Users › Details shows about one user, read-only. Open
 * to every admin with the Users area, also for users they can't manage (Super Admins, roles holding areas they don't).
 */

/** Days the sign-in counts look back. */
export const SIGN_IN_WINDOW_DAYS = 30;
/** Entries per audit list (changes to the user, and what they did). */
export const DETAILS_AUDIT_LIMIT = 15;

export interface UserRefDto {
    username: string;
    /** The full name, or the username when the user is gone or has none. */
    name: string;
    /** The user's id; null when no user has that username any more (or it's `system`). */
    id: number | null;
}

export interface UserDetailsModuleCount {
    module: string;
    /** `Leads`, `Opportunities`. */
    label: string;
    all: number;
    open: number;
    /** Activities only: repeating series they own. */
    series?: number;
}

export interface UserDetailsDto {
    user: AdminUserDto;
    createdBy: UserRefDto | null;
    /** Who deactivated them and when; null while active (or when no audit entry says). */
    deactivated: { at: string; by: UserRefDto | null } | null;
    /** Their newest audit entry (anything they did, sign-ins included); null when none. */
    lastActivity: { at: string; label: string } | null;
    signIns: { days: number; succeeded: number; failed: number };
    /** Signed-in sessions now; null when sessions can't be read (no Redis). */
    activeSessions: number | null;
    /** People who report to them (active first, then by name). */
    directReports: { id: number; name: string; isActive: boolean }[];
    /** Records they own, per module. */
    records: { total: number; open: number; modules: UserDetailsModuleCount[] };
    latestTransfer: MassActionDto | null;
    /** Newest first. */
    changesToUser: AuditListItem[];
    /** What they did, newest first. */
    activity: AuditListItem[];
}

const nameOf = (row: { fullName: string | null; username: string }) => row.fullName?.trim() || row.username;

/** `Updated · Leads`, `Signed in`. Pure. */
export function activityLabel(item: Pick<AuditListItem, 'actionLabel' | 'moduleLabel' | 'entityLabel'>): string {
    return [item.actionLabel, item.entityLabel || item.moduleLabel].filter(Boolean).join(' · ');
}

/** Per-module counts and their totals (a repeating series counts as one open record). Pure. */
export function recordSummary(modules: readonly UserDetailsModuleCount[]): UserDetailsDto['records'] {
    let total = 0;
    let open = 0;
    for (const m of modules) {
        total += m.all + (m.series ?? 0);
        open += m.open + (m.series ?? 0);
    }
    return { total, open, modules: modules.map(({ module, label, all, open: o, series }) => ({ module, label, all, open: o, ...(series !== undefined ? { series } : {}) })) };
}

async function userRefs(usernames: (string | null | undefined)[]): Promise<Map<string, UserRefDto>> {
    const wanted = [...new Set(usernames.filter((u): u is string => !!u))];
    const rows = wanted.length ? await prisma.user.findMany({ where: { username: { in: wanted } }, select: { id: true, username: true, fullName: true } }) : [];
    const byKey = new Map(rows.map((r) => [r.username.toLowerCase(), r]));
    return new Map(
        wanted.map((username) => {
            const row = byKey.get(username.toLowerCase());
            return [username, row ? { username, name: nameOf(row), id: row.id } : { username, name: username, id: null }];
        }),
    );
}

export async function userDetails(actor: AuthUser, id: number): Promise<UserDetailsDto> {
    const user = await userAdminService.get(id);
    const since = new Date(Date.now() - SIGN_IN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const [records, changes, activity, statusEntry, succeeded, failed, sessions, reports] = await Promise.all([
        leaverService.records(actor, id),
        auditAdminService.list({ entityType: 'User', entityId: String(id), limit: DETAILS_AUDIT_LIMIT }),
        auditAdminService.list({ user: user.username, limit: DETAILS_AUDIT_LIMIT }),
        user.isActive
            ? null
            : prisma.auditLog.findFirst({
                  where: { entityType: 'User', entityId: String(id), action: 'STATUS_CHANGE' },
                  orderBy: { id: 'desc' },
                  select: { changedBy: true, createdAt: true },
              }),
        prisma.auditLog.count({ where: { changedBy: user.username, action: 'LOGIN', createdAt: { gte: since } } }),
        prisma.auditLog.count({ where: { changedBy: user.username, action: 'LOGIN_FAILED', createdAt: { gte: since } } }),
        sessionService.list(id),
        prisma.user.findMany({ where: { reportsToId: id }, select: { id: true, username: true, fullName: true, isActive: true } }),
    ]);
    const refs = await userRefs([user.createdBy, statusEntry?.changedBy]);
    const deactivatedAt = user.deactivatedAt ?? statusEntry?.createdAt.toISOString() ?? null;
    const newest = activity.items[0];
    return {
        user,
        createdBy: user.createdBy ? (refs.get(user.createdBy) ?? null) : null,
        deactivated: !user.isActive && deactivatedAt ? { at: deactivatedAt, by: statusEntry ? (refs.get(statusEntry.changedBy) ?? null) : null } : null,
        lastActivity: newest ? { at: newest.createdAt, label: activityLabel(newest) } : null,
        signIns: { days: SIGN_IN_WINDOW_DAYS, succeeded, failed },
        activeSessions: sessions ? sessions.length : null,
        directReports: reports
            .map((r) => ({ id: r.id, name: nameOf(r), isActive: r.isActive }))
            .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
        records: recordSummary(records.modules),
        latestTransfer: records.latestTransfer,
        changesToUser: changes.items,
        activity: activity.items,
    };
}
