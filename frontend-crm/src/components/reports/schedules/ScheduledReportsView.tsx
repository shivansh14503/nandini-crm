'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, CircularProgress, Collapse, IconButton, MenuItem, Skeleton, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import ScheduleSendOutlinedIcon from '@mui/icons-material/ScheduleSendOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import {
    Badge,
    ConfirmDeleteDialog,
    EmptyState,
    errorMessage,
    inputSx,
    LabeledSwitch,
    PillTabs,
    primaryButtonSx,
    secondaryButtonSx,
    surfaceSx,
} from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useReportScheduleMutations, useReportSchedules, useScheduleOptions, useScheduleRuns } from '@/hooks/queries/useReportSchedules';
import { FORMAT_LABELS, MAX_SCHEDULES_PER_USER, RUN_OUTCOMES, type ReportScheduleDto, type ScheduleRun, type ScheduleRunOutcome } from '@/types/reportSchedule.types';
import { fmtInstant } from '@/utils/formats';
import { ScheduleDialog } from './ScheduleDialog';
import { OUTCOME_LABELS, OUTCOME_SX, recipientsText, smallText, STATUS_COLOR, STATUS_LABELS } from './scheduleUi';

/** Reports › Scheduled (RPT-04): the user's scheduled reports (everyone's for an Automation admin) and the run log. */

type Tab = 'schedules' | 'runs';

const iconButtonSx = {
    width: 36,
    height: 36,
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

function targetHref(s: Pick<ReportScheduleDto, 'targetKind' | 'reportSource' | 'targetId'>): string {
    if (s.targetKind === 'dashboard') return `${ROUTES.DASHBOARD}?id=${encodeURIComponent(s.targetId)}`;
    return s.reportSource === 'standard' ? ROUTES.REPORT_STANDARD(s.targetId) : ROUTES.REPORT_DETAIL(s.targetId);
}

function OutcomePill({ outcome }: { outcome: ScheduleRunOutcome }) {
    return (
        <Box
            component="span"
            sx={{
                px: 1,
                py: 0.25,
                borderRadius: '999px',
                border: '1px solid',
                fontSize: '0.7rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                ...OUTCOME_SX[outcome],
            }}
        >
            {OUTCOME_LABELS[outcome] ?? outcome}
        </Box>
    );
}

function ScheduleCard({ schedule, showOwner, onEdit, onDelete }: { schedule: ReportScheduleDto; showOwner: boolean; onEdit: () => void; onDelete: () => void }) {
    const { setActive } = useReportScheduleMutations();
    const [error, setError] = useState<string | null>(null);
    const toggle = async (isActive: boolean) => {
        setError(null);
        try {
            await setActive.mutateAsync({ schedule, isActive });
        } catch (err) {
            setError(errorMessage(err, 'Could not change the schedule. Reopen the page and try again.'));
        }
    };
    const kind = schedule.targetKind === 'dashboard' ? 'Dashboard' : schedule.reportSource === 'standard' ? 'Standard report' : 'Report';
    return (
        <Box
            component="li"
            sx={{
                ...surfaceSx,
                listStyle: 'none',
                p: { xs: 1.5, sm: 2 },
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
                minWidth: 0,
                opacity: schedule.isActive ? 1 : 0.8,
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 1,
                    flexWrap: 'wrap',
                }}
            >
                <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
                    <Typography
                        component="h3"
                        sx={{
                            fontWeight: 700,
                            fontSize: '0.92rem',
                            color: 'var(--crm-slate-900)',
                            overflowWrap: 'anywhere',
                        }}
                    >
                        {schedule.name}
                    </Typography>
                    <Typography sx={smallText}>
                        {kind}:{' '}
                        {schedule.targetName ? (
                            <Box
                                component={Link}
                                href={targetHref(schedule)}
                                sx={{
                                    color: 'var(--crm-text-blue-700)',
                                    textDecoration: 'none',
                                    '&:hover': {
                                        textDecoration: 'underline',
                                        color: 'var(--crm-text-blue-600)',
                                    },
                                }}
                            >
                                {schedule.targetName}
                            </Box>
                        ) : (
                            <Box component="span" sx={{ color: 'var(--mui-palette-error-main)' }}>
                                deleted
                            </Box>
                        )}{' '}
                        · {FORMAT_LABELS[schedule.format]}
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <LabeledSwitch checked={schedule.isActive} onChange={(v) => void toggle(v)} disabled={setActive.isPending} label={schedule.isActive ? 'Turn off' : 'Turn on'} />
                    <Tooltip title="Edit">
                        <IconButton aria-label={`Edit ${schedule.name}`} onClick={onEdit} sx={iconButtonSx}>
                            <EditOutlinedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete">
                        <IconButton aria-label={`Delete ${schedule.name}`} onClick={onDelete} sx={deleteIconButtonSx}>
                            <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                </Box>
            </Box>
            <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-700)' }}>
                {schedule.timing} to {recipientsText(schedule.recipients.users.length, schedule.recipients.roleIds.length)}
                {schedule.skipEmpty ? ', not when there are no records' : ''}
            </Typography>
            <Box
                sx={{
                    display: 'flex',
                    gap: 0.75,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                }}
            >
                {schedule.isActive && schedule.nextRunAt ? <Badge tone="active">Next {fmtInstant(schedule.nextRunAt)}</Badge> : <Badge tone="neutral">Off</Badge>}
                {schedule.lastOutcome && schedule.lastRunAt && (
                    <>
                        <OutcomePill outcome={schedule.lastOutcome} />
                        <Typography sx={smallText}>
                            {fmtInstant(schedule.lastRunAt)}
                            {schedule.lastResult ? `: ${schedule.lastResult}` : ''}
                        </Typography>
                    </>
                )}
                {showOwner && <Badge tone="neutral">By {schedule.ownerName}</Badge>}
            </Box>
            {error && <Alert severity="error">{error}</Alert>}
        </Box>
    );
}

