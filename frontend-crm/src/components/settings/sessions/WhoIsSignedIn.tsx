'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, InputAdornment, Skeleton, TextField, Tooltip, Typography } from '@mui/material';
import ComputerRoundedIcon from '@mui/icons-material/ComputerRounded';
import SmartphoneRoundedIcon from '@mui/icons-material/SmartphoneRounded';
import TabletMacRoundedIcon from '@mui/icons-material/TabletMacRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { UserAvatar } from '@/components/common/UserAvatar';
import { useAuth } from '@/context/AuthContext';
import { relativeInSentence } from '@/components/profile/profileUi';
import { Badge, ConfirmDeleteDialog, errorMessage, inputSx, panelHeaderSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAdminRevokeAllSessions, useAdminRevokeSession, useAdminSessions } from '@/hooks/queries/useSessionsAdmin';
import { useAdminUsersMeta } from '@/hooks/queries/useUserAdmin';
import type { AdminSessionDto } from '@/types/sessionsAdmin.types';
import { formatDateTime } from '@/utils/date';
import { adminGrantOf, mayManageRoleAreas } from '@/utils/adminRoles';
import { isSuperAdminRole, normalizeRole } from '@/utils/roleAccess';

type Notify = (message: string, severity?: 'success' | 'error') => void;

interface Person {
    userId: number;
    name: string;
    username: string | null;
    role: string | null;
    photoUrl: string | null;
    sessions: AdminSessionDto[];
    lastActive: string | null;
}

/** Sessions grouped by person, most recently active person first (the API sorts sessions that way). Pure. */
export function groupByPerson(sessions: readonly AdminSessionDto[]): Person[] {
    const people = new Map<number, Person>();
    for (const s of sessions) {
        const person = people.get(s.userId) ?? {
            userId: s.userId,
            name: s.name ?? `User #${s.userId} (removed)`,
            username: s.username,
            role: s.role,
            photoUrl: s.photoUrl ?? null,
            sessions: [],
            lastActive: null,
        };
        person.sessions.push(s);
        const active = s.lastSeenAt ?? s.createdAt;
        if (active && (!person.lastActive || active > person.lastActive)) person.lastActive = active;
        people.set(s.userId, person);
    }
    return [...people.values()];
}

const matches = (person: Person, query: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [person.name, person.username, person.role, ...person.sessions.flatMap((s) => [s.ip, s.device, s.impersonatedBy])].some((v) => v?.toLowerCase().includes(q));
};

function DeviceIcon({ device }: { device: string }) {
    const sx = { fontSize: 18 };
    if (/iPad/i.test(device)) return <TabletMacRoundedIcon sx={sx} />;
    if (/(Android|iOS)/i.test(device)) return <SmartphoneRoundedIcon sx={sx} />;
    return <ComputerRoundedIcon sx={sx} />;
}

const signOutButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.78rem',
    borderRadius: '8px',
    minHeight: 36,
    whiteSpace: 'nowrap',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

const metaSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

function when(iso: string | null, prefix: string): React.ReactNode {
    if (!iso) return null;
    return (
        <Tooltip title={formatDateTime(iso)} arrow>
            <span>
                {prefix} {relativeInSentence(iso)}
            </span>
        </Tooltip>
    );
}

