'use client';

import React, { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Skeleton, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { AppToast } from '@/components/common/AppToast';
import { RecordLink } from '@/components/common/RecordLink';
import { DUPLICATE_MODULE_ROUTE } from '@/components/forms/duplicateMatchDisplay';
import { EmptyState, PillTabs, errorMessage } from '@/components/settings/form-customization/builderUi';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { RECORD_MERGE_KEY, useRecordMergeHistory, useRetryMerge } from '@/hooks/queries/useRecordMerge';
import { FINDER_MODULES, type FinderModule } from '@/types/duplicates.types';
import { isMergeActive, type MergeModule, type MergeRecordRef, type RecordMergeDto } from '@/types/recordMerge.types';
import { fmtCount, fmtInstant, useDisplayFormats } from '@/utils/formats';
import { FINDER_MODULE_LABEL, FINDER_MODULE_SERIES, finderNoun, outlinedActionSx } from './duplicateFinderUi';
import { FinderRecordDrawer } from './FinderRecordDrawer';
import { MergeDetailsDialog, MergeProgress } from './MergeDetailsDialog';
import { MergeUndoDialog } from './MergeUndoDialog';
import { MergeStatusPill, refName, tableCellSx, tableHeadCellSx } from './mergeUi';

type Toast = { open: boolean; message: string; severity: 'success' | 'error' | 'info' };

/**
 * Merge history (DAT-02 PR 3), the History tab of Admin › Data › Duplicates: every merge of a module, newest first,
 * with its status, who merged and when, how many related records moved, Details and Undo merge. A merge running in
 * the background shows a progress card that refreshes until it finishes; a failed one can be retried.
 */
export function MergeHistory({ onUndoStarted }: { onUndoStarted?: (mergeId: string) => void }) {
    useDisplayFormats();
    const [module, setModule] = useState<FinderModule>('leads');
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <PillTabs
                items={FINDER_MODULES.map((m) => ({ key: m, label: FINDER_MODULE_LABEL[m] }))}
                value={module}
                onChange={setModule}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />
            <ModuleHistory key={module} module={module} onUndoStarted={onUndoStarted} />
        </Box>
    );
}

