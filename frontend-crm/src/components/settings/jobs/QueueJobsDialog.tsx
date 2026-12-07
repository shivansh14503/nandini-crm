'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Collapse, Dialog, DialogActions, DialogContent, DialogTitle, Pagination, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import ReplayRoundedIcon from '@mui/icons-material/ReplayRounded';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConfirmDeleteDialog, EmptyState, PillTabs, errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useJobMutations, useQueueJobs } from '@/hooks/queries/useJobs';
import { JOB_STATE_LABELS, JOB_STATES, type Job, type JobQueue, type JobState } from '@/types/jobs.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

const dangerButtonSx = {
    ...secondaryButtonSx,
    minHeight: 36,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

/** The times that matter for a job in its list. */
function jobTimes(job: Job): string {
    const parts = [
        job.addedAt && `Added ${fmtInstant(job.addedAt)}`,
        job.runAt && `due ${fmtInstant(job.runAt)}`,
        job.startedAt && `started ${fmtInstant(job.startedAt)}`,
        job.finishedAt && `${job.state === 'failed' ? 'failed' : 'finished'} ${fmtInstant(job.finishedAt)}`,
    ];
    return parts.filter(Boolean).join(' · ');
}

function JobRow({ job, onRetry, onRemove, busy }: { job: Job; onRetry: () => void; onRemove: () => void; busy: boolean }) {
    const [open, setOpen] = useState(false);
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {job.name} <Box component="span" sx={{ fontWeight: 500, color: 'var(--mui-palette-text-secondary)' }}>#{job.id}</Box>
                    </Typography>
                    <Typography sx={smallText}>
                        {jobTimes(job)}
                        {job.attempts > 0 ? ` · attempt ${fmtCount(job.attempts)} of ${fmtCount(job.maxAttempts)}` : ''}
                    </Typography>
                    {job.error && <Typography sx={{ ...smallText, color: 'var(--mui-palette-error-main)' }}>{job.error}</Typography>}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {job.stack && (
                        <Button
                            size="small"
                            variant="outlined"
                            onClick={() => setOpen((v) => !v)}
                            aria-expanded={open}
                            endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                            sx={{ ...secondaryButtonSx, minHeight: 36 }}
                        >
                            Details
                        </Button>
                    )}
                    {job.state === 'failed' && (
                        <Button size="small" variant="outlined" startIcon={<ReplayRoundedIcon />} sx={{ ...secondaryButtonSx, minHeight: 36 }} disabled={busy} onClick={onRetry}>
                            Retry
                        </Button>
                    )}
                    {job.state !== 'active' && (
                        <Button size="small" variant="outlined" startIcon={<DeleteOutlineRoundedIcon />} sx={dangerButtonSx} disabled={busy} onClick={onRemove}>
                            Remove
                        </Button>
                    )}
                </Box>
            </Box>
            {job.stack && (
                <Collapse in={open} unmountOnExit>
                    <Box
                        component="pre"
                        tabIndex={0}
                        aria-label="Error details"
                        sx={{
                            m: 0,
                            mt: 1.25,
                            p: 1.25,
                            maxHeight: 220,
                            overflow: 'auto',
                            borderRadius: '8px',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            color: 'var(--crm-slate-900)',
                            fontSize: '0.72rem',
                            lineHeight: 1.5,
                            whiteSpace: 'pre',
                        }}
                    >
                        {job.stack}
                    </Box>
                </Collapse>
            )}
        </Box>
    );
}

/** The jobs of one queue, one list at a time (failed first), with Retry and Remove. No job data is shown. */
export function QueueJobsDialog({
    queue,
    initialState,
    onClose,
    onDone,
}: {
    queue: JobQueue;
    initialState: JobState;
    onClose: () => void;
    onDone: (message: string, ok: boolean) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [state, setState] = useState<JobState>(initialState);
    const [page, setPage] = useState(1);
    const [removing, setRemoving] = useState<Job | null>(null);
    const query = useQueueJobs(queue.key, state, page);
    const { retry, remove } = useJobMutations();
    const busy = retry.isPending || remove.isPending;
    const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;

    const doRetry = (job: Job) =>
        retry.mutate(
            { queue: queue.key, id: job.id },
            { onSuccess: () => onDone(`"${job.name}" queued again.`, true), onError: (err) => onDone(errorMessage(err, 'Could not retry the job.'), false) },
        );
    const doRemove = () => {
        if (!removing) return;
        const job = removing;
        setRemoving(null);
        remove.mutate(
            { queue: queue.key, id: job.id },
            { onSuccess: () => onDone(`"${job.name}" removed.`, true), onError: (err) => onDone(errorMessage(err, 'Could not remove the job.'), false) },
        );
    };

    return (
        <Dialog open onClose={onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{queue.label} jobs</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                <Box sx={{ overflowX: 'auto', minWidth: 0 }}>
                    <PillTabs<JobState>
                        items={JOB_STATES.map((s) => ({ key: s, label: JOB_STATE_LABELS[s], count: queue.counts[s] }))}
                        value={state}
                        onChange={(s) => {
                            setState(s);
                            setPage(1);
                        }}
                    />
                </Box>
                {query.isLoading ? (
                    <Skeleton variant="rounded" height={140} />
                ) : query.isError ? (
                    <Alert severity="error">{errorMessage(query.error, 'Could not load the jobs.')}</Alert>
                ) : !query.data?.items.length ? (
                    <EmptyState icon={<InboxOutlinedIcon sx={{ fontSize: 36 }} />} title={`No ${JOB_STATE_LABELS[state].toLowerCase()} jobs`} description="Finished and failed jobs are kept for a while, then cleared by the queue." />
                ) : (
                    <>
                        <Typography sx={smallText}>
                            {fmtCount(query.data.total)} {query.data.total === 1 ? 'job' : 'jobs'}
                        </Typography>
                        <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {query.data.items.map((job) => (
                                <JobRow key={`${job.state}-${job.id}`} job={job} busy={busy} onRetry={() => doRetry(job)} onRemove={() => setRemoving(job)} />
                            ))}
                        </Box>
                        {pages > 1 && <Pagination count={pages} page={page} onChange={(_, p) => setPage(p)} sx={{ alignSelf: 'center' }} size="small" />}
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Close
                </Button>
            </DialogActions>
            <ConfirmDeleteDialog open={Boolean(removing)} title="Remove this job?" confirmLabel="Remove" onConfirm={doRemove} onClose={() => setRemoving(null)}>
                <Typography sx={{ fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
                    &quot;{removing?.name}&quot; is deleted from the queue and won&apos;t run. What it was doing is not undone.
                </Typography>
            </ConfirmDeleteDialog>
        </Dialog>
    );
}