function SessionLine({ session, busy, locked, onSignOut }: { session: AdminSessionDto; busy: boolean; locked: boolean; onSignOut: (s: AdminSessionDto) => void }) {
    const parts = [
        session.ip ? `IP ${session.ip}` : null,
        session.idleMinutes > 0 ? `ends after ${session.idleMinutes} min idle` : null,
    ].filter(Boolean);
    return (
        <Box component="li" sx={{ display: 'flex', alignItems: { xs: 'flex-start', sm: 'center' }, gap: 1.25, py: 1.25, flexWrap: { xs: 'wrap', sm: 'nowrap' }, '& + &': { borderTop: '1px solid var(--mui-palette-border-light)' } }}>
            <Box aria-hidden sx={{ width: 32, height: 32, borderRadius: '8px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)', color: 'var(--mui-palette-text-secondary)' }}>
                <DeviceIcon device={session.device} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.83rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{session.device}</Typography>
                    {session.current && <Badge tone="custom">Your session</Badge>}
                </Box>
                {session.impersonatedBy && (
                    <Typography sx={{ ...metaSx, fontWeight: 600, color: 'var(--crm-amber-700)' }}>
                        {session.impersonatedBy} as {session.name ?? session.username ?? 'this person'} (Sign in as)
                    </Typography>
                )}
                <Typography component="div" sx={metaSx}>
                    {when(session.lastSeenAt, 'Active')}
                    {session.lastSeenAt && session.createdAt ? ' · ' : null}
                    {when(session.createdAt, 'signed in')}
                    {parts.length ? ` · ${parts.join(' · ')}` : null}
                </Typography>
            </Box>
            {!session.current && !locked && (
                <Button
                    variant="outlined"
                    startIcon={<LogoutRoundedIcon sx={{ fontSize: '16px !important' }} />}
                    disabled={busy}
                    onClick={() => onSignOut(session)}
                    aria-label={`Sign out ${session.name ?? 'this person'} on ${session.device}`}
                    sx={{ ...signOutButtonSx, flex: { xs: '1 1 100%', sm: 'none' } }}
                >
                    Sign out
                </Button>
            )}
        </Box>
    );
}

/**
 * Admin › Sessions › Who's signed in (SEC-02): everyone with a live session, their devices, IP addresses and last
 * activity, with Sign out per session or for the whole person. Refreshes every 30 seconds.
 */
