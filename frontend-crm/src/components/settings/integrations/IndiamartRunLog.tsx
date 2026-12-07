'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Collapse, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import ReplayRoundedIcon from '@mui/icons-material/ReplayRounded';
import { personName } from '@/components/common/AssignmentExplanation';
import { RecordLink } from '@/components/common/RecordLink';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { EmptyState, errorMessage, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useIndiamartItems, useIndiamartMutations, useIndiamartRunItems, useIndiamartRuns } from '@/hooks/queries/useIntegrationsAdmin';
import { INDIAMART_QUERY_TYPE_LABELS, type ConnectorItem, type ConnectorItemOutcome, type ConnectorRun, type ConnectorRunStatus } from '@/types/integration.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;
const chipSx = { px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' } as const;

const TONES = {
    ok: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    warning: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    error: { backgroundColor: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', borderColor: 'var(--mui-palette-error-softBorder)' },
    neutral: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
    brand: { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', borderColor: 'var(--mui-palette-primary-softBorder)' },
} as const;

const STATUS: Record<ConnectorRunStatus, { label: string; tone: keyof typeof TONES }> = {
    running: { label: 'Running', tone: 'brand' },
    ok: { label: 'Done', tone: 'ok' },
    failed: { label: 'Failed', tone: 'error' },
    interrupted: { label: 'Interrupted', tone: 'warning' },
};

const OUTCOME: Record<ConnectorItemOutcome, { label: string; tone: keyof typeof TONES }> = {
    created: { label: 'New lead', tone: 'ok' },
    linked: { label: 'Note on a match', tone: 'brand' },
    skipped: { label: 'Not added', tone: 'neutral' },
    failed: { label: 'Could not be added', tone: 'error' },
};

const TRIGGER_LABELS: Record<string, string> = { schedule: 'Scheduled pull', manual: 'Pull now', test: 'Key test' };

const kindLabel = (kind: string | null) => (kind && kind in INDIAMART_QUERY_TYPE_LABELS ? INDIAMART_QUERY_TYPE_LABELS[kind as keyof typeof INDIAMART_QUERY_TYPE_LABELS] : kind);

/** "12 received · 9 new leads · 2 notes · 1 not added". */
function runSummary(run: ConnectorRun): string {
    if (run.trigger === 'test') return run.status === 'ok' ? `The key works (${fmtCount(run.fetched)} received, nothing added).` : '';
    const parts = [`${fmtCount(run.fetched)} received`];
    if (run.created) parts.push(`${fmtCount(run.created)} new ${run.created === 1 ? 'lead' : 'leads'}`);
    if (run.linked) parts.push(`${fmtCount(run.linked)} ${run.linked === 1 ? 'note' : 'notes'} on existing records`);
    if (run.skipped) parts.push(`${fmtCount(run.skipped)} not added`);
    if (run.failed) parts.push(`${fmtCount(run.failed)} failed`);
    return parts.join(' · ');
}

function ItemRow({ item }: { item: ConnectorItem }) {
    const router = useRouter();
    const { retry } = useIndiamartMutations();
    const [error, setError] = useState<string | null>(null);
    const href = item.recordModule && item.recordId ? recordHref(item.recordModule, item.recordId) : null;
    const outcome = OUTCOME[item.outcome];
    return (
        <Box component="li" sx={{ listStyle: 'none', py: 1, borderTop: '1px solid var(--mui-palette-border-light)', minWidth: 0, '&:first-of-type': { borderTop: 'none' } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{item.senderName || 'IndiaMART Buyer'}</Typography>
                <Box component="span" sx={{ ...chipSx, ...TONES[outcome.tone] }}>
                    {outcome.label}
                </Box>
            </Box>
            <Typography sx={smallText}>
                {[item.summary, kindLabel(item.kind), `received ${fmtInstant(item.receivedAt)}`, `query id ${item.externalId}`].filter(Boolean).join(' · ')}
            </Typography>
            {href && item.recordLabel && (
                <Typography sx={{ ...smallText, color: 'var(--crm-slate-900)' }}>
                    {item.outcome === 'created' ? 'Lead ' : 'On '}
                    <RecordLink href={href} onOpen={() => router.push(href)} sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-text-blue-700)' }}>
                        {item.recordLabel}
                    </RecordLink>
                </Typography>
            )}
            {item.error && <Typography sx={{ ...smallText, color: item.outcome === 'failed' ? 'var(--mui-palette-error-main)' : smallText.color }}>{item.error}</Typography>}
            {item.outcome === 'failed' && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
                    <Typography sx={smallText}>{item.givenUp ? `Tried ${item.attempts} times; the pulls no longer retry it.` : `Tried ${item.attempts} ${item.attempts === 1 ? 'time' : 'times'}; the next pull tries again.`}</Typography>
                    {item.givenUp && (
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<ReplayRoundedIcon />}
                            sx={{ ...secondaryButtonSx, minHeight: 32 }}
                            disabled={retry.isPending}
                            onClick={() => retry.mutate(item.id, { onError: (err) => setError(errorMessage(err, 'Could not retry it.')) })}
                        >
                            Retry
                        </Button>
                    )}
                </Box>
            )}
            {error && (
                <Alert severity="error" sx={{ mt: 0.5 }}>
                    {error}
                </Alert>
            )}
        </Box>
    );
}

function ItemList({ items, empty }: { items: ConnectorItem[]; empty: string }) {
    if (!items.length) return <Typography sx={smallText}>{empty}</Typography>;
    return (
        <Box component="ul" sx={{ m: 0, p: 0 }}>
            {items.map((item) => (
                <ItemRow key={item.id} item={item} />
            ))}
        </Box>
    );
}

function RunRow({ run }: { run: ConnectorRun }) {
    const [open, setOpen] = useState(false);
    const items = useIndiamartRunItems(open ? run.id : null, run.status === 'running');
    const status = STATUS[run.status] ?? STATUS.failed;
    const summary = runSummary(run);
    const handled = run.created + run.linked + run.skipped + run.failed;
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{TRIGGER_LABELS[run.trigger] ?? run.trigger}</Typography>
                        <Box component="span" sx={{ ...chipSx, ...TONES[status.tone] }}>
                            {status.label}
                        </Box>
                    </Box>
                    <Typography sx={smallText}>
                        {fmtInstant(run.startedAt)}
                        {run.triggeredBy ? ` · by ${personName(run.triggeredBy)}` : ''}
                        {run.trigger !== 'test' ? ` · enquiries from ${fmtInstant(run.windowStart)} to ${fmtInstant(run.windowEnd)}` : ''}
                    </Typography>
                    {summary && <Typography sx={{ ...smallText, color: 'var(--crm-slate-900)' }}>{summary}</Typography>}
                    {run.error && <Typography sx={{ ...smallText, color: run.status === 'ok' ? 'var(--crm-amber-700)' : 'var(--mui-palette-error-main)' }}>{run.error.replace(/^[a-z_]+: /, '')}</Typography>}
                </Box>
                {run.trigger !== 'test' && handled > 0 && (
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        {open ? 'Hide enquiries' : 'Enquiries'}
                    </Button>
                )}
            </Box>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ mt: 1.25, px: { xs: 1, md: 1.5 }, py: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    {items.isLoading ? (
                        <Skeleton variant="rounded" height={80} sx={{ my: 1 }} />
                    ) : items.isError ? (
                        <Alert severity="error" sx={{ my: 1 }}>
                            {errorMessage(items.error, 'Could not load the enquiries.')}
                        </Alert>
                    ) : (
                        <ItemList items={items.data ?? []} empty="A later pull handled these enquiries again (see the newer runs)." />
                    )}
                </Box>
            </Collapse>
        </Box>
    );
}

type View = 'runs' | 'failed';

/** IndiaMART run log (INT-01): every pull and key test, newest first, with the enquiries each handled. */
export function IndiamartRunLog() {
    const [view, setView] = useState<View>('runs');
    const runs = useIndiamartRuns(view === 'runs');
    const failed = useIndiamartItems('failed', view === 'failed');
    const list = runs.data?.pages.flat() ?? [];

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ ...smallText, flex: '1 1 240px' }}>Pulls are kept for 90 days, the enquiries they handled for 400.</Typography>
                <TextField select size="small" label="Show" value={view} onChange={(e) => setView(e.target.value as View)} sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 260 } }}>
                    <MenuItem value="runs">All pulls</MenuItem>
                    <MenuItem value="failed">Enquiries that could not be added</MenuItem>
                </TextField>
            </Box>
            {view === 'failed' ? (
                failed.isLoading ? (
                    <Skeleton variant="rounded" height={120} />
                ) : failed.isError ? (
                    <Alert severity="error">{errorMessage(failed.error, 'Could not load the enquiries.')}</Alert>
                ) : (
                    <Box sx={{ px: 1.5, py: 0.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                        <ItemList items={failed.data ?? []} empty="None: every enquiry was added." />
                    </Box>
                )
            ) : runs.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : runs.isError ? (
                <Alert severity="error">{errorMessage(runs.error, 'Could not load the run log.')}</Alert>
            ) : list.length === 0 ? (
                <EmptyState icon={<HistoryRoundedIcon sx={{ fontSize: 36 }} />} title="No pulls yet" description="Each pull from IndiaMART shows up here, with the leads and notes it added." />
            ) : (
                <>
                    <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {list.map((run) => (
                            <RunRow key={run.id} run={run} />
                        ))}
                    </Box>
                    {runs.hasNextPage && (
                        <Button variant="outlined" sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }} disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
                            {runs.isFetchingNextPage ? 'Loading…' : 'Load more'}
                        </Button>
                    )}
                </>
            )}
        </Box>
    );
}
