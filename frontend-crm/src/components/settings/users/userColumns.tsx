'use client';

import React from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import type { DataTableColumn } from '@/components/common/DataTable/types';
import { StatusChip } from '@/components/settings/integrations/integrationUi';
import { UserAvatar } from '@/components/common/UserAvatar';
import { formatDateTime } from '@/utils/date';
import { formatPhoneDisplay } from '@/utils/phone';
import { formatDayRange } from '@/utils/userAvailability';
import type { AdminRoleOption, AdminUserDto } from '@/types/userAdmin.types';
import { RoleAccessBadges, UserStatusChips, lastSignInText, userLabel } from './userAdminUi';

/** Modify Columns choices for Admin › Users, saved per browser like every other list. */
export const USERS_TABLE_ID = 'admin_users';

export const mutedSx = { color: 'var(--mui-palette-text-muted)' } as const;
const dash = <Box component="span" sx={mutedSx}>—</Box>;

const nameButtonSx = {
    p: 0,
    border: 0,
    background: 'none',
    font: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
    fontWeight: 600,
    color: 'var(--crm-text-blue-700)',
    overflowWrap: 'anywhere',
    '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' },
    '&:focus-visible': { outline: 'none', borderRadius: '4px', boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
} as const;

/** The user's name (opens Edit, unless `lockedReason` says why this admin may not manage them), with avatar and username. */
export function UserIdentity({ user, onOpen, lockedReason }: { user: AdminUserDto; onOpen: () => void; lockedReason?: string | null }) {
    const name = userLabel(user);
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
            <UserAvatar name={name} photoUrl={user.photoUrl} size={34} sx={user.isActive ? undefined : { filter: 'grayscale(1)', opacity: 0.7 }} />
            <Box sx={{ minWidth: 0 }}>
                {lockedReason ? (
                    <Tooltip title={lockedReason} arrow>
                        <Typography component="span" tabIndex={0} sx={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                            {name}
                        </Typography>
                    </Tooltip>
                ) : (
                    <Box component="button" type="button" onClick={onOpen} sx={nameButtonSx}>
                        {name}
                    </Box>
                )}
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{user.username}</Typography>
            </Box>
        </Box>
    );
}

