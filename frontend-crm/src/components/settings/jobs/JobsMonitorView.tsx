'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, ButtonBase, Skeleton, Typography } from '@mui/material';
import PauseRoundedIcon from '@mui/icons-material/PauseRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { AppToast } from '@/components/common/AppToast';
import { panelHeaderSx, errorMessage, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ToneChip, type Tone } from '@/components/settings/integrations/channelOutcome';
import { useJobMutations, useJobsOverview } from '@/hooks/queries/useJobs';
import { JOB_STATE_LABELS, JOB_STATES, type JobQueue, type JobState, type JobWorker } from '@/types/jobs.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { QueueJobsDialog } from './QueueJobsDialog';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;
const headingSx = { fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' } as const;

/** A count tile's tone: failed red when any, running brand, the rest neutral. */
function stateTone(state: JobState, count: number): Tone {
    if (state === 'failed' && count > 0) return 'error';
    if (state === 'active' && count > 0) return 'brand';
    return 'neutral';
}

function CountTile({ state, count, onOpen }: { state: JobState; count: number; onOpen: () => void }) {
    const tone = stateTone(state, count);
    return (
        <ButtonBase
            onClick={onOpen}
            aria-label={`${JOB_STATE_LABELS[state]} jobs: ${count}`}
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 0.25,
                p: 1,
                minHeight: 52,
                borderRadius: '8px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: tone === 'error' ? 'var(--mui-palette-error-soft)' : 'var(--mui-palette-background-subtle)',
                borderColor: tone === 'error' ? 'var(--mui-palette-error-softBorder)' : 'var(--mui-palette-border-main)',
                transition: 'all 0.15s ease',
                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
            }}
        >
            <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>{JOB_STATE_LABELS[state]}</Typography>
            <Typography
                sx={{
                    fontSize: '1rem',
                    fontWeight: 800,
                    color: tone === 'error' ? 'var(--mui-palette-error-main)' : tone === 'brand' ? 'var(--crm-text-blue-700)' : 'var(--crm-slate-900)',
                }}
            >
                {fmtCount(count)}
            </Typography>
        </ButtonBase>
    );
}

