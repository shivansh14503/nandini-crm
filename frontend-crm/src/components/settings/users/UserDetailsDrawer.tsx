'use client';

import React from 'react';
import { Box, Button, Drawer, IconButton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import FolderCopyOutlinedIcon from '@mui/icons-material/FolderCopyOutlined';
import ManageHistoryOutlinedIcon from '@mui/icons-material/ManageHistoryOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { SectionCard } from '@/components/forms/SectionCard';
import { ReadOnlyField } from '@/components/forms/ReadOnlyField';
import { Bone } from '@/components/common/skeletons';
import { UserAvatar } from '@/components/common/UserAvatar';
import { EmptyState, errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { StatusChip } from '@/components/settings/integrations/integrationUi';
import { ActionPill, RecordCell, TimeAgo, displayUser } from '@/components/settings/audit-log/auditLogUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { useUserDetails } from '@/hooks/queries/useUserAdmin';
import type { AuditListItem } from '@/services/auditAdmin.service';
import type { AdminUserDto, UserDetailsDto, UserDetailsRef } from '@/types/userAdmin.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { formatDateTime } from '@/utils/date';
import { fmtCount } from '@/utils/formats';
import { useNow } from '@/hooks/useNow';
import { LastSignIn, RoleAccessBadges, UserStatusChips, isLockedAt, linkWorks, userLabel } from './userAdminUi';

const sectionBodySx = { display: 'flex', flexDirection: 'column', gap: 1.5 } as const;
/** Two columns from tablet up, one on phones; values wrap instead of overflowing. */
const fieldGridSx = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, columnGap: 2, rowGap: 1.75 } as const;
const fullSx = { gridColumn: '1 / -1', minWidth: 0 } as const;
const mutedSx = { color: 'var(--mui-palette-text-muted)' } as const;
const smallSx = { fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' } as const;

/** `12-Oct-2026, 11:15 AM (3 days ago)`. */
function when(iso: string | null | undefined): React.ReactNode {
    if (!iso) return null;
    return (
        <>
            {formatDateTime(iso)}{' '}
            <Box component="span" sx={mutedSx}>
                (<TimeAgo iso={iso} />)
            </Box>
        </>
    );
}

function by(ref: UserDetailsRef | null): string | null {
    if (!ref) return null;
    return ref.username === 'system' ? 'System' : ref.name;
}

function Section({ icon, title, action, children }: { icon: React.ReactNode; title: string; action?: React.ReactNode; children: React.ReactNode }) {
    return (
        <SectionCard noGap icon={icon} label={title} action={action} contentSx={sectionBodySx}>
            {children}
        </SectionCard>
    );
}

/** One headline number (records, sign-ins…) of the summary strip. */
function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
    return (
        <Box
            sx={{
                minWidth: 0,
                p: 1.5,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
            }}
        >
            <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--mui-palette-text-secondary)' }}>
                {label}
            </Typography>
            <Typography sx={{ mt: 0.25, fontSize: '1.05rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{value}</Typography>
            {hint ? <Typography sx={{ ...smallSx, overflowWrap: 'anywhere' }}>{hint}</Typography> : null}
        </Box>
    );
}

/** A compact audit entry: action, what it was about, who (for changes to the user) and when. */
function EntryRow({ item, showActor, names }: { item: AuditListItem; showActor: boolean; names: Map<string, string> }) {
    const recordLike = item.entityType !== 'User' && item.entityId;
    return (
        <Box
            sx={{
                display: 'flex',
                gap: 1,
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                py: 1,
                '& + &': { borderTop: '1px solid var(--mui-palette-border-light)' },
            }}
        >
            <ActionPill action={item.action} label={item.actionLabel} />
            <Box sx={{ flex: '1 1 220px', minWidth: 0, fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                {recordLike ? (
                    <Box sx={{ fontWeight: 600 }}>
                        {item.moduleLabel}: <RecordCell item={item} onOpen={(href) => window.open(href, '_blank', 'noopener')} />
                    </Box>
                ) : null}
                <Box>{item.summary}</Box>
                {showActor ? (
                    <Box sx={smallSx}>
                        by {displayUser(item.changedBy, names)}
                        {item.impersonatedBy ? ` (via ${displayUser(item.impersonatedBy, names)})` : ''}
                    </Box>
                ) : null}
            </Box>
            <Tooltip title={formatDateTime(item.createdAt)}>
                <Typography component="span" sx={{ ...smallSx, whiteSpace: 'nowrap', ml: 'auto' }}>
                    <TimeAgo iso={item.createdAt} />
                </Typography>
            </Tooltip>
        </Box>
    );
}

function inviteText(user: AdminUserDto, now: number): string {
    const link = user.invite;
    if (user.invitePending) {
        if (!link) return 'Invited: no working invite link (use Resend invite)';
        return !linkWorks(link, now)
            ? `Invite emailed ${formatDateTime(link.sentAt)}; the link expired ${formatDateTime(link.expiresAt)}`
            : `Invite emailed ${formatDateTime(link.sentAt)}; works until ${formatDateTime(link.expiresAt)}`;
    }
    if (link && link.purpose === 'reset') {
        return !linkWorks(link, now)
            ? `Password reset link emailed ${formatDateTime(link.sentAt)}; expired ${formatDateTime(link.expiresAt)}`
            : `Password reset link emailed ${formatDateTime(link.sentAt)}; works until ${formatDateTime(link.expiresAt)}`;
    }
    return 'Password set; no link outstanding';
}

function DetailsSkeleton() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true" aria-label="Loading user details">
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25 }}>
                {[0, 1, 2, 3].map((i) => (
                    <Bone key={i} sx={{ height: 72, borderRadius: '10px' }} />
                ))}
            </Box>
            {[0, 1, 2].map((i) => (
                <Bone key={i} sx={{ height: 180, borderRadius: '12px' }} />
            ))}
        </Box>
    );
}

