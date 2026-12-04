'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    LinearProgress,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { Badge, errorMessage, primaryButtonSx, type BadgeTone } from '@/components/settings/form-customization/builderUi';
import { RECORD_MERGE_KEY, useAfterMergeChange, useMergeUndoPlan, useRecordMergeRun } from '@/hooks/queries/useRecordMerge';
import { ApiClientError } from '@/services/apiClient';
import { recordMergeService } from '@/services/recordMerge.service';
import type { MergeUndoField, MergeUndoFieldStatus } from '@/types/recordMerge.types';
import { fmtCount } from '@/utils/formats';
import { outlinedActionSx } from './duplicateFinderUi';
import { MERGE_UNDO_LIMITS, MergeValue, hintSx, refName, sectionTitleSx, tableCellSx, tableHeadCellSx } from './mergeUi';

const STATUS_BADGES: Record<Exclude<MergeUndoFieldStatus, 'ready'>, { tone: BadgeTone; label: string; title: string }> = {
    conflict: { tone: 'locked', label: 'Changed since', title: 'Someone changed this field after the merge. Tick it to put the earlier value back anyway.' },
    already: { tone: 'neutral', label: 'Already back', title: 'The field already holds its value from before the merge.' },
    blocked: { tone: 'neutral', label: 'Can’t undo', title: 'This field no longer exists.' },
};

export interface MergeUndoDialogProps {
    mergeId: string;
    /** Document Series: whether the module's record numbers show (names otherwise). */
    showNumber?: boolean;
    onClose: () => void;
    /** The merge was undone (`undone`) or the undo failed in the background (`undo_failed`). */
    onDone: (status: 'undone' | 'undo_failed') => void;
    /**
     * The API took the undo to run in the background (202). The caller then follows it with a `MergeUndoWatcher` kept
     * mounted outside this dialog (which refreshes the screens and reports the result, also after this dialog closed);
     * the dialog only closes itself when the undo ends. Without it the dialog follows the undo while it stays open.
     */
    onStarted?: () => void;
}

/**
 * Undo merge (DAT-02 PR 3), from the merge history (Admin › Data › Duplicates) and the Audit Log. Like the audit
 * log's undo: the survivor's fields the merge changed, field by field (Was / Merged to / Now), the ones still as the
 * merge left them ticked; then what goes back (per table, rows back and rows that moved on since) and the limits of an
 * undo. The merged-away record comes back with its related records; a large undo runs in the background.
 */
