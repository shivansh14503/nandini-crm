'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, IconButton, Skeleton, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import { AppToast } from '@/components/common/AppToast';
import { UserRoleTag } from '@/components/common/UserRoleTag';
import { deleteIconButtonSx, iconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { Badge, ConfirmDeleteDialog, EmptyState, errorMessage, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useMasterData } from '@/hooks/queries';
import { useHelpdeskTeamsAdmin, useRemoveHelpdeskTeam } from '@/hooks/queries/useHelpdeskTeams';
import type { HelpdeskTeam } from '@/types/helpdeskTeam.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { HelpdeskTeamDialog } from './HelpdeskTeamDialog';

const buttonSize = { minHeight: 40 } as const;
const linkSx = { color: 'var(--crm-text-blue-700)', fontWeight: 600 } as const;
const labelSx = { fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' } as const;
const valueSx = { fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' } as const;
const MEMBERS_SHOWN = 6;

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={labelSx}>{label}</Typography>
            <Typography component="div" sx={valueSx}>
                {children}
            </Typography>
        </Box>
    );
}

/** Email to ticket on a team's card: where the reading of its mailbox stands, or what stopped it. */
function MailboxStatus({ team }: { team: HelpdeskTeam }) {
    const box = team.mailbox;
    if (box?.status === 'error') {
        return (
            <Alert severity="error" sx={{ borderRadius: '10px', '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' } }}>
                Email to ticket stopped{box.lastRunAt ? ` (last tried ${fmtInstant(box.lastRunAt)})` : ''}: {box.lastError}
            </Alert>
        );
    }
    if (team.mailConnection === null) {
        return (
            <Alert severity="warning" sx={{ borderRadius: '10px' }}>
                Email to ticket is on, but no mail connection reads {team.email}’s domain. Set one up on{' '}
                <Box component={Link} href={ROUTES.ADMIN_INTEGRATIONS} sx={linkSx}>
                    Integrations
                </Box>
                , with mail access.
            </Alert>
        );
    }
    const facts = [
        box?.lastSuccessAt ? `last read ${fmtInstant(box.lastSuccessAt)}` : 'waiting for the first read',
        box ? `${fmtCount(box.ticketsOpened)} ${box.ticketsOpened === 1 ? 'ticket' : 'tickets'} opened, ${fmtCount(box.repliesAdded)} ${box.repliesAdded === 1 ? 'reply' : 'replies'} added` : null,
        team.emailAcknowledge ? 'acknowledgements on' : 'no acknowledgements',
    ].filter(Boolean);
    return (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0, color: 'var(--mui-palette-text-secondary)' }}>
            <MarkEmailReadOutlinedIcon fontSize="small" sx={{ color: 'var(--mui-palette-success-main)', mt: '1px', flexShrink: 0 }} />
            <Typography sx={{ fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                <Box component="span" sx={{ fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                    Email to ticket on
                </Box>{' '}
                · {facts.join(' · ')}
            </Typography>
        </Box>
    );
}

/** A person on a team's card: the name, then their Admin / Manager role tag (CRM-502). */
function TeamPerson({ name, user }: { name: string; user: string }) {
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, maxWidth: '100%', verticalAlign: 'middle' }}>
            <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                {name}
            </Box>
            <UserRoleTag user={user} />
        </Box>
    );
}

/** The team's active members (first few, then "and N more"), each with their role tag. */
function TeamMembers({ team }: { team: HelpdeskTeam }) {
    const active = team.members.filter((m) => m.isActive);
    if (active.length === 0) return <>No active members</>;
    const shown = active.slice(0, MEMBERS_SHOWN);
    const more = active.length - shown.length;
    return (
        <>
            {shown.map((m, i) => (
                <React.Fragment key={m.id}>
                    {i > 0 && ', '}
                    <TeamPerson name={m.name} user={m.username} />
                </React.Fragment>
            ))}
            {more > 0 && ` and ${fmtCount(more)} more`}
        </>
    );
}

/**
 * Admin › Service setup › Helpdesk Teams (SVC-01, Jira CRM-435): the Security Groups that work as helpdesk teams, each
 * with its Team Lead and Team Email. Members are the group's members (Admin › Security Groups), so access and
 * assignment read one membership. A team's Email to ticket switch (SVC-02, CRM-439) reads its support mailbox; the card
 * shows how that stands.
 */