function DetailsBody({ data, roleAdminAreas, roleFullAdmin }: { data: UserDetailsDto; roleAdminAreas?: readonly string[]; roleFullAdmin?: boolean }) {
    const { user: me } = useAuth();
    const { users } = useMasterData();
    const names = React.useMemo(() => {
        const map = new Map<string, string>();
        for (const u of users) map.set(u.username, u.name || u.username);
        return map;
    }, [users]);
    const user = data.user;
    const canOpenAuditLog = hasAdminArea(me, 'monitoring');
    const ooo = user.outOfOffice;
    const now = useNow().getTime();

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {/* Headline numbers */}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25 }}>
                <Stat label="Records owned" value={fmtCount(data.records.total)} hint={`${fmtCount(data.records.open)} open`} />
                <Stat label="Last sign-in" value={<LastSignIn iso={user.lastLoginAt} />} hint={user.lastLoginAt ? formatDateTime(user.lastLoginAt) : undefined} />
                <Stat label="Last active" value={data.lastActivity ? <TimeAgo iso={data.lastActivity.at} /> : 'Never'} hint={data.lastActivity?.label} />
                <Stat
                    label={`Sign-ins (${data.signIns.days} days)`}
                    value={fmtCount(data.signIns.succeeded)}
                    hint={data.signIns.failed > 0 ? `${fmtCount(data.signIns.failed)} failed` : 'No failed attempts'}
                />
            </Box>

            <Section icon={<BadgeOutlinedIcon />} title="Profile">
                <Box sx={fieldGridSx}>
                    <ReadOnlyField label="First Name" value={user.firstName} />
                    <ReadOnlyField label="Last Name" value={user.lastName} />
                    <ReadOnlyField label="Username" value={user.username} copyable />
                    <ReadOnlyField label="Work email" value={user.email} copyable />
                    <ReadOnlyField label="Mobile" value={user.mobile} copyable />
                    <ReadOnlyField label="Office phone" value={user.officePhone} copyable />
                    <ReadOnlyField label="Job title" value={user.jobTitle} />
                    <ReadOnlyField label="Department" value={user.department} />
                </Box>
            </Section>

            <Section icon={<AdminPanelSettingsOutlinedIcon />} title="Access">
                <Box sx={fieldGridSx}>
                    <ReadOnlyField
                        label="Role"
                        clamp={false}
                        value={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                <span>{user.role}</span>
                                <RoleAccessBadges access={user.roleAccess} adminAreas={roleAdminAreas} fullAdmin={roleFullAdmin} />
                            </Box>
                        }
                    />
                    <ReadOnlyField
                        label="Reports to"
                        clamp={false}
                        value={user.reportsTo ? `${user.reportsTo.name}${user.reportsTo.isActive ? '' : ' (inactive)'}` : null}
                    />
                    <ReadOnlyField
                        label={`Direct reports (${data.directReports.length})`}
                        clamp={false}
                        sx={fullSx}
                        value={
                            data.directReports.length ? (
                                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                                    {data.directReports.map((r) => (
                                        <StatusChip key={r.id} tone={r.isActive ? 'brand' : 'neutral'} title={r.isActive ? undefined : 'Inactive'}>
                                            {r.name}
                                            {r.isActive ? '' : ' (inactive)'}
                                        </StatusChip>
                                    ))}
                                </Box>
                            ) : null
                        }
                    />
                    <ReadOnlyField
                        label="Security groups"
                        clamp={false}
                        sx={fullSx}
                        value={
                            user.securityGroups.length ? (
                                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                                    {user.securityGroups.map((g) => (
                                        <StatusChip key={g.id} tone={g.isActive ? 'info' : 'neutral'} title={g.isActive ? undefined : 'Archived group'}>
                                            {g.name}
                                            {g.isActive ? '' : ' (archived)'}
                                        </StatusChip>
                                    ))}
                                </Box>
                            ) : null
                        }
                    />
                    <ReadOnlyField label="Group login" value={user.isGroupUser ? 'Yes: a shared login used by a team' : 'No'} />
                    <ReadOnlyField label="On leave" value={user.onLeave ? 'Yes' : 'No'} />
                    <ReadOnlyField
                        label="Out of office"
                        sx={fullSx}
                        value={ooo ? `${ooo.from} to ${ooo.to}${ooo.message?.trim() ? `: ${ooo.message.trim()}` : ''}` : 'Not set'}
                    />
                </Box>
            </Section>

            <Section icon={<ShieldOutlinedIcon />} title="Account and sign-in">
                <Box sx={fieldGridSx}>
                    <ReadOnlyField label="Status" clamp={false} sx={fullSx} value={<UserStatusChips user={user} />} />
                    <ReadOnlyField
                        label="Added"
                        clamp={false}
                        value={
                            <>
                                {when(user.createdAt)}
                                {data.createdBy ? <Box sx={smallSx}>by {by(data.createdBy)}</Box> : null}
                            </>
                        }
                    />
                    {data.deactivated ? (
                        <ReadOnlyField
                            label="Deactivated"
                            clamp={false}
                            value={
                                <>
                                    {when(data.deactivated.at)}
                                    {data.deactivated.by ? <Box sx={smallSx}>by {by(data.deactivated.by)}</Box> : null}
                                </>
                            }
                        />
                    ) : (
                        <ReadOnlyField label="Deactivated" value="No: active" />
                    )}
                    <ReadOnlyField label="Last sign-in" clamp={false} value={user.lastLoginAt ? when(user.lastLoginAt) : 'Never signed in'} />
                    <ReadOnlyField
                        label="Last activity"
                        clamp={false}
                        value={
                            data.lastActivity ? (
                                <>
                                    {when(data.lastActivity.at)}
                                    <Box sx={smallSx}>{data.lastActivity.label}</Box>
                                </>
                            ) : (
                                'Nothing recorded'
                            )
                        }
                    />
                    <ReadOnlyField label="Invite / password link" clamp={false} sx={fullSx} value={inviteText(user, now)} />
                    <ReadOnlyField label="Password last set" clamp={false} value={user.passwordChangedAt ? when(user.passwordChangedAt) : 'Not set yet'} />
                    <ReadOnlyField
                        label="Signed-in sessions"
                        value={data.activeSessions === null ? 'Can’t be read right now' : fmtCount(data.activeSessions)}
                    />
                    <ReadOnlyField
                        label="Wrong passwords in a row"
                        value={fmtCount(user.failedLoginCount)}
                    />
                    <ReadOnlyField label="Locked until" clamp={false} value={isLockedAt(user, now) ? formatDateTime(user.lockedUntil) : 'Not locked'} />
                </Box>
            </Section>

            <Section icon={<FolderCopyOutlinedIcon />} title="Records owned">
                {data.records.modules.length === 0 ? (
                    <Typography sx={smallSx}>No records.</Typography>
                ) : (
                    <TableContainer sx={{ overflowX: 'auto', border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' }}>
                        <Table size="small" sx={{ minWidth: 300 }}>
                            <TableHead>
                                <TableRow>
                                    {['Module', 'All', 'Open'].map((h, i) => (
                                        <TableCell
                                            key={h}
                                            align={i === 0 ? 'left' : 'right'}
                                            sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--crm-slate-600)', textTransform: 'uppercase', backgroundColor: 'var(--mui-palette-background-subtle)' }}
                                        >
                                            {h}
                                        </TableCell>
                                    ))}
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {data.records.modules.map((m) => (
                                    <TableRow key={m.module}>
                                        <TableCell sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)' }}>
                                            {m.label}
                                            {m.series ? <Box sx={smallSx}>+ {fmtCount(m.series)} repeating series</Box> : null}
                                        </TableCell>
                                        <TableCell align="right" sx={{ fontSize: '0.8rem', fontWeight: 600, color: m.all ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-muted)' }}>
                                            {fmtCount(m.all)}
                                        </TableCell>
                                        <TableCell align="right" sx={{ fontSize: '0.8rem', color: m.open ? 'var(--crm-slate-700)' : 'var(--mui-palette-text-muted)' }}>
                                            {fmtCount(m.open)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                                <TableRow>
                                    <TableCell sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)', borderBottom: 0 }}>Total</TableCell>
                                    <TableCell align="right" sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)', borderBottom: 0 }}>
                                        {fmtCount(data.records.total)}
                                    </TableCell>
                                    <TableCell align="right" sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)', borderBottom: 0 }}>
                                        {fmtCount(data.records.open)}
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </TableContainer>
                )}
                {data.latestTransfer ? (
                    <Typography sx={smallSx}>
                        Latest record transfer: {data.latestTransfer.summary} ({data.latestTransfer.status}, {formatDateTime(data.latestTransfer.createdAt)}, by{' '}
                        {data.latestTransfer.requestedByName || data.latestTransfer.requestedBy})
                    </Typography>
                ) : null}
            </Section>

            <Section icon={<ManageHistoryOutlinedIcon />} title="Changes to this user">
                {data.changesToUser.length === 0 ? (
                    <Typography sx={smallSx}>No changes recorded.</Typography>
                ) : (
                    <Box>
                        {data.changesToUser.map((item) => (
                            <EntryRow key={item.id} item={item} showActor names={names} />
                        ))}
                    </Box>
                )}
            </Section>

            <Section
                icon={<TimelineOutlinedIcon />}
                title="Recent activity"
                action={
                    canOpenAuditLog ? (
                        <Button
                            size="small"
                            component="a"
                            href={`${ROUTES.AUDIT_LOG}?user=${encodeURIComponent(user.username)}`}
                            target="_blank"
                            rel="noopener"
                            endIcon={<OpenInNewRoundedIcon sx={{ fontSize: '16px !important' }} />}
                            sx={{ ...secondaryButtonSx, minHeight: 32 }}
                        >
                            Full log
                        </Button>
                    ) : undefined
                }
            >
                {data.activity.length === 0 ? (
                    <Typography sx={smallSx}>Nothing recorded yet.</Typography>
                ) : (
                    <Box>
                        {data.activity.map((item) => (
                            <EntryRow key={item.id} item={item} showActor={Boolean(item.impersonatedBy)} names={names} />
                        ))}
                    </Box>
                )}
            </Section>
        </Box>
    );
}