function RunRow({ run }: { run: ScheduleRun }) {
    const [open, setOpen] = useState(false);
    const hasDetail = run.detail.results.length > 0 || Boolean(run.detail.problem);
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                p: 1.5,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                minWidth: 0,
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 1.5,
                    flexWrap: 'wrap',
                }}
            >
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                            flexWrap: 'wrap',
                        }}
                    >
                        <Typography
                            sx={{
                                fontSize: '0.88rem',
                                fontWeight: 700,
                                color: 'var(--crm-slate-900)',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {run.scheduleName ?? 'Deleted schedule'}
                        </Typography>
                        <OutcomePill outcome={run.outcome} />
                    </Box>
                    <Typography sx={{ ...smallText, mt: 0.5, color: 'var(--crm-slate-900)' }}>{run.result ?? ''}</Typography>
                    <Typography sx={smallText}>
                        {fmtInstant(run.at)}
                        {run.detail.target ? ` · ${run.detail.target}` : ''}
                    </Typography>
                </Box>
                {hasDetail && (
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        endIcon={
                            <ExpandMoreRoundedIcon
                                sx={{
                                    transform: open ? 'rotate(180deg)' : 'none',
                                    transition: 'transform 0.15s ease',
                                }}
                            />
                        }
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        {open ? 'Hide details' : 'Details'}
                    </Button>
                )}
            </Box>
            <Collapse in={open} unmountOnExit>
                <Box
                    sx={{
                        mt: 1.25,
                        p: { xs: 1, md: 1.5 },
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-background-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 0.5,
                    }}
                >
                    {run.detail.problem && (
                        <Typography
                            sx={{
                                fontSize: '0.8rem',
                                color: 'var(--mui-palette-error-main)',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {run.detail.problem}
                        </Typography>
                    )}
                    {run.detail.results.map((r, i) => (
                        <Typography
                            key={`${r.username}-${i}`}
                            sx={{
                                fontSize: '0.8rem',
                                color: 'var(--crm-slate-700)',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            <Box component="span" sx={{ fontWeight: 700, color: STATUS_COLOR[r.status] }}>
                                {r.username} ({(STATUS_LABELS[r.status] ?? r.status).toLowerCase()}):
                            </Box>{' '}
                            {r.message}
                        </Typography>
                    ))}
                    {run.detail.left > 0 && <Typography sx={smallText}>{run.detail.left} more people were left out (at most 200 a run).</Typography>}
                </Box>
            </Collapse>
        </Box>
    );
}

function RunLog({ schedules }: { schedules: readonly ReportScheduleDto[] }) {
    const [scheduleId, setScheduleId] = useState('');
    const [outcome, setOutcome] = useState<ScheduleRunOutcome | ''>('');
    const runs = useScheduleRuns({
        scheduleId: scheduleId || undefined,
        outcome: outcome || undefined,
    });
    const items = runs.data?.pages.flatMap((p) => p.items) ?? [];
    return (
        <Box
            sx={{
                ...surfaceSx,
                p: { xs: 1.5, md: 2 },
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                minWidth: 0,
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    gap: 1.25,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                }}
            >
                <Typography
                    sx={{
                        flex: '1 1 200px',
                        fontSize: '0.92rem',
                        fontWeight: 700,
                        color: 'var(--crm-slate-900)',
                    }}
                >
                    Run log
                </Typography>
                <TextField
                    select
                    size="small"
                    label="Schedule"
                    value={scheduleId}
                    onChange={(e) => setScheduleId(e.target.value)}
                    sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 280 } }}
                >
                    <MenuItem value="">All schedules</MenuItem>
                    {schedules.map((s) => (
                        <MenuItem key={s.id} value={s.id}>
                            {s.name}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField
                    select
                    size="small"
                    label="Result"
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value as ScheduleRunOutcome | '')}
                    sx={{ ...inputSx, flex: '1 1 180px', maxWidth: { sm: 220 } }}
                >
                    <MenuItem value="">All results</MenuItem>
                    {RUN_OUTCOMES.map((o) => (
                        <MenuItem key={o} value={o}>
                            {OUTCOME_LABELS[o]}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            <Typography sx={smallText}>Each send shows here with what happened for each person. Entries are kept for 180 days.</Typography>
            {runs.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : runs.isError ? (
                <Alert severity="error">{errorMessage(runs.error, 'Could not load the run log.')}</Alert>
            ) : items.length === 0 ? (
                <EmptyState icon={<HistoryRoundedIcon sx={{ fontSize: 36 }} />} title="Nothing sent yet" description="When a schedule's time comes, its send shows up here." />
            ) : (
                <>
                    <Box
                        component="ul"
                        sx={{
                            m: 0,
                            p: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 1,
                        }}
                    >
                        {items.map((run) => (
                            <RunRow key={run.id} run={run} />
                        ))}
                    </Box>
                    {runs.hasNextPage && (
                        <Button
                            variant="outlined"
                            sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }}
                            disabled={runs.isFetchingNextPage}
                            onClick={() => void runs.fetchNextPage()}
                        >
                            {runs.isFetchingNextPage ? 'Loading…' : 'Load more'}
                        </Button>
                    )}
                </>
            )}
        </Box>
    );
}

export function ScheduledReportsView() {
    const { user } = useAuth();
    const schedules = useReportSchedules();
    const options = useScheduleOptions();
    const { remove } = useReportScheduleMutations();
    const [tab, setTab] = useState<Tab>('schedules');
    const [editing, setEditing] = useState<ReportScheduleDto | 'new' | null>(null);
    const [deleting, setDeleting] = useState<ReportScheduleDto | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const all = schedules.data ?? [];
    const mine = all.filter((s) => s.owner.toLowerCase() === user?.username.toLowerCase()).length;
    const atLimit = mine >= MAX_SCHEDULES_PER_USER;

    const confirmDelete = async () => {
        if (!deleting) return;
        setDeleteError(null);
        try {
            await remove.mutateAsync(deleting.id);
            setDeleting(null);
        } catch (err) {
            setDeleteError(errorMessage(err, 'Could not delete the schedule. Try again.'));
        }
    };

    const addButton = (
        <Tooltip title={atLimit ? `You can have at most ${MAX_SCHEDULES_PER_USER} scheduled reports.` : ''}>
            <span>
                <Button variant="contained" startIcon={<AddRoundedIcon />} disabled={atLimit} onClick={() => setEditing('new')} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    Schedule a report
                </Button>
            </span>
        </Tooltip>
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box
                sx={{
                    display: 'flex',
                    gap: 1.5,
                    alignItems: { xs: 'stretch', sm: 'center' },
                    flexDirection: { xs: 'column', sm: 'row' },
                }}
            >
                <PillTabs<Tab>
                    items={[
                        { key: 'schedules', label: 'Schedules', count: all.length },
                        { key: 'runs', label: 'Run log' },
                    ]}
                    value={tab}
                    onChange={setTab}
                />
                <Box sx={{ ml: { sm: 'auto' }, display: 'flex' }}>{addButton}</Box>
            </Box>
            <Typography sx={smallText}>
                Reports and dashboards emailed on a schedule. Each person gets their own file with only the records they can open.
                {options.data?.managesAll ? ' As an Automation admin you see everyone’s schedules.' : ''}
            </Typography>

            {tab === 'runs' ? (
                <RunLog schedules={all} />
            ) : schedules.isLoading ? (
                <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
                    <CircularProgress size={26} />
                </Box>
            ) : schedules.isError ? (
                <Alert severity="error">{errorMessage(schedules.error, 'Could not load the scheduled reports. Try again.')}</Alert>
            ) : all.length === 0 ? (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<ScheduleSendOutlinedIcon sx={{ fontSize: 36 }} />}
                        title="No scheduled reports yet"
                        description="Email a report or a dashboard every day, every working day, every week or every month, to people and roles. You can also use Schedule on a report or a dashboard."
                        action={addButton}
                    />
                </Box>
            ) : (
                <Box
                    component="ul"
                    sx={{
                        m: 0,
                        p: 0,
                        display: 'grid',
                        gridTemplateColumns: {
                            xs: 'minmax(0, 1fr)',
                            lg: 'repeat(2, minmax(0, 1fr))',
                        },
                        gap: 1.5,
                    }}
                >
                    {all.map((s) => (
                        <ScheduleCard
                            key={s.id}
                            schedule={s}
                            showOwner={s.owner.toLowerCase() !== user?.username.toLowerCase()}
                            onEdit={() => setEditing(s)}
                            onDelete={() => {
                                setDeleteError(null);
                                setDeleting(s);
                            }}
                        />
                    ))}
                </Box>
            )}

            {editing && <ScheduleDialog schedule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
            <ConfirmDeleteDialog
                open={Boolean(deleting)}
                title="Delete this schedule?"
                confirmDisabled={remove.isPending}
                onConfirm={() => void confirmDelete()}
                onClose={() => setDeleting(null)}
            >
                <Typography sx={{ fontSize: '0.85rem' }}>&quot;{deleting?.name}&quot; stops being sent. Its past sends stay in the run log.</Typography>
                {deleteError && <Alert severity="error">{deleteError}</Alert>}
            </ConfirmDeleteDialog>
        </Box>
    );
}