export function HelpdeskTeamsView() {
    const query = useHelpdeskTeamsAdmin();
    // Team Lead and Members show their role tag (CRM-502) from the user directory; re-render once it loads.
    useMasterData();
    const remove = useRemoveHelpdeskTeam();
    const [editing, setEditing] = useState<HelpdeskTeam | 'new' | null>(null);
    const [removing, setRemoving] = useState<HelpdeskTeam | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    if (query.isPending) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
                <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={260} sx={{ borderRadius: '12px' }} />
            </Box>
        );
    }
    if (!query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load the helpdesk teams.')}
            </Alert>
        );
    }

    const data = query.data;
    const noGroupsLeft = data.groups.length === 0;

    const onRemove = async (team: HelpdeskTeam) => {
        try {
            await remove.mutateAsync(team.id);
            setToast({ open: true, message: `${team.name} is no longer a helpdesk team.`, severity: 'success' });
        } catch (err) {
            setToast({ open: true, message: errorMessage(err, 'Could not remove the team.'), severity: 'error' });
        } finally {
            setRemoving(null);
        }
    };

    const addButton = (
        <Tooltip title={noGroupsLeft ? 'Every active Security Group is already a team. Make a new group first.' : ''}>
            <span>
                <Button variant="contained" startIcon={<AddRoundedIcon />} sx={{ ...primaryButtonSx, ...buttonSize, width: { xs: '100%', sm: 'auto' } }} disabled={noGroupsLeft} onClick={() => setEditing('new')}>
                    Add team
                </Button>
            </span>
        </Tooltip>
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                    }}
                >
                    <SupportAgentOutlinedIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Helpdesk Teams
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        Teams a ticket can wait with before a person takes it. A team is a Security Group, so its members are set on{' '}
                        <Box component={Link} href={ROUTES.ADMIN_SECURITY_GROUPS} sx={linkSx}>
                            Security Groups
                        </Box>
                        .
                    </Typography>
                </Box>
                <Box sx={{ width: { xs: '100%', sm: 'auto' } }}>{addButton}</Box>
            </Box>

            <Box component="section" aria-labelledby="helpdesk-teams-list" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography id="helpdesk-teams-list" component="h2" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        Teams
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Members see and edit the tickets waiting in their team’s queue; the Team Lead sees and edits every ticket of the team.
                    </Typography>
                </Box>
                {data.teams.length === 0 ? (
                    <EmptyState
                        icon={<SupportAgentOutlinedIcon />}
                        title="No helpdesk teams yet"
                        description="Add a team to let tickets wait in a shared queue. Each team is one of your Security Groups."
                        action={addButton}
                    />
                ) : (
                    <Box component="ul" sx={{ m: 0, p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {data.teams.map((team) => (
                            <Box
                                key={team.id}
                                component="li"
                                sx={{
                                    listStyle: 'none',
                                    p: 1.5,
                                    borderRadius: '10px',
                                    border: '1px solid var(--mui-palette-border-main)',
                                    backgroundColor: 'var(--mui-palette-background-paper)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 1.25,
                                    minWidth: 0,
                                }}
                            >
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                                    <Box sx={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                                        <Typography component="h3" sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                            {team.name}
                                        </Typography>
                                        {!team.isActive && (
                                            <Badge tone="locked" title="The Security Group is archived. Restore it on Security Groups to use the team again.">
                                                Archived
                                            </Badge>
                                        )}
                                        {team.unassignedTickets > 0 && <Badge tone="unsaved">{fmtCount(team.unassignedTickets)} unassigned</Badge>}
                                    </Box>
                                    <Box sx={{ display: 'flex', gap: 0.75 }}>
                                        <Tooltip title="Edit">
                                            <IconButton aria-label={`Edit ${team.name}`} sx={iconButtonSx} onClick={() => setEditing(team)}>
                                                <EditOutlinedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="Remove team">
                                            <IconButton aria-label={`Remove ${team.name}`} sx={deleteIconButtonSx} disabled={remove.isPending} onClick={() => setRemoving(team)}>
                                                <DeleteOutlineRoundedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                </Box>
                                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5 }}>
                                    <Fact label="Team Lead">{team.leadName ? <TeamPerson name={team.leadName} user={team.leadName} /> : 'No lead'}</Fact>
                                    <Fact label="Team Email">{team.email || 'Not set'}</Fact>
                                    <Fact label="Open tickets">{fmtCount(team.openTickets)}</Fact>
                                    <Fact label={`Members (${fmtCount(team.members.filter((m) => m.isActive).length)})`}>
                                        <TeamMembers team={team} />
                                    </Fact>
                                </Box>
                                {team.emailToTicket && <MailboxStatus team={team} />}
                            </Box>
                        ))}
                    </Box>
                )}
            </Box>

            <HelpdeskTeamDialog
                open={editing !== null}
                team={editing === 'new' ? null : editing}
                data={data}
                onClose={() => setEditing(null)}
                onSaved={(name, created) => {
                    setEditing(null);
                    setToast({ open: true, message: created ? `${name} is now a helpdesk team.` : `${name} saved.`, severity: 'success' });
                }}
            />
            <ConfirmDeleteDialog open={removing !== null} title="Remove this helpdesk team?" confirmLabel="Remove team" confirmDisabled={remove.isPending} onConfirm={() => removing && void onRemove(removing)} onClose={() => setRemoving(null)}>
                <span>
                    {removing?.name} stays a Security Group with its members, but tickets can no longer be sent to it. Tickets already with a person keep the team’s name.
                </span>
            </ConfirmDeleteDialog>

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