/**
 * Admin › Users › Details (CRM-497): everything about one user, read-only, in a right drawer (full width on phones).
 * Open to every admin who sees the Users list, also for users they can't manage.
 */
export function UserDetailsDrawer({
    user,
    open,
    onClose,
    roleAdminAreas,
    roleFullAdmin,
}: {
    /** The row the drawer was opened from (header while the details load). */
    user: AdminUserDto | null;
    open: boolean;
    onClose: () => void;
    roleAdminAreas?: readonly string[];
    roleFullAdmin?: boolean;
}) {
    const details = useUserDetails(open && user ? user.id : null);
    const shown = details.data?.user ?? user;

    return (
        <Drawer
            anchor="right"
            open={open}
            onClose={onClose}
            aria-labelledby="user-details-title"
            slotProps={{
                paper: {
                    sx: {
                        width: { xs: '100%', sm: 640 },
                        maxWidth: '100vw',
                        display: 'flex',
                        flexDirection: 'column',
                        backgroundColor: 'var(--mui-palette-background-default)',
                        backgroundImage: 'none',
                    },
                },
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.25,
                    px: { xs: 2, sm: 2.5 },
                    py: 1.5,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                    flexShrink: 0,
                }}
            >
                {shown ? <UserAvatar name={userLabel(shown)} photoUrl={shown.photoUrl} size={40} /> : null}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography id="user-details-title" component="h2" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {shown ? userLabel(shown) : 'User details'}
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                        {shown ? [shown.username, shown.role, shown.jobTitle].filter(Boolean).join(' · ') : ''}
                    </Typography>
                </Box>
                <Tooltip title="Close">
                    <IconButton
                        aria-label="Close"
                        onClick={onClose}
                        sx={{
                            width: 40,
                            height: 40,
                            borderRadius: '8px',
                            color: 'var(--mui-palette-text-secondary)',
                            transition: 'all 0.15s ease',
                            '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                        }}
                    >
                        <CloseRoundedIcon />
                    </IconButton>
                </Tooltip>
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: { xs: 1.5, sm: 2.5 }, py: { xs: 2, sm: 2.5 } }}>
                {details.data ? (
                    <DetailsBody data={details.data} roleAdminAreas={roleAdminAreas} roleFullAdmin={roleFullAdmin} />
                ) : details.isError ? (
                    <EmptyState title="Couldn’t load the details" description={errorMessage(details.error)} />
                ) : (
                    <DetailsSkeleton />
                )}
            </Box>
        </Drawer>
    );
}