export function WhoIsSignedIn({ notify }: { notify: Notify }) {
    const query = useAdminSessions();
    const revokeOne = useAdminRevokeSession();
    const revokeAll = useAdminRevokeAllSessions();
    const { user: me } = useAuth();
    // The roles' admin areas, to lock sign-outs the server refuses (ADMIN_AREA_NOT_HELD), as Admin › Users does.
    const meta = useAdminUsersMeta();
    const [search, setSearch] = useState('');
    const [confirm, setConfirm] = useState<{ kind: 'one'; session: AdminSessionDto } | { kind: 'all'; person: Person } | null>(null);

    const people = useMemo(() => groupByPerson(query.data?.sessions ?? []), [query.data]);
    const shown = people.filter((p) => matches(p, search));
    const busy = revokeOne.isPending || revokeAll.isPending;

    if (query.isPending) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} aria-busy="true">
                <Skeleton variant="rounded" height={56} sx={{ borderRadius: '10px' }} />
                <Skeleton variant="rounded" height={140} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={140} sx={{ borderRadius: '12px' }} />
            </Box>
        );
    }
    if (query.isError && !query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 36 }} onClick={() => void query.refetch()}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load who’s signed in.')}
            </Alert>
        );
    }
    const data = query.data!;
    if (!data.available) {
        return (
            <Alert severity="warning" sx={{ borderRadius: '10px' }}>
                Signed-in sessions can’t be read right now (the session store is unavailable). People stay signed in until their sessions end. Try again in a
                minute.
            </Alert>
        );
    }

    const sessionCount = data.sessions.length;
    const onConfirm = async () => {
        if (!confirm) return;
        try {
            if (confirm.kind === 'one') {
                await revokeOne.mutateAsync({ userId: confirm.session.userId, sessionId: confirm.session.id });
                notify(`${confirm.session.name ?? 'The person'} was signed out on ${confirm.session.device}.`);
            } else {
                const { signedOutSessions } = await revokeAll.mutateAsync(confirm.person.userId);
                notify(`${confirm.person.name} was signed out of ${signedOutSessions} session${signedOutSessions === 1 ? '' : 's'}.`);
            }
            setConfirm(null);
        } catch (err) {
            setConfirm(null);
            notify(errorMessage(err, 'Could not sign out.'), 'error');
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                <Typography sx={{ flex: 1, minWidth: 200, fontSize: '0.82rem', color: 'var(--crm-slate-700)' }}>
                    <strong>{people.length}</strong> {people.length === 1 ? 'person' : 'people'} signed in, <strong>{sessionCount}</strong> session{sessionCount === 1 ? '' : 's'}
                    {data.more ? ' (the first 2,000 are listed)' : ''}.
                </Typography>
                <TextField
                    size="small"
                    placeholder="Search name, IP or device"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 280 } }}
                    slotProps={{ htmlInput: { 'aria-label': 'Search signed-in people' }, input: { startAdornment: <InputAdornment position="start"><SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} /></InputAdornment> } }}
                />
            </Box>

            {query.isError && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Could not refresh the list. Showing the last loaded one.
                </Alert>
            )}

            {shown.length === 0 ? (
                <Box sx={{ ...surfaceSx, p: 3, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {people.length === 0 ? 'Nobody is signed in.' : 'Nobody matches the search.'}
                    </Typography>
                </Box>
            ) : (
                shown.map((person) => {
                    const others = person.sessions.filter((s) => !s.current).length;
                    // Only a Super Admin signs out a Super Admin, and only an admin holding every admin area of the person's
                    // role signs them out (as in Admin › Users).
                    const superLocked = isSuperAdminRole(person.role) && !isSuperAdminRole(me?.role);
                    const role = (meta.data?.roles ?? []).find((r) => normalizeRole(r.name) === normalizeRole(person.role ?? ''));
                    const locked = superLocked || !mayManageRoleAreas(adminGrantOf(me), role);
                    return (
                        <Box key={person.userId} component="section" aria-label={person.name} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
                                <UserAvatar name={person.name} photoUrl={person.photoUrl} size={32} />
                                <Box sx={{ flex: 1, minWidth: 160 }}>
                                    <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{person.name}</Typography>
                                    <Typography sx={metaSx}>
                                        {[person.username, person.role, `${person.sessions.length} session${person.sessions.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
                                    </Typography>
                                </Box>
                                {locked && others > 0 && (
                                    <Typography sx={{ ...metaSx, fontStyle: 'italic' }}>
                                        {superLocked ? 'Only a Super Admin can sign out a Super Admin.' : 'Their role holds admin areas you don’t hold.'}
                                    </Typography>
                                )}
                                {others > 0 && !locked && (
                                    <Button variant="outlined" disabled={busy} onClick={() => setConfirm({ kind: 'all', person })} sx={{ ...signOutButtonSx, flex: { xs: '1 1 100%', sm: 'none' } }}>
                                        {person.sessions.some((s) => s.current) ? 'Sign out other sessions' : person.sessions.length > 1 ? 'Sign out everywhere' : 'Sign out'}
                                    </Button>
                                )}
                            </Box>
                            <Box component="ul" sx={{ m: 0, px: 2, py: 0.5, listStyle: 'none' }}>
                                {person.sessions.map((s) => (
                                    <SessionLine key={s.id} session={s} busy={busy} locked={locked} onSignOut={(session) => setConfirm({ kind: 'one', session })} />
                                ))}
                            </Box>
                        </Box>
                    );
                })
            )}

            <ConfirmDeleteDialog
                open={confirm !== null}
                title={confirm?.kind === 'all' ? `Sign out ${confirm.person.name}?` : 'Sign out this session?'}
                confirmLabel={busy ? 'Signing out…' : 'Sign out'}
                confirmDisabled={busy}
                onClose={() => setConfirm(null)}
                onConfirm={() => void onConfirm()}
            >
                {confirm?.kind === 'all'
                    ? `${confirm.person.name} is signed out on every device${confirm.person.sessions.some((s) => s.current) ? ' except this one' : ''} and has to sign in again. Unsaved work there is lost.`
                    : confirm
                      ? `${confirm.session.name ?? 'The person'} is signed out on ${confirm.session.device} and has to sign in again there. Unsaved work there is lost.`
                      : null}
            </ConfirmDeleteDialog>
        </Box>
    );
}