export function MergeUndoDialog({ mergeId, showNumber = true, onClose, onDone, onStarted }: MergeUndoDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const queryClient = useQueryClient();
    const plan = useMergeUndoPlan(mergeId);
    const run = useRecordMergeRun(mergeId);
    const afterChange = useAfterMergeChange();

    const fields = useMemo(() => plan.data?.fields ?? [], [plan.data]);
    const tickable = useMemo(() => fields.filter((f) => f.status === 'ready' || f.status === 'conflict'), [fields]);
    // `ready` fields start ticked, `conflict` ones unticked (reverted only when ticked).
    const [toggled, setToggled] = useState<Set<string>>(new Set());
    const isTicked = (f: MergeUndoField) => (f.status === 'ready' ? !toggled.has(f.key) : f.status === 'conflict' ? toggled.has(f.key) : false);
    const chosen = tickable.filter(isTicked);
    const acceptConflicts = chosen.some((f) => f.status === 'conflict');

    const [background, setBackground] = useState(false);
    const finished = useRef(false);

    const settle = (status: 'undone' | 'undo_failed') => {
        if (finished.current) return;
        finished.current = true;
        const m = run.data;
        if (m) afterChange(m.module, [m.survivorId, m.loserId], m.counts);
        onDone(status);
    };

    const undo = useMutation({
        mutationFn: () => recordMergeService.undo(mergeId, { fields: chosen.map((f) => f.key), ...(acceptConflicts ? { acceptConflicts: true } : {}) }),
        onSuccess: (result) => {
            if (result?.status === 'undoing') {
                setBackground(true);
                // The run and the history (which then polls the run as `undoing`).
                void queryClient.invalidateQueries({ queryKey: RECORD_MERGE_KEY });
                onStarted?.();
                return;
            }
            settle('undone');
        },
    });

    // A background undo: follow it until it settles.
    const runStatus = run.data?.status;
    useEffect(() => {
        if (!background) return;
        if (runStatus !== 'undone' && runStatus !== 'undo_failed') return;
        // The caller's watcher refreshes and reports it; this dialog just goes away.
        if (onStarted) onClose();
        else settle(runStatus);
        // settle reads the latest run; only the status change matters here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [background, runStatus]);

    const toggle = (key: string) =>
        setToggled((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });

    const survivor = refName(plan.data?.survivor ?? run.data?.survivor, showNumber, 'the kept record');
    const loser = refName(plan.data?.loser ?? run.data?.loser, showNumber, 'the merged record');
    const rows = (plan.data?.rows ?? []).filter((r) => r.back + r.drifted > 0);
    const busy = undo.isPending || background;

    // Closing during a background undo without a watcher: at least the history picks the run up (as `undoing`).
    const close = () => {
        if (background && !onStarted && !finished.current) void queryClient.invalidateQueries({ queryKey: RECORD_MERGE_KEY });
        onClose();
    };

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            fullScreen={phone}
            maxWidth="md"
            fullWidth
            aria-labelledby="merge-undo-title"
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <DialogTitle id="merge-undo-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5 }}>
                Undo merge
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, px: { xs: 1.5, sm: 3 } }}>
                {plan.isLoading ? (
                    <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        {[0, 1, 2, 3].map((i) => (
                            <Skeleton key={i} height={32} />
                        ))}
                    </Box>
                ) : plan.isError ? (
                    <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                        {errorMessage(plan.error, 'This merge can’t be undone.')}
                    </Alert>
                ) : plan.data ? (
                    <>
                        <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', lineHeight: 1.6 }}>
                            <strong>{loser}</strong> comes back as its own record, with the related records the merge moved to <strong>{survivor}</strong>. The
                            ticked fields of {survivor} go back to their values from before the merge.
                        </Typography>

                        <Box component="section" aria-label="Fields" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <Typography component="h3" sx={sectionTitleSx}>
                                Fields of {survivor}
                            </Typography>
                            {fields.length === 0 ? (
                                <Typography sx={hintSx}>The merge changed no field of {survivor}.</Typography>
                            ) : (
                                <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflowX: 'auto' }}>
                                    <Table size="small" sx={{ minWidth: 640 }}>
                                        <TableHead>
                                            <TableRow>
                                                <TableCell sx={{ ...tableHeadCellSx, width: 44 }} padding="checkbox" />
                                                <TableCell sx={tableHeadCellSx}>Field</TableCell>
                                                <TableCell sx={tableHeadCellSx}>Was</TableCell>
                                                <TableCell sx={tableHeadCellSx}>Merged to</TableCell>
                                                <TableCell sx={tableHeadCellSx}>Now</TableCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {fields.map((field) => {
                                                const canTick = field.status === 'ready' || field.status === 'conflict';
                                                const badge = field.status === 'ready' ? null : STATUS_BADGES[field.status];
                                                return (
                                                    <TableRow key={field.key} sx={{ '&:last-child td': { borderBottom: 0 } }}>
                                                        <TableCell padding="checkbox" sx={{ verticalAlign: 'top' }}>
                                                            <Checkbox
                                                                size="small"
                                                                checked={isTicked(field)}
                                                                disabled={!canTick || busy}
                                                                onChange={() => toggle(field.key)}
                                                                slotProps={{ input: { 'aria-label': `Put back ${field.label}` } }}
                                                            />
                                                        </TableCell>
                                                        <TableCell sx={{ ...tableCellSx, fontWeight: 600 }}>
                                                            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}>
                                                                {field.label}
                                                                {badge && (
                                                                    <Badge tone={badge.tone} title={field.reason || badge.title}>
                                                                        {badge.label}
                                                                    </Badge>
                                                                )}
                                                            </Box>
                                                        </TableCell>
                                                        <TableCell sx={tableCellSx}>
                                                            <MergeValue value={field.before} sx={{ fontWeight: 600 }} />
                                                        </TableCell>
                                                        <TableCell sx={tableCellSx}>
                                                            <MergeValue value={field.after} sx={{ color: 'var(--mui-palette-text-secondary)' }} />
                                                        </TableCell>
                                                        <TableCell sx={tableCellSx}>
                                                            <MergeValue value={field.current} sx={field.status === 'conflict' ? { color: 'var(--crm-amber-700)', fontWeight: 600 } : undefined} />
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </TableBody>
                                    </Table>
                                </Box>
                            )}
                        </Box>

                        <Box component="section" aria-label="Related records" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <Typography component="h3" sx={sectionTitleSx}>
                                Related records
                            </Typography>
                            {rows.length === 0 && plan.data.recreate === 0 ? (
                                <Typography sx={hintSx}>The merge moved no related records.</Typography>
                            ) : (
                                <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflowX: 'auto' }}>
                                    <Table size="small" sx={{ minWidth: 420 }}>
                                        <TableHead>
                                            <TableRow>
                                                <TableCell sx={tableHeadCellSx}>Records</TableCell>
                                                <TableCell sx={{ ...tableHeadCellSx, textAlign: 'right' }}>Go back</TableCell>
                                                <TableCell sx={{ ...tableHeadCellSx, textAlign: 'right' }}>Moved on since</TableCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {rows.map((r) => (
                                                <TableRow key={r.table}>
                                                    <TableCell sx={tableCellSx}>{r.label || r.table}</TableCell>
                                                    <TableCell sx={{ ...tableCellSx, textAlign: 'right', fontWeight: 600 }}>{fmtCount(r.back)}</TableCell>
                                                    <TableCell sx={{ ...tableCellSx, textAlign: 'right', color: r.drifted > 0 ? 'var(--crm-amber-700)' : 'var(--mui-palette-text-secondary)' }}>
                                                        {fmtCount(r.drifted)}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                            {plan.data.recreate > 0 && (
                                                <TableRow>
                                                    <TableCell sx={tableCellSx}>Re-created (attendees, logged emails, emails both records held)</TableCell>
                                                    <TableCell sx={{ ...tableCellSx, textAlign: 'right', fontWeight: 600 }}>{fmtCount(plan.data.recreate)}</TableCell>
                                                    <TableCell sx={{ ...tableCellSx, textAlign: 'right' }}>—</TableCell>
                                                </TableRow>
                                            )}
                                        </TableBody>
                                    </Table>
                                </Box>
                            )}
                        </Box>

                        <Box component="section" aria-label="Limits" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                            <Typography component="h3" sx={sectionTitleSx}>
                                What an undo doesn&apos;t change
                            </Typography>
                            <Box component="ul" sx={{ m: 0, pl: 2.5, ...hintSx }}>
                                {MERGE_UNDO_LIMITS.map((line) => (
                                    <li key={line}>{line}</li>
                                ))}
                            </Box>
                        </Box>
                    </>
                ) : null}

                {background && (
                    <Box role="status" aria-live="polite" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
                        <Typography sx={hintSx}>Undoing in the background. You can close this; the merge history shows when it is done.</Typography>
                    </Box>
                )}
                {undo.isError && <UndoError error={undo.error} />}
            </DialogContent>
            <DialogActions sx={{ px: { xs: 1.5, sm: 3 }, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={close} variant="outlined" sx={outlinedActionSx} disabled={undo.isPending}>
                    {background ? 'Close' : 'Cancel'}
                </Button>
                {!background && (
                    <Button
                        variant="contained"
                        sx={{ ...primaryButtonSx, minHeight: 40 }}
                        disabled={!plan.data || undo.isPending}
                        startIcon={undo.isPending ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <UndoRoundedIcon />}
                        onClick={() => undo.mutate()}
                    >
                        Undo merge
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}

function UndoError({ error }: { error: unknown }) {
    const list = error instanceof ApiClientError ? (error.details?.errors ?? []) : [];
    return (
        <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
            {errorMessage(error, 'Could not undo this merge.')}
            {list.length > 1 && (
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                    {list.map((e, i) => (
                        <li key={i}>{e.message}</li>
                    ))}
                </Box>
            )}
        </Alert>
    );
}