function ModuleHistory({ module, onUndoStarted }: { module: MergeModule; onUndoStarted?: (mergeId: string) => void }) {
    const showRecordNumber = useShowRecordNumber();
    const showNumber = showRecordNumber(FINDER_MODULE_SERIES[module]);
    const query = useRecordMergeHistory(module);
    const retry = useRetryMerge();
    const queryClient = useQueryClient();
    const [details, setDetails] = useState<string | null>(null);
    const [undoing, setUndoing] = useState<string | null>(null);
    const [openRecord, setOpenRecord] = useState<{ module: FinderModule; id: string } | null>(null);
    const [toast, setToast] = useState<Toast>({ open: false, message: '', severity: 'success' });
    const noun = finderNoun(module);

    const items = (query.data?.pages ?? []).flatMap((p) => p.items);
    const active = items.filter((m) => isMergeActive(m.status));

    const onRecordUnavailable = useCallback(
        (gone: boolean) => {
            setOpenRecord(null);
            setToast({ open: true, severity: gone ? 'info' : 'error', message: gone ? `This ${noun} was deleted or merged since.` : 'Could not open this record. Please try again.' });
        },
        [noun, setOpenRecord, setToast]
    );
    const openMember = (id: string) => {
        const key = queryKeys[module].detail(id);
        const state = queryClient.getQueryState(key);
        if (state && (state.data === null || state.status === 'error')) queryClient.removeQueries({ queryKey: key, exact: true });
        setOpenRecord({ module, id });
    };

    const recordCell = (ref: MergeRecordRef | null | undefined, id: string, linked: boolean) => {
        const name = refName(ref, showNumber, `A ${noun}`);
        return linked ? (
            <RecordLink href={DUPLICATE_MODULE_ROUTE[module](id)} onOpen={() => openMember(id)} sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-text-blue-700)' }}>
                {name}
            </RecordLink>
        ) : (
            <Box component="span" sx={{ fontWeight: 600 }}>
                {name}
            </Box>
        );
    };

    return (
        <Box component="section" aria-label={`${FINDER_MODULE_LABEL[module]} merges`} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            {active.map((m) => (
                <Box
                    key={m.id}
                    sx={{ p: { xs: 1.5, md: 2 }, borderRadius: '12px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}
                >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <MergeStatusPill status={m.status} />
                        <Typography sx={{ flex: '1 1 220px', minWidth: 0, fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                            {refName(m.loser, showNumber)} into {refName(m.survivor, showNumber)}
                        </Typography>
                        <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => setDetails(m.id)}>
                            Details
                        </Button>
                    </Box>
                    <MergeProgress merge={m} />
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>You can leave this page; the merge carries on.</Typography>
                </Box>
            ))}

            {query.isError ? (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(query.error, 'Could not load the merge history.')}
                </Alert>
            ) : query.isPending ? (
                <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} variant="rounded" height={44} sx={{ borderRadius: '8px' }} />
                    ))}
                </Box>
            ) : items.length === 0 ? (
                <Box sx={{ borderRadius: '12px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                    <EmptyState
                        icon={<HistoryRoundedIcon sx={{ fontSize: 40 }} />}
                        title={`No ${noun}s merged yet`}
                        description="Merges made from the Groups tab show here, and can be undone from here."
                    />
                </Box>
            ) : (
                <Box sx={{ overflowX: 'auto', minWidth: 0, borderRadius: '12px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                    <Table size="small" sx={{ minWidth: 820 }} aria-label={`${FINDER_MODULE_LABEL[module]} merges`}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={tableHeadCellSx}>Status</TableCell>
                                <TableCell sx={tableHeadCellSx}>Records</TableCell>
                                <TableCell sx={tableHeadCellSx}>By</TableCell>
                                <TableCell sx={tableHeadCellSx}>When</TableCell>
                                <TableCell sx={{ ...tableHeadCellSx, textAlign: 'right' }}>Moved</TableCell>
                                <TableCell sx={tableHeadCellSx}>Actions</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((m) => (
                                <HistoryRow
                                    key={m.id}
                                    merge={m}
                                    recordCell={recordCell}
                                    retrying={retry.isPending && retry.variables === m.id}
                                    onDetails={() => setDetails(m.id)}
                                    onUndo={() => setUndoing(m.id)}
                                    onRetry={() =>
                                        retry.mutate(m.id, {
                                            onSuccess: () =>
                                                setToast({ open: true, severity: 'info', message: m.status === 'undo_failed' ? 'The undo carries on in the background.' : 'The merge carries on in the background.' }),
                                            onError: (err) => setToast({ open: true, severity: 'error', message: errorMessage(err, 'Could not retry the merge.') }),
                                        })
                                    }
                                />
                            ))}
                        </TableBody>
                    </Table>
                </Box>
            )}
            {query.hasNextPage && (
                <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                    <Button variant="outlined" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} sx={outlinedActionSx}>
                        {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                </Box>
            )}

            {details && <MergeDetailsDialog mergeId={details} showNumber={showNumber} onClose={() => setDetails(null)} />}
            {undoing && (
                <MergeUndoDialog
                    mergeId={undoing}
                    showNumber={showNumber}
                    onClose={() => setUndoing(null)}
                    // A background undo is followed by the Duplicates page, which stays mounted across tabs and modules.
                    onStarted={onUndoStarted ? () => onUndoStarted(undoing) : undefined}
                    onDone={(status) => {
                        setUndoing(null);
                        void queryClient.invalidateQueries({ queryKey: RECORD_MERGE_KEY });
                        setToast(
                            status === 'undone'
                                ? { open: true, severity: 'success', message: 'Merge undone. Both records are back.' }
                                : { open: true, severity: 'error', message: 'The undo failed. Open Details to see why.' }
                        );
                    }}
                />
            )}
            <FinderRecordDrawer record={openRecord} onClose={() => setOpenRecord(null)} onUnavailable={onRecordUnavailable} />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}

function HistoryRow({
    merge,
    recordCell,
    retrying,
    onDetails,
    onUndo,
    onRetry,
}: {
    merge: RecordMergeDto;
    recordCell: (ref: MergeRecordRef | null | undefined, id: string, linked: boolean) => React.ReactNode;
    retrying: boolean;
    onDetails: () => void;
    onUndo: () => void;
    onRetry: () => void;
}) {
    const undone = merge.status === 'undone';
    const canUndo = merge.status === 'done' || merge.status === 'failed';
    return (
        <TableRow hover sx={{ '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' }, '&:last-child td': { borderBottom: 0 } }}>
            <TableCell sx={tableCellSx}>
                <MergeStatusPill status={merge.status} />
            </TableCell>
            <TableCell sx={tableCellSx}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                    <Box component="span">
                        <Box component="span" sx={{ color: 'var(--mui-palette-text-secondary)' }}>
                            Kept:{' '}
                        </Box>
                        {recordCell(merge.survivor, merge.survivorId, true)}
                    </Box>
                    <Box component="span">
                        <Box component="span" sx={{ color: 'var(--mui-palette-text-secondary)' }}>
                            Merged:{' '}
                        </Box>
                        {recordCell(merge.loser, merge.loserId, undone)}
                    </Box>
                </Box>
            </TableCell>
            <TableCell sx={{ ...tableCellSx, color: 'var(--mui-palette-text-secondary)' }}>{merge.requestedByName || merge.requestedBy}</TableCell>
            <TableCell sx={{ ...tableCellSx, color: 'var(--mui-palette-text-secondary)', whiteSpace: 'nowrap' }}>
                {fmtInstant(merge.createdAt) || '—'}
                {merge.undoneAt && (
                    <Box component="span" sx={{ display: 'block', fontSize: '0.72rem' }}>
                        Undone {fmtInstant(merge.undoneAt)}
                    </Box>
                )}
            </TableCell>
            <TableCell sx={{ ...tableCellSx, textAlign: 'right' }}>{fmtCount(merge.movedRows)}</TableCell>
            <TableCell sx={{ ...tableCellSx, py: 0.5 }}>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                    <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={onDetails}>
                        Details
                    </Button>
                    {(merge.status === 'failed' || merge.status === 'undo_failed') && (
                        <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={onRetry} disabled={retrying}>
                            {retrying ? 'Retrying…' : merge.status === 'undo_failed' ? 'Retry undo' : 'Retry'}
                        </Button>
                    )}
                    {canUndo && (
                        <Button size="small" variant="outlined" sx={outlinedActionSx} startIcon={<UndoRoundedIcon />} onClick={onUndo}>
                            Undo merge
                        </Button>
                    )}
                </Box>
            </TableCell>
        </TableRow>
    );
}
