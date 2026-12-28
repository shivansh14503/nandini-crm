'use client';

import React from 'react';
import { Box, Tooltip } from '@mui/material';
import { StatusChip, type ChipTone } from '@/components/settings/integrations/integrationUi';
import { TimeAgo } from '@/components/settings/audit-log/auditLogUi';
import { useNow } from '@/hooks/useNow';
import { formatDateTime } from '@/utils/date';
export { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ApiClientError } from '@/services/apiClient';
import type { UserEmailIssue } from '@/types/integration.types';
import type { AdminUserDto } from '@/types/userAdmin.types';
import type { RoleAccess } from '@/utils/roleAccess';
import { ALL_ADMIN_AREA_KEYS, adminAreaTitle, adminAreasBadgeLabel, adminAreasShortLabel } from '@/utils/adminRoles';
import { isOutOfOfficeOn } from '@/utils/notificationPreferences';
import { shortDayLabel, useBusinessToday } from '@/utils/userAvailability';

/** Solid red button with white text (Deactivate, Delete user). */
export const dangerButtonSx = {
    ...primaryButtonSx,
    color: '#ffffff',
    // --crm-fill-red-* stays a deep red in both schemes, so white text stays readable (error-dark turns pale in dark mode).
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
} as const;

/** Shared pieces of Admin › Users: role badges, status chips, error helpers. The password checklist is components/common/PasswordRulesChecklist. */

export const EMAIL_ISSUE_CHIP: Record<UserEmailIssue, { tone: ChipTone; label: string; title: string }> = {
    missing: { tone: 'warning', label: 'No email', title: 'No company email: this person can’t connect a calendar until one is set.' },
    duplicate: { tone: 'error', label: 'Duplicate email', title: 'Another active person has the same email. Each person needs their own.' },
    not_company: { tone: 'warning', label: 'Other domain', title: 'Not one of the company email domains.' },
};

/**
 * The admin areas of a role that holds only some: null for a full admin (or when the areas aren't known), else the
 * areas' short names ("Users, Data"), for the role picker's hint. Pure.
 */
export function limitedAdminAreasLabel(adminAreas: readonly string[] | null | undefined, fullAdmin: boolean | undefined): string | null {
    if (fullAdmin !== false || !adminAreas || adminAreas.length === 0) return null;
    if (ALL_ADMIN_AREA_KEYS.every((key) => adminAreas.includes(key))) return null;
    return adminAreasShortLabel(adminAreas);
}

/**
 * "Admin" (full admin: every admin area) or "Admin: Users, Company +3 more" (some areas, SEC-10) and "Sees all" (every
 * record) badges for a role's access; "Custom" for a mix. Without `adminAreas` / `fullAdmin` an admin role shows
 * "Admin". The badges stay inside their container (a role card, a table cell): a some-areas badge names two areas and
 * counts the rest, lists them all in a tooltip (tap opens it on touch screens) and shrinks with an ellipsis when even
 * that is too wide (CRM-647).
 */