/** "Asha Kulkarni" (the manager), marked when they are no longer active. */
export function ReportsTo({ user }: { user: AdminUserDto }) {
    if (!user.reportsTo) return dash;
    const inactive = !user.reportsTo.isActive;
    return (
        <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
            {user.reportsTo.name}
            {inactive && (
                <Box component="span" sx={{ ml: 0.5, fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                    (inactive)
                </Box>
            )}
        </Box>
    );
}

const text = (value: string | null | undefined) => (value?.trim() ? <Box component="span" sx={{ overflowWrap: 'anywhere' }}>{value}</Box> : dash);
const yesNo = (value: boolean) => (value ? 'Yes' : 'No');
const dateTime = (iso: string | null) => (iso ? <Box component="span" sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(iso)}</Box> : dash);
const phone = (value: string | null) => (value ? <Box component="span" sx={{ whiteSpace: 'nowrap' }}>{formatPhoneDisplay(value) || value}</Box> : dash);

export interface UserColumnContext {
    onOpen: (user: AdminUserDto) => void;
    lockReasonOf: (user: AdminUserDto) => string | null;
    roleOfUser: (user: AdminUserDto) => AdminRoleOption | undefined;
}

// Column manager headings, in the user form's section order (Profile, Access, Flags, Security groups), then the
// record's own dates.
const PROFILE = 'Profile';
const ACCESS = 'Access';
const FLAGS = 'Flags';
const GROUPS = 'Security groups';
const RECORD = 'Sign-in & record';

/**
 * Every field of the Add / Edit user form as a column, plus the user record's status and dates. The columns the
 * list always had stay shown by default; the rest are added from Modify Columns.
 */
export function buildUserColumns({ onOpen, lockReasonOf, roleOfUser }: UserColumnContext): DataTableColumn<AdminUserDto>[] {
    let order = 0;
    const col = (group: string, column: Omit<DataTableColumn<AdminUserDto>, 'group' | 'groupOrder'>): DataTableColumn<AdminUserDto> => ({
        ...column,
        group,
        groupOrder: order++,
    });
    return [
        col(PROFILE, {
            id: 'user',
            label: 'User',
            locked: true,
            minWidth: 200,
            width: 260,
            render: (u) => <UserIdentity user={u} onOpen={() => onOpen(u)} lockedReason={lockReasonOf(u)} />,
        }),
        col(PROFILE, { id: 'firstName', label: 'First Name', defaultHidden: true, width: 160, render: (u) => text(u.firstName) }),
        col(PROFILE, { id: 'lastName', label: 'Last Name', defaultHidden: true, width: 160, render: (u) => text(u.lastName) }),
        col(PROFILE, { id: 'username', label: 'Username', defaultHidden: true, width: 160, render: (u) => text(u.username) }),
        col(PROFILE, { id: 'email', label: 'Work email', defaultHidden: true, width: 220, render: (u) => text(u.email) }),
        col(PROFILE, { id: 'jobTitle', label: 'Job title', width: 180, render: (u) => text(u.jobTitle) }),
        col(PROFILE, { id: 'department', label: 'Department', width: 160, render: (u) => text(u.department) }),
        col(PROFILE, { id: 'mobile', label: 'Mobile', defaultHidden: true, width: 160, render: (u) => phone(u.mobile) }),
        col(PROFILE, { id: 'officePhone', label: 'Office Phone', defaultHidden: true, width: 160, render: (u) => phone(u.officePhone) }),
        col(ACCESS, {
            id: 'role',
            label: 'Role',
            width: 200,
            render: (u) => (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.4, alignItems: 'flex-start' }}>
                    <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
                        {u.role}
                    </Box>
                    <RoleAccessBadges access={u.roleAccess} adminAreas={roleOfUser(u)?.adminAreas} fullAdmin={roleOfUser(u)?.fullAdmin} />
                </Box>
            ),
        }),
        col(ACCESS, { id: 'reportsTo', label: 'Reports to', width: 180, render: (u) => <ReportsTo user={u} /> }),
        col(ACCESS, {
            id: 'directReports',
            label: 'Direct reports',
            defaultHidden: true,
            width: 120,
            align: 'right',
            render: (u) => (u.directReportsCount > 0 ? u.directReportsCount : dash),
        }),
        col(FLAGS, { id: 'isGroupUser', label: 'Group user', defaultHidden: true, width: 110, render: (u) => yesNo(u.isGroupUser) }),
        col(FLAGS, { id: 'onLeave', label: 'On leave', defaultHidden: true, width: 110, render: (u) => yesNo(u.onLeave) }),
        col(FLAGS, {
            id: 'outOfOffice',
            label: 'Out of office',
            defaultHidden: true,
            width: 200,
            render: (u) =>
                u.outOfOffice ? (
                    <Box component="span" title={u.outOfOffice.message?.trim() || undefined} sx={{ overflowWrap: 'anywhere' }}>
                        {formatDayRange(u.outOfOffice.from, u.outOfOffice.to)}
                    </Box>
                ) : (
                    dash
                ),
        }),
        col(GROUPS, {
            id: 'securityGroups',
            label: 'Security groups',
            defaultHidden: true,
            width: 220,
            render: (u) =>
                u.securityGroups.length === 0 ? (
                    dash
                ) : (
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                        {u.securityGroups.map((g) => (
                            <StatusChip key={g.id} tone="neutral" title={g.isActive ? undefined : 'Archived: kept on the user, grants nothing.'}>
                                {g.isActive ? g.name : `${g.name} (archived)`}
                            </StatusChip>
                        ))}
                    </Box>
                ),
        }),
        col(RECORD, { id: 'status', label: 'Status', width: 220, render: (u) => <UserStatusChips user={u} /> }),
        col(RECORD, {
            id: 'lastLoginAt',
            label: 'Last sign-in',
            width: 130,
            render: (u) => (
                <Box component="span" title={u.lastLoginAt ? formatDateTime(u.lastLoginAt) : undefined} sx={{ whiteSpace: 'nowrap', ...(u.lastLoginAt ? {} : mutedSx) }}>
                    {lastSignInText(u.lastLoginAt)}
                </Box>
            ),
        }),
        col(RECORD, { id: 'passwordChangedAt', label: 'Password changed', defaultHidden: true, width: 170, render: (u) => dateTime(u.passwordChangedAt) }),
        col(RECORD, { id: 'createdAt', label: 'Created', defaultHidden: true, width: 170, render: (u) => dateTime(u.createdAt) }),
        col(RECORD, { id: 'createdBy', label: 'Created by', defaultHidden: true, width: 150, render: (u) => text(u.createdBy) }),
        col(RECORD, { id: 'deactivatedAt', label: 'Deactivated', defaultHidden: true, width: 170, render: (u) => dateTime(u.deactivatedAt) }),
    ];
}