function QueueCard({ queue, onOpen, onTogglePause, pausing }: { queue: JobQueue; onOpen: (state: JobState) => void; onTogglePause: () => void; pausing: boolean }) {
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{queue.label}</Typography>
                        {queue.paused && <ToneChip tone="warning">Paused</ToneChip>}
                    </Box>
                    <Typography sx={smallText}>{queue.description}</Typography>
                </Box>
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={queue.paused ? <PlayArrowRoundedIcon /> : <PauseRoundedIcon />}
                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    disabled={pausing || Boolean(queue.error)}
                    onClick={onTogglePause}
                >
                    {queue.paused ? 'Resume' : 'Pause'}
                </Button>
            </Box>
            {queue.error ? (
                <Alert severity="warning" sx={{ mt: 1 }}>
                    {queue.error}
                </Alert>
            ) : (
                <>
                    <Box sx={{ mt: 1.25, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: 1 }}>
                        {JOB_STATES.map((s) => (
                            <CountTile key={s} state={s} count={queue.counts[s]} onOpen={() => onOpen(s)} />
                        ))}
                    </Box>
                    <Box sx={{ mt: 1, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                        {queue.schedules.map((s) => (
                            <Typography key={s.name} sx={smallText}>
                                <strong>{s.name}:</strong> {s.repeat}
                                {s.nextRunAt ? `, next ${fmtInstant(s.nextRunAt)}` : ''}
                            </Typography>
                        ))}
                        <Typography sx={smallText}>
                            <strong>Last run:</strong>{' '}
                            {queue.lastRun ? (
                                <>
                                    {queue.lastRun.name}, {queue.lastRun.outcome === 'failed' ? 'failed' : 'finished'} {fmtInstant(queue.lastRun.at)}
                                </>
                            ) : (
                                'none kept'
                            )}
                        </Typography>
                    </Box>
                </>
            )}
        </Box>
    );
}

function WorkerRow({ worker, labels }: { worker: JobWorker; labels: ReadonlyMap<string, string> }) {
    return (
        <Box component="li" sx={{ listStyle: 'none', py: 1, borderBottom: '1px solid var(--mui-palette-border-light)', '&:last-of-type': { borderBottom: 'none' }, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    {worker.host} <Box component="span" sx={{ fontWeight: 500, color: 'var(--mui-palette-text-secondary)' }}>process {worker.pid}</Box>
                </Typography>
                {worker.live ? <ToneChip tone="ok">Running</ToneChip> : <ToneChip tone="error">Stopped</ToneChip>}
            </Box>
            <Typography sx={smallText}>
                Started {fmtInstant(worker.startedAt)} · last check-in {fmtInstant(worker.lastBeatAt)}
                {worker.queues.length ? ` · ${fmtCount(worker.queues.length)} ${worker.queues.length === 1 ? 'queue' : 'queues'}` : ''}
            </Typography>
            {worker.queues.length > 0 && worker.queues.length < labels.size && <Typography sx={smallText}>Works: {worker.queues.map((q) => labels.get(q) ?? q).join(', ')}</Typography>}
        </Box>
    );
}

/**
 * Admin › Jobs Monitor (SYS-02, Jira CRM-288): every background queue with its waiting / running / scheduled / failed /
 * finished counts, schedules and last run, Pause / Resume, the jobs of each list with Retry and Remove, and the worker
 * processes from their heartbeat, with a banner when none runs (the bell rings the Monitoring admins after 3 minutes).
 */
export function JobsMonitorView() {
    const overview = useJobsOverview();
    const { setPaused } = useJobMutations();
    const [open, setOpen] = useState<{ key: string; state: JobState } | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, ok = true) => setToast({ open: true, message, severity: ok ? 'success' : 'error' });
    const data = overview.data;
    const labels = new Map((data?.queues ?? []).map((q) => [q.key, q.label]));
    const live = data?.workers.filter((w) => w.live) ?? [];
    const openQueue = open ? data?.queues.find((q) => q.key === open.key) : undefined;
    const failedTotal = data?.queues.reduce((sum, q) => sum + q.counts.failed, 0) ?? 0;

    const togglePause = (queue: JobQueue) =>
        setPaused.mutate(
            { queue: queue.key, paused: !queue.paused },
            {
                onSuccess: () => notify(queue.paused ? `${queue.label} resumed.` : `${queue.label} paused. Running jobs finish; waiting ones stay until you resume it.`),
                onError: (err) => notify(errorMessage(err, 'Could not change the queue.'), false),
            },
        );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Jobs Monitor
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                    The work the CRM does in the background: imports, exports, emails, reminders, automation and calendar sync. See what is waiting,
                    running or failed, retry a failed job, or pause a queue. Updates every 10 seconds.
                </Typography>
            </Box>

            {overview.isLoading ? (
                <Skeleton variant="rounded" height={220} />
            ) : overview.isError || !data ? (
                <Alert severity="error">{errorMessage(overview.error, 'Could not load the background jobs.')}</Alert>
            ) : !data.available ? (
                <Alert severity="error">
                    Background jobs are off: the CRM can&apos;t reach Redis. Imports and exports run inside the request instead, and reminders, queued
                    emails and automation wait until Redis is back. Check that the Redis server is running and that REDIS_URL points at it.
                </Alert>
            ) : (
                <>
                    {live.length === 0 && (
                        <Alert severity="error">
                            No worker is running{data.downSince ? ` (last check-in ${fmtInstant(data.downSince)})` : ''}. Jobs wait in their queues until one
                            starts: run the worker process (npm run worker) or start the API with RUN_WORKERS=true. Monitoring admins get a bell alert after
                            3 minutes.
                        </Alert>
                    )}
                    {failedTotal > 0 && (
                        <Alert severity="warning">
                            {fmtCount(failedTotal)} failed {failedTotal === 1 ? 'job is' : 'jobs are'} kept for a look. Open a queue&apos;s Failed count to see
                            the error and retry.
                        </Alert>
                    )}

                    <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                        <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography sx={{ ...headingSx, flex: '1 1 200px' }}>Workers</Typography>
                            <Typography sx={smallText}>
                                {fmtCount(live.length)} running · checked {fmtInstant(data.checkedAt)}
                            </Typography>
                        </Box>
                        <Box sx={{ px: 2, py: 0.5 }}>
                            {data.workers.length === 0 ? (
                                <Typography sx={{ ...smallText, py: 1.5 }}>No worker has checked in during the last day.</Typography>
                            ) : (
                                <Box component="ul" sx={{ m: 0, p: 0 }}>
                                    {data.workers.map((w) => (
                                        <WorkerRow key={`${w.host}-${w.pid}-${w.startedAt}`} worker={w} labels={labels} />
                                    ))}
                                </Box>
                            )}
                        </Box>
                    </Box>

                    <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                        <Box sx={panelHeaderSx}>
                            <Typography sx={headingSx}>Queues</Typography>
                        </Box>
                        <Box component="ul" sx={{ m: 0, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {data.queues.map((q) => (
                                <QueueCard
                                    key={q.key}
                                    queue={q}
                                    pausing={setPaused.isPending && setPaused.variables?.queue === q.key}
                                    onTogglePause={() => togglePause(q)}
                                    onOpen={(state) => setOpen({ key: q.key, state })}
                                />
                            ))}
                        </Box>
                    </Box>
                </>
            )}

            {open && openQueue && <QueueJobsDialog queue={openQueue} initialState={open.state} onClose={() => setOpen(null)} onDone={notify} />}
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
