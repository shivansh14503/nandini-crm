'use client';

import React, { useMemo } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    LinearProgress,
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
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { TableSkeleton } from '@/components/common/skeletons';
import { importDuplicateMatchText } from '@/components/common/import/importErrorsFile';
import { buildImportConfig } from '@/components/common/import/importFields';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useImportRun } from '@/hooks/queries/useImportHistory';
import { isImportRunActive, isImportUndoActive, type ImportRunDetailsDto, type ImportRunDto } from '@/types/importHistory.types';
import { fmtCount } from '@/utils/formats';
import {
    UNDO_OUTCOME_LABEL,
    actionButtonSx,
    cellSx,
    countsSummary,
    duplicatesLabel,
    entityLabel,
    entityNoun,
    formatWhen,
    headCellSx,
    hintSx,
    modeLabel,
    rowOutcomeStyle,
    runByName,
    sectionTitleSx,
    undoCountsSummary,
    undoExpiresAt,
    type ImportUndoOffer,
} from './importHistoryUi';
import { ImportStatusPill } from './ImportStatusPill';

/** The first 500 listed rows (and undo items) are kept on the run; the rest are counted only. */
const DETAILS_CAP = 500;

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
    return (
        <Box
            sx={{
                flex: '1 1 96px',
                minWidth: 0,
                px: 1.25,
                py: 0.75,
                borderRadius: '8px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-subtle)',
            }}
        >
            <Typography sx={{ fontSize: '1.05rem', fontWeight: 800, color: color ?? 'var(--crm-slate-900)', lineHeight: 1.2 }}>{fmtCount(value)}</Typography>
            <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', fontWeight: 600 }}>{label}</Typography>
        </Box>
    );
}

/** A label / value line of the options list; stacks on phones. */
function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '160px minmax(0, 1fr)' }, gap: { xs: 0.25, sm: 1.5 }, py: 0.75, borderBottom: '1px solid var(--mui-palette-border-light)' }}>
            <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
            <Box sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Box>
        </Box>
    );
}

