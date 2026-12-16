'use client';

import React from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { TableSkeleton } from '@/components/common/skeletons';
import { EmptyState, errorMessage, panelHeaderSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useMassAction, useMassActionHistory } from '@/hooks/queries/useMassActions';
import type { MassActionDto } from '@/types/massActions.types';
import { fmtCount } from '@/utils/formats';
import { UndoRunButton } from '@/components/common/bulk-update/UndoRunButton';
import { cellSx, countOf, detailRecordLabel, formatWhen, headCellSx, hintSx, moduleLabel, runActionLabel, sectionTitleSx } from './massUpdateUi';
import { MassStatusPill } from './MassStatusPill';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** Recent runs of every admin with the Data area: status, who, when, module, action and counts. */
export function MassHistory({ onDetails }: { onDetails: (id: string) => void }) {
    const history = useMassActionHistory(20);
    const runs = history.data ?? [];

    return (
        <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', gap: 1 }}>
                <HistoryRoundedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />
                <Typography sx={{ ...sectionTitleSx, ...sectionTitleCaseSx }}>History</Typography>
            </Box>
            {history.isLoading ? (
                <Box sx={{ p: 2 }}>
                    <TableSkeleton rows={4} columns={6} />
                </Box>
            ) : history.isError && runs.length === 0 ? (
                <Alert severity="error" sx={{ m: 2 }}>
                    {errorMessage(history.error, 'Could not load the history.')}
                </Alert>
            ) : runs.length === 0 ? (
                <EmptyState title="No runs yet" description="Runs you or other admins start appear here with their outcome." />
            ) : (
                <TableContainer sx={{ overflowX: 'auto' }}>
                    <Table size="small" sx={{ minWidth: 820 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>Started</TableCell>
                                <TableCell sx={headCellSx}>Module</TableCell>
                                <TableCell sx={headCellSx}>Action</TableCell>
                                <TableCell sx={headCellSx}>Status</TableCell>
                                <TableCell sx={headCellSx}>By</TableCell>
                                <TableCell sx={headCellSx} align="right">
                                    Changed / Skipped / Failed
                                </TableCell>
                                <TableCell sx={headCellSx} />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {runs.map((run) => (
                                <TableRow key={run.id} hover sx={{ '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' } }}>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{formatWhen(run.createdAt)}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{moduleLabel(run.module)}</TableCell>
                                    <TableCell sx={{ ...cellSx, minWidth: 220 }}>
                                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{runActionLabel(run)}</Typography>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{run.summary}</Typography>
                                    </TableCell>
                                    <TableCell sx={cellSx}>
                                        <MassStatusPill status={run.status} />
                                    </TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{run.requestedByName || run.requestedBy}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                        {fmtCount(run.succeeded)} / {fmtCount(run.skipped)} / {fmtCount(run.failed)}
                                        <Typography component="span" sx={{ display: 'block', fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                                            of {fmtCount(run.total)}
                                        </Typography>
                                    </TableCell>
                                    <TableCell sx={cellSx} align="right">
                                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 32 }} onClick={() => onDetails(run.id)}>
                                            Details
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </Box>
    );
}

const KIND_STYLE = {
    failed: { label: 'Failed', color: 'var(--mui-palette-error-main)' },
    skipped: { label: 'Skipped', color: 'var(--crm-amber-700)' },
} as const;

function DetailsBody({ run }: { run: MassActionDto }) {
    const shown = run.details ?? [];
    const notListed = run.skipped + run.failed - shown.length;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                <MassStatusPill status={run.status} />
                <Typography sx={{ ...hintSx, flex: '1 1 240px' }}>
                    {moduleLabel(run.module)} · {runActionLabel(run)} · started {formatWhen(run.startedAt ?? run.createdAt)} by{' '}
                    {run.requestedByName || run.requestedBy}
                    {run.finishedAt ? ` · finished ${formatWhen(run.finishedAt)}` : ''}
                </Typography>
            </Box>
            <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{run.summary}</Typography>
            <Typography sx={hintSx}>
                {fmtCount(run.processed)} of {countOf(run.module, run.total)} done: {fmtCount(run.succeeded)} changed · {fmtCount(run.skipped)} skipped ·{' '}
                {fmtCount(run.failed)} failed.
            </Typography>
            {run.message && (
                <Alert severity={run.status === 'failed' ? 'error' : 'info'} sx={{ fontSize: '0.8rem' }}>
                    {run.message}
                </Alert>
            )}
            {run.undoneBy && (
                <Alert severity="info" sx={{ fontSize: '0.8rem' }}>
                    {run.undoneBy.status === 'queued' || run.undoneBy.status === 'running' ? 'This run is being undone.' : 'This run was undone.'}
                </Alert>
            )}
            {shown.length === 0 ? (
                <Typography sx={hintSx}>No record was skipped or failed.</Typography>
            ) : (
                <TableContainer sx={{ overflowX: 'auto', border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' }}>
                    <Table size="small" sx={{ minWidth: 520 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>Record</TableCell>
                                <TableCell sx={headCellSx}>Result</TableCell>
                                <TableCell sx={headCellSx}>Reason</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {shown.map((d, i) => (
                                <TableRow key={`${d.id}-${i}`}>
                                    <TableCell sx={{ ...cellSx, minWidth: 160, overflowWrap: 'anywhere' }}>{detailRecordLabel(d)}</TableCell>
                                    <TableCell sx={{ ...cellSx, fontWeight: 700, whiteSpace: 'nowrap', color: KIND_STYLE[d.kind]?.color }}>
                                        {KIND_STYLE[d.kind]?.label ?? d.kind}
                                    </TableCell>
                                    <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{d.reason}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
            {notListed > 0 && <Typography sx={hintSx}>{fmtCount(notListed)} more are counted but not listed (the first 500 are kept).</Typography>}
        </Box>
    );
}

/**
 * One run's per-record failures and skips (record + reason); full screen on phones. An ended run that changed records
 * offers Undo (CRM-469); the undo run then opens here (`onOpenRun`).
 */
export function MassRunDetailsDialog({ id, onClose, onOpenRun }: { id: string | null; onClose: () => void; onOpenRun: (id: string) => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const run = useMassAction(id);

    return (
        <Dialog open={Boolean(id)} onClose={onClose} fullWidth maxWidth="md" fullScreen={phone} slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}>
                <Box component="span" sx={{ flex: 1 }}>
                    Run details
                </Box>
                <IconButton
                    aria-label="Close"
                    onClick={onClose}
                    sx={{
                        color: 'var(--mui-palette-text-secondary)',
                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                    }}
                >
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers sx={{ borderColor: 'var(--mui-palette-border-main)' }}>
                {run.isLoading ? (
                    <TableSkeleton rows={5} columns={3} />
                ) : run.data ? (
                    <DetailsBody run={run.data} />
                ) : (
                    <Alert severity="error">{errorMessage(run.error, 'Could not load the run.')}</Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                {run.data && <UndoRunButton run={run.data} admin onStarted={(undoRun) => onOpenRun(undoRun.id)} />}
                <Button variant="outlined" sx={secondaryButtonSx} onClick={onClose}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
