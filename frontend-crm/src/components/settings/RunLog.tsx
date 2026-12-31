'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Collapse, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { RecordLink } from '@/components/common/RecordLink';
import { EmptyState, errorMessage, inputSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';

/** The small grey lines of a run log (when it ran, the note under the filters). */
const runLogTextSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

interface RunLogRowProps {
    /** The record the rule ran on. */
    title: string;
    /** The record's page; without one the title is plain text. */
    href?: string | null;
    /** The run's result as a pill: its label and colors. */
    pill: { label: string; sx: object };
    /** The lines under the title: the first says what happened, the others when and how. */
    summary: React.ReactNode;
    lines: React.ReactNode;
    /** What the button opens; without it the row has no button. */
    details?: React.ReactNode;
    /** The button's text while closed. */
    detailsLabel?: string;
}

/** One run of a rule in a run log: the record, the result, and the details behind a button. */
export function RunLogRow({ title, href, pill, summary, lines, details, detailsLabel = 'Details' }: RunLogRowProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        {href ? (
                            <RecordLink href={href} onOpen={() => router.push(href)} sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', overflowWrap: 'anywhere' }}>
                                {title}
                            </RecordLink>
                        ) : (
                            <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{title}</Typography>
                        )}
                        <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, ...pill.sx }}>
                            {pill.label}
                        </Box>
                    </Box>
                    <Typography sx={{ ...runLogTextSx, mt: 0.5, color: 'var(--crm-slate-900)' }}>{summary}</Typography>
                    <Typography sx={runLogTextSx}>{lines}</Typography>
                </Box>
                {details && (
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        {open ? 'Hide details' : detailsLabel}
                    </Button>
                )}
            </Box>
            {details && (
                <Collapse in={open} unmountOnExit>
                    <Box sx={{ mt: 1.25, p: { xs: 1, md: 1.5 }, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                        {details}
                    </Box>
                </Collapse>
            )}
        </Box>
    );
}

/** The part of a paged run query the panel reads (an infinite query's result fits). */
interface RunLogQuery {
    isLoading: boolean;
    isError: boolean;
    error: unknown;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => unknown;
}

interface RunLogPanelProps<Outcome extends string> {
    rules: readonly { id: string; name: string }[];
    ruleId: string;
    onRuleChange: (ruleId: string) => void;
    /** The results the log can be filtered by, in menu order. */
    outcomes: readonly { value: Outcome; label: string }[];
    outcome: Outcome | '';
    onOutcomeChange: (outcome: Outcome | '') => void;
    /** The line under the filters: what gets logged and for how long. */
    note: React.ReactNode;
    runs: RunLogQuery;
    /** No run matches the filters. */
    isEmpty: boolean;
    emptyDescription: string;
    /** The rows (`RunLogRow`), newest first. */
    children: React.ReactNode;
}

/** A rule engine's run log: Rule and Result filters, then the runs newest first with Load more. */
export function RunLogPanel<Outcome extends string>({
    rules,
    ruleId,
    onRuleChange,
    outcomes,
    outcome,
    onOutcomeChange,
    note,
    runs,
    isEmpty,
    emptyDescription,
    children,
}: RunLogPanelProps<Outcome>) {
    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ flex: '1 1 200px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Run log</Typography>
                <TextField select size="small" label="Rule" value={ruleId} onChange={(e) => onRuleChange(e.target.value)} sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 280 } }}>
                    <MenuItem value="">All rules</MenuItem>
                    {rules.map((r) => (
                        <MenuItem key={r.id} value={r.id}>
                            {r.name}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField select size="small" label="Result" value={outcome} onChange={(e) => onOutcomeChange(e.target.value as Outcome | '')} sx={{ ...inputSx, flex: '1 1 180px', maxWidth: { sm: 220 } }}>
                    <MenuItem value="">All results</MenuItem>
                    {outcomes.map((o) => (
                        <MenuItem key={o.value} value={o.value}>
                            {o.label}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            <Typography sx={runLogTextSx}>{note}</Typography>
            {runs.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : runs.isError ? (
                <Alert severity="error">{errorMessage(runs.error, 'Could not load the run log.')}</Alert>
            ) : isEmpty ? (
                <EmptyState icon={<HistoryRoundedIcon sx={{ fontSize: 36 }} />} title="Nothing here yet" description={emptyDescription} />
            ) : (
                <>
                    <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {children}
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