const tableBoxSx = { overflowX: 'auto', maxHeight: 360, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' } as const;

function DetailsBody({ run }: { run: ImportRunDetailsDto }) {
    const formConfigs = useFormConfigs();
    // Field labels of the mapping snapshot, from the module's import fields as they are now (keys survive relabels).
    const fieldLabels = useMemo(() => {
        const labels = new Map<string, string>();
        if (run.entity === 'users') return labels;
        try {
            for (const field of buildImportConfig(run.entity, formConfigs).fields) labels.set(field.key, field.label);
        } catch {
            // An entity this build doesn't know: keys are shown as they are.
        }
        return labels;
    }, [run.entity, formConfigs]);

    const mode = modeLabel(run);
    const duplicates = duplicatesLabel(run);
    const mapping = Object.entries(run.mapping ?? {}).filter(([, header]) => Boolean(header));
    const listedRows = run.details.filter((d) => d.outcome !== 'updated' && d.outcome !== 'unchanged' && !d.outcome.startsWith('created'));
    const notListed = run.failed + run.skipped - listedRows.length;
    const active = isImportRunActive(run);
    const percent = run.total ? Math.min(100, Math.floor((run.processed / run.total) * 100)) : 0;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                <ImportStatusPill status={run.status} />
                {run.undoStatus && <ImportStatusPill status={run.status} undoStatus={run.undoStatus} />}
                <Typography sx={{ ...hintSx, flex: '1 1 240px', minWidth: 0 }}>
                    {entityLabel(run.entity)} · {countsSummary(run)}
                </Typography>
            </Box>

            {active && (
                <Box>
                    <LinearProgress
                        variant={run.status === 'queued' ? 'indeterminate' : 'determinate'}
                        value={percent}
                        aria-label={`Import progress ${percent}%`}
                        sx={{ height: 8, borderRadius: 4, backgroundColor: 'var(--mui-palette-primary-soft)', '& .MuiLinearProgress-bar': { borderRadius: 4 } }}
                    />
                    <Typography sx={{ ...hintSx, mt: 0.5 }}>
                        {fmtCount(run.processed)} of {fmtCount(run.total)} rows done
                    </Typography>
                </Box>
            )}

            {run.message && (
                <Alert severity={run.status === 'failed' ? 'error' : run.status === 'interrupted' ? 'warning' : 'info'} sx={{ fontSize: '0.8rem' }}>
                    {run.message}
                </Alert>
            )}
            {run.status === 'interrupted' && !run.message && (
                <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                    The server stopped while this import ran. Rows imported before that stay; the rest were not imported.
                </Alert>
            )}

            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Stat label="Rows sent" value={run.total} />
                <Stat label="Added" value={run.created} color="var(--mui-palette-success-main)" />
                {(run.mode === 'update' || run.updated > 0) && <Stat label="Updated" value={run.updated} color="var(--mui-palette-success-main)" />}
                {(run.mode === 'update' || run.unchanged > 0) && <Stat label="No change" value={run.unchanged} />}
                <Stat label="Skipped" value={run.skipped} color={run.skipped ? 'var(--crm-amber-700)' : undefined} />
                <Stat label="Failed" value={run.failed} color={run.failed ? 'var(--mui-palette-error-main)' : undefined} />
            </Box>

            <Box>
                <Typography sx={{ ...sectionTitleSx, mb: 0.5 }}>Import</Typography>
                <InfoRow label="File">{run.fileName || '—'}</InfoRow>
                <InfoRow label="Imported by">{runByName(run)}</InfoRow>
                <InfoRow label="Started">{formatWhen(run.startedAt ?? run.createdAt)}</InfoRow>
                <InfoRow label="Finished">{formatWhen(run.finishedAt)}</InfoRow>
                <InfoRow label="What it did">
                    {mode.title}
                    {mode.detail && (
                        <Box component="span" sx={{ color: 'var(--mui-palette-text-secondary)' }}>
                            {' '}
                            · {mode.detail}
                        </Box>
                    )}
                </InfoRow>
                {duplicates && <InfoRow label="Possible duplicates">{duplicates}</InfoRow>}
                {run.warnedCreated > 0 && <InfoRow label="Added despite duplicates">{fmtCount(run.warnedCreated)} (recorded in the audit log)</InfoRow>}
                {run.mappingName && <InfoRow label="Saved mapping">{run.mappingName}</InfoRow>}
            </Box>

            <Box>
                <Typography sx={{ ...sectionTitleSx, mb: 0.75 }}>Column mapping</Typography>
                {mapping.length === 0 ? (
                    <Typography sx={hintSx}>Not recorded for this import.</Typography>
                ) : (
                    <TableContainer sx={tableBoxSx}>
                        <Table size="small" stickyHeader sx={{ minWidth: 420 }}>
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={headCellSx}>Field</TableCell>
                                    <TableCell sx={headCellSx}>Column in the file</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {mapping.map(([key, header]) => (
                                    <TableRow key={key}>
                                        <TableCell sx={{ ...cellSx, fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{fieldLabels.get(key) ?? key}</TableCell>
                                        <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{header}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                )}
            </Box>

            <Box>
                <Typography sx={{ ...sectionTitleSx, mb: 0.75 }}>Rows not imported</Typography>
                {listedRows.length === 0 ? (
                    <Typography sx={hintSx}>{run.failed + run.skipped > 0 ? 'The rows are counted but were not kept.' : 'Every row sent was imported.'}</Typography>
                ) : (
                    <TableContainer sx={tableBoxSx}>
                        <Table size="small" stickyHeader sx={{ minWidth: 560 }}>
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={headCellSx}>Row</TableCell>
                                    <TableCell sx={headCellSx}>Result</TableCell>
                                    <TableCell sx={headCellSx}>Reason</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {listedRows.map((row, i) => {
                                    const style = rowOutcomeStyle(row.outcome);
                                    // A duplicate match says more than its reason ("Mobile … is already on a lead"); neither names the record.
                                    const reasons = row.matches?.length ? row.matches.map(importDuplicateMatchText) : row.reasons;
                                    return (
                                        <TableRow key={`${row.rowNumber}-${i}`}>
                                            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap', fontWeight: 700 }}>{row.rowNumber}</TableCell>
                                            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap', fontWeight: 700, color: style.color }}>{style.label}</TableCell>
                                            <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>
                                                {reasons.length ? reasons.map((reason, j) => <Box key={j}>{reason}</Box>) : '—'}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </TableContainer>
                )}
                {notListed > 0 && listedRows.length > 0 && (
                    <Typography sx={{ ...hintSx, mt: 0.75 }}>
                        {fmtCount(notListed)} more are counted but not listed (the first {fmtCount(DETAILS_CAP)} are kept).
                    </Typography>
                )}
            </Box>

            {run.undoStatus && (
                <Box>
                    <Typography sx={{ ...sectionTitleSx, mb: 0.5 }}>Undo</Typography>
                    <InfoRow label="Asked by">
                        {run.undoRequestedBy || '—'}
                        {run.undoRequestedAt ? ` · ${formatWhen(run.undoRequestedAt)}` : ''}
                    </InfoRow>
                    {run.undoFinishedAt && <InfoRow label="Finished">{formatWhen(run.undoFinishedAt)}</InfoRow>}
                    {run.undoOptions?.deleteChanged && <InfoRow label="Changed records">Deleted too (asked for)</InfoRow>}
                    {isImportUndoActive(run) && (
                        <Box sx={{ py: 1 }}>
                            <LinearProgress
                                variant={run.undoStatus === 'queued' || !run.undoTotal ? 'indeterminate' : 'determinate'}
                                value={run.undoTotal ? Math.min(100, Math.floor((run.undoProcessed / run.undoTotal) * 100)) : 0}
                                aria-label="Undo progress"
                                sx={{ height: 8, borderRadius: 4, backgroundColor: 'var(--mui-palette-primary-soft)', '& .MuiLinearProgress-bar': { borderRadius: 4 } }}
                            />
                            <Typography sx={{ ...hintSx, mt: 0.5 }}>
                                {run.undoTotal ? `${fmtCount(run.undoProcessed)} of ${fmtCount(run.undoTotal)} done` : 'Waiting to start…'}
                            </Typography>
                        </Box>
                    )}
                    {run.undoCounts && <InfoRow label="Result">{undoCountsSummary(run.undoCounts)}</InfoRow>}
                    {run.undoDetails.length > 0 && (
                        <TableContainer sx={{ ...tableBoxSx, mt: 1 }}>
                            <Table size="small" stickyHeader sx={{ minWidth: 520 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell sx={headCellSx}>{entityNoun(run.entity, 1).replace(/^./, (c) => c.toUpperCase())}</TableCell>
                                        <TableCell sx={headCellSx}>Result</TableCell>
                                        <TableCell sx={headCellSx}>Reason</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {run.undoDetails.map((d, i) => (
                                        <TableRow key={`${d.item}-${i}`}>
                                            <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{d.label || d.item}</TableCell>
                                            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap', fontWeight: 700 }}>{UNDO_OUTCOME_LABEL[d.outcome] ?? d.outcome}</TableCell>
                                            <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{d.reason || '—'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                </Box>
            )}
        </Box>
    );
}

/** One import: options, column mapping, rows not imported with their reasons, and its undo. Full screen on phones. */
export function ImportRunDetailsDialog({
    id,
    onClose,
    undoOffer,
    onUndo,
}: {
    id: string | null;
    onClose: () => void;
    /** Whether this admin is offered "Undo this import" on the run (PR D); none: no Undo button. */
    undoOffer?: (run: ImportRunDto) => ImportUndoOffer;
    /** Opens the undo dialog (the caller closes this one). */
    onUndo?: (id: string) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const run = useImportRun(id);
    const offer = run.data && undoOffer ? undoOffer(run.data) : null;
    const expires = run.data && offer && offer.kind !== 'progress' ? undoExpiresAt(run.data) : null;

    return (
        <Dialog open={Boolean(id)} onClose={onClose} fullWidth maxWidth="md" fullScreen={phone} slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}>
                <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    {run.data ? `${entityLabel(run.data.entity)} import${run.data.fileName ? `: ${run.data.fileName}` : ''}` : 'Import details'}
                </Box>
                <IconButton
                    aria-label="Close"
                    onClick={onClose}
                    sx={{
                        width: 36,
                        height: 36,
                        color: 'var(--mui-palette-text-secondary)',
                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                    }}
                >
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers sx={{ borderColor: 'var(--mui-palette-border-main)', px: { xs: 2, sm: 3 } }}>
                {run.isPending ? (
                    <TableSkeleton rows={5} columns={3} />
                ) : run.data ? (
                    <DetailsBody run={run.data} />
                ) : (
                    <Alert severity="error">{errorMessage(run.error, 'Could not load this import.')}</Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                {expires !== null && (
                    <Typography sx={{ ...hintSx, flex: '1 1 200px', minWidth: 0 }}>Can be undone until {formatWhen(new Date(expires).toISOString())}.</Typography>
                )}
                {offer && run.data && onUndo && (
                    <Button variant="outlined" sx={{ ...actionButtonSx, minHeight: 36 }} startIcon={<UndoRoundedIcon />} onClick={() => onUndo(run.data.id)}>
                        {offer.kind === 'undo' ? 'Undo this import…' : offer.label}
                    </Button>
                )}
                <Button variant="outlined" sx={{ ...actionButtonSx, minHeight: 36 }} onClick={onClose}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