export function RoleAccessBadges({
    access,
    adminAreas,
    fullAdmin,
}: {
    access: RoleAccess | null | undefined;
    adminAreas?: readonly string[] | null;
    fullAdmin?: boolean;
}) {
    if (!access || access === 'own-records') return null;
    const someAreas = access === 'admin' && limitedAdminAreasLabel(adminAreas, fullAdmin) !== null ? adminAreas! : null;
    return (
        <Box component="span" sx={{ display: 'inline-flex', gap: 0.5, flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
            {access === 'admin' &&
                (someAreas ? (
                    <Tooltip
                        arrow
                        enterTouchDelay={0}
                        title={`Opens these parts of Admin: ${ALL_ADMIN_AREA_KEYS.filter((k) => someAreas.includes(k)).map(adminAreaTitle).join(', ')}.`}
                    >
                        <Box component="span" sx={{ display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}>
                            <StatusChip tone="brand" truncate>
                                Admin: {adminAreasBadgeLabel(someAreas)}
                            </StatusChip>
                        </Box>
                    </Tooltip>
                ) : (
                    <StatusChip
                        tone="brand"
                        title={fullAdmin === true ? 'Full admin: every part of Admin (users, forms, PDF templates, …), including areas added later.' : 'Opens the admin panel.'}
                    >
                        Admin
                    </StatusChip>
                ))}
            {access === 'all-records' && (
                <StatusChip tone="info" title="Sees and changes every CRM record, not only their own.">
                    Sees all
                </StatusChip>
            )}
            {access === 'custom' && (
                <StatusChip tone="neutral" title="Its own mix of module permissions (Admin › Roles).">
                    Custom
                </StatusChip>
            )}
        </Box>
    );
}

/** What a role gives access to, in a sentence (the role picker's hint); names the admin areas of a limited admin. */
export function roleAccessHint(access: RoleAccess | null | undefined, adminAreas?: readonly string[] | null, fullAdmin?: boolean): string {
    if (!access) return 'Pick a role. Roles and what each may do are set in Admin › Roles.';
    if (access === 'admin') {
        const someAreas = limitedAdminAreasLabel(adminAreas, fullAdmin);
        return someAreas
            ? `Opens these parts of Admin: ${someAreas}. Module permissions as set in Admin › Roles.`
            : 'Opens the whole admin panel. Module permissions as set in Admin › Roles.';
    }
    if (access === 'all-records') return 'Sees and changes every record. No admin panel.';
    if (access === 'own-records') return 'Sees only the records they own or created. No admin panel.';
    return 'Its own module permissions, as set in Admin › Roles. No admin panel.';
}

/** Whether an emailed link still works at `now` (`useNow`): it can run out while the page is open. */
export const linkWorks = (link: NonNullable<AdminUserDto['invite']>, now: number): boolean => !link.expired && !(Date.parse(link.expiresAt) <= now);

/** Whether too many wrong passwords keep the user out at `now`: the lock ends by itself. */
export const isLockedAt = (user: Pick<AdminUserDto, 'lockedUntil'>, now: number): user is { lockedUntil: string } =>
    Boolean(user.lockedUntil) && !(Date.parse(user.lockedUntil!) <= now);

/**
 * Status chips of a user row: Invited (or Invite expired), Locked (too many wrong passwords), Inactive, On leave, Out of office (today), Group, Reset link
 * sent, an email issue. "Active" when none apply.
 */
export function UserStatusChips({ user }: { user: AdminUserDto }) {
    const today = useBusinessToday();
    const now = useNow().getTime();
    const outOfOffice = user.outOfOffice && isOutOfOfficeOn(user.outOfOffice, today) ? user.outOfOffice : null;
    const issue = user.emailIssue && user.isActive && !user.isGroupUser ? EMAIL_ISSUE_CHIP[user.emailIssue] : null;
    const chips: React.ReactNode[] = [];
    const link = user.invite;
    if (user.invitePending && user.isActive) {
        if (link && linkWorks(link, now)) {
            chips.push(
                <StatusChip key="invited" tone="info" title={`Invite emailed ${formatDateTime(link.sentAt)}; the link works until ${formatDateTime(link.expiresAt)}. They can’t sign in until they set a password.`}>
                    Invited
                </StatusChip>,
            );
        } else {
            chips.push(
                <StatusChip
                    key="invited"
                    tone="warning"
                    title={link ? `The invite link expired ${formatDateTime(link.expiresAt)}. Use “Resend invite” in the row menu.` : 'No working invite link. Use “Resend invite” in the row menu.'}
                >
                    {link ? 'Invite expired' : 'Invite not sent'}
                </StatusChip>,
            );
        }
    }
    if (isLockedAt(user, now) && user.isActive) {
        chips.push(
            <StatusChip key="locked" tone="error" title={`Too many wrong passwords: sign-in is refused until ${formatDateTime(user.lockedUntil)}. Use “Unlock account” in the row menu to let them in now.`}>
                Locked
            </StatusChip>,
        );
    }
    if (!user.isActive) {
        chips.push(
            <StatusChip key="inactive" tone="neutral" title="Can’t sign in. Their records are kept.">
                Inactive
            </StatusChip>,
        );
    }
    if (user.onLeave) {
        chips.push(
            <StatusChip key="leave" tone="warning" title="On leave: shown when picked; no morning summary email.">
                On leave
            </StatusChip>,
        );
    }
    if (outOfOffice) {
        chips.push(
            <StatusChip key="ooo" tone="warning" title={outOfOffice.message?.trim() || 'Out of office (set by the user in My Profile).'}>
                Out of office until {shortDayLabel(outOfOffice.to, today)}
            </StatusChip>,
        );
    }
    if (user.isGroupUser) {
        chips.push(
            <StatusChip key="group" tone="neutral" title="A shared login used by a team, not one person.">
                Group
            </StatusChip>,
        );
    }
    if (!user.invitePending && user.isActive && link && linkWorks(link, now) && link.purpose === 'reset') {
        chips.push(
            <StatusChip key="reset" tone="neutral" title={`Password reset link emailed ${formatDateTime(link.sentAt)}; it works until ${formatDateTime(link.expiresAt)}.`}>
                Reset link sent
            </StatusChip>,
        );
    }
    if (issue) {
        chips.push(
            <StatusChip key="email" tone={issue.tone} title={issue.title}>
                {issue.label}
            </StatusChip>,
        );
    }
    if (chips.length === 0) {
        return <StatusChip tone="success">Active</StatusChip>;
    }
    return <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>{chips}</Box>;
}

/** "5 min ago" / "Never". */
export function LastSignIn({ iso }: { iso: string | null }) {
    return iso ? <TimeAgo iso={iso} /> : <>Never</>;
}

/** Field errors of a failed save keyed by their first path segment (`email`, `username`, `reportsToId`). */
export function apiFieldErrors(err: unknown): Record<string, string> {
    if (!(err instanceof ApiClientError)) return {};
    const out: Record<string, string> = {};
    for (const e of err.details?.errors ?? []) {
        const key = e.path?.[0];
        if (key && !out[key]) out[key] = e.message;
    }
    return out;
}

export const apiErrorCode = (err: unknown): string | undefined => (err instanceof ApiClientError ? err.details?.code : undefined);

/** "Asha Kulkarni" when the user has a name, else the username. */
export const userLabel = (user: Pick<AdminUserDto, 'fullName' | 'username'>) => user.fullName?.trim() || user.username;
