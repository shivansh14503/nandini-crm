'use client';

import React, { useState } from 'react';
import {
    Alert,
    Box,
    Button,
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
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useRecordMergeMoves, useRecordMergeRun } from '@/hooks/queries/useRecordMerge';
import { isMergeActive, type RecordMergeDto, type RecordMergeMove } from '@/types/recordMerge.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { FINDER_MODULE_LABEL, outlinedActionSx } from './duplicateFinderUi';
import { MergeStatusPill, MergeValue, hintSx, refName, sectionTitleSx, tableCellSx, tableHeadCellSx } from './mergeUi';

/** Snapshot keys not worth showing (ids, bookkeeping). */
const HIDDEN_SNAPSHOT_KEYS = new Set(['id', 'isDeleted', 'deletedAt', 'mergedIntoId', 'mergedAt', 'mergedBy', 'customFields', 'emails', 'nameKey', 'tradeNameKey']);

/** "primaryPostalCode" → "Primary postal code" (the snapshot holds DTO keys). */
const humanizeKey = (key: string) =>
    key
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .replace(/^./, (c) => c.toUpperCase());

/** "Opportunity.organizationId" → "Opportunity · organizationId", when the server sends no label. */
const relationText = (relation: string) => relation.replace('.', ' · ');

/** Progress of a merge running in the background (rows moved of the estimate). */
export function MergeProgress({ merge }: { merge: RecordMergeDto }) {
    if (!isMergeActive(merge.status)) return null;
    const total = Math.max(merge.estimatedRows, merge.movedRows);
    const percent = total > 0 ? Math.min(100, (merge.movedRows / total) * 100) : 0;
    return (
        <Box role="status" aria-live="polite" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
            {merge.status === 'running' && total > 0 ? (
                <LinearProgress variant="determinate" value={Math.round(percent)} sx={{ height: 6, borderRadius: 3 }} />
            ) : (
                <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
            )}
            <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>
                {merge.status === 'running' ? `Merge in progress: ${fmtCount(merge.movedRows)} of about ${fmtCount(total)} related records moved.` : 'Undo in progress.'}
            </Typography>
        </Box>
    );
}

/**
 * Merge details (DAT-02 PR 3): from the merge history and the Audit Log's "View merge". The merge's status and
 * progress, the kept record's changed fields, what moved (per link) and the merged-away record as it was.
 */
export function MergeDetailsDialog({ mergeId, showNumber = true, onClose }: { mergeId: string; showNumber?: boolean; onClose: () => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const query = useRecordMergeRun(mergeId);
    const merge = query.data;
    // The server labels each count (`related`); the raw `counts` keys are the fallback.
    const counts: [string, string, number][] = merge?.related?.length
        ? merge.related.map((r) => [r.relation, r.label, r.count])
        : Object.entries(merge?.counts ?? {})
              .filter(([, n]) => n > 0)
              .map(([relation, n]) => [relation, relationText(relation), n]);
    const snapshot = Object.entries(merge?.loserSnapshot ?? {}).filter(([key, v]) => !HIDDEN_SNAPSHOT_KEYS.has(key) && v !== null && v !== '' && typeof v !== 'object');

    return (
        <Dialog
            open
            onClose={onClose}
            fullScreen={phone}
            maxWidth="md"
            fullWidth
            aria-labelledby="merge-details-title"
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <DialogTitle id="merge-details-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5 }}>
                Merge details
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, px: { xs: 1.5, sm: 3 } }}>
                {query.isLoading ? (
                    <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        {[0, 1, 2, 3].map((i) => (
                            <Skeleton key={i} height={32} />
                        ))}
                    </Box>
                ) : query.isError || !merge ? (
                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                        {errorMessage(query.error, 'Could not load this merge.')}
                    </Alert>
                ) : (
                    <>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <MergeStatusPill status={merge.status} />
                            <Typography sx={{ flex: '1 1 240px', minWidth: 0, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                {FINDER_MODULE_LABEL[merge.module] ?? merge.module}: <strong>{refName(merge.loser, showNumber)}</strong> merged into{' '}
                                <strong>{refName(merge.survivor, showNumber)}</strong>
                            </Typography>
                        </Box>
                        <Typography sx={hintSx}>
                            By {merge.requestedByName || merge.requestedBy} on {fmtInstant(merge.createdAt) || '—'}
                            {merge.mode === 'job' ? ' · ran in the background' : ''}
                            {merge.undoneAt ? ` · undone by ${merge.undoneByName || merge.undoneBy || 'someone'} on ${fmtInstant(merge.undoneAt)}` : ''}
                        </Typography>
                        <MergeProgress merge={merge} />
                        {merge.error && (
                            <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                                {merge.error}
                            </Alert>
                        )}

                        <Box component="section" aria-label="Changed fields" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <Typography component="h3" sx={sectionTitleSx}>
                                Fields of the kept record the merge changed
                            </Typography>
                            {(merge.fields ?? []).length === 0 ? (
                                <Typography sx={hintSx}>None: the kept record kept all its values.</Typography>
                            ) : (
                                <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflowX: 'auto' }}>
                                    <Table size="small" sx={{ minWidth: 480 }}>
                                        <TableHead>
                                            <TableRow>
                                                <TableCell sx={tableHeadCellSx}>Field</TableCell>
                                                <TableCell sx={tableHeadCellSx}>Before</TableCell>
                                                <TableCell sx={tableHeadCellSx}>After</TableCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {(merge.fields ?? []).map((f) => (
                                                <TableRow key={f.key}>
                                                    <TableCell sx={{ ...tableCellSx, fontWeight: 600 }}>{f.label || f.key}</TableCell>
                                                    <TableCell sx={tableCellSx}>
                                                        <MergeValue value={f.before} />
                                                    </TableCell>
                                                    <TableCell sx={tableCellSx}>
                                                        <MergeValue value={f.after} />
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </Box>
                            )}
                        </Box>

                        <Box component="section" aria-label="Moved records" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <Typography component="h3" sx={sectionTitleSx}>
                                Moved to the kept record ({fmtCount(merge.movedRows)} rows)
                            </Typography>
                            {counts.length === 0 ? (
                                <Typography sx={hintSx}>No related records were moved.</Typography>
                            ) : (
                                <Box component="ul" sx={{ m: 0, pl: 2.5, ...hintSx }}>
                                    {counts.map(([relation, label, n]) => (
                                        <li key={relation}>
                                            {label}: {fmtCount(n)}
                                        </li>
                                    ))}
                                </Box>
                            )}
                        </Box>

                        <MovedRows mergeId={mergeId} total={merge.movedRows} />

                        {snapshot.length > 0 && (
                            <Box component="section" aria-label="Merged record" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <Typography component="h3" sx={sectionTitleSx}>
                                    The merged record as it was
                                </Typography>
                                <Box
                                    component="dl"
                                    sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 200px) minmax(0, 1fr)' }, columnGap: 2, rowGap: 0.5 }}
                                >
                                    {snapshot.map(([key, value]) => (
                                        <React.Fragment key={key}>
                                            <Box component="dt" sx={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                                {humanizeKey(key)}
                                            </Box>
                                            <Box component="dd" sx={{ m: 0, mb: { xs: 0.75, sm: 0 }, minWidth: 0 }}>
                                                <MergeValue value={value} />
                                            </Box>
                                        </React.Fragment>
                                    ))}
                                </Box>
                            </Box>
                        )}
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: { xs: 1.5, sm: 3 }, py: 1.5 }}>
                <Button onClick={onClose} variant="outlined" sx={outlinedActionSx}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}

const MOVE_KIND_LABEL: Record<RecordMergeMove['kind'], string> = {
    repoint: 'Moved',
    deleted: 'Removed (duplicate)',
    field: 'Value changed',
    json: 'Template updated',
    text: 'Name updated',
};

/** A stored value, shortened for the moved-rows table (JSON rows can be long). */
const shortValue = (value: string | null) => (value === null || value === '' ? '—' : value.length > 80 ? `${value.slice(0, 80)}…` : value);

/**
 * Every row the merge changed (the manifest: table, row, column, old and new value), loaded 200 at a time on request.
 * This is the merge's own record, so it is what an undo replays.
 */
function MovedRows({ mergeId, total }: { mergeId: string; total: number }) {
    const [open, setOpen] = useState(false);
    const moves = useRecordMergeMoves(mergeId, open);
    const items = moves.data?.pages.flatMap((p) => p.items) ?? [];
    if (total === 0) return null;
    return (
        <Box component="section" aria-label="Changed rows" sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography component="h3" sx={{ ...sectionTitleSx, flex: '1 1 200px' }}>
                    Every row the merge changed
                </Typography>
                {!open && (
                    <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => setOpen(true)}>
                        Show rows ({fmtCount(total)})
                    </Button>
                )}
            </Box>
            {open &&
                (moves.isLoading ? (
                    <Box aria-busy="true">
                        {[0, 1, 2].map((i) => (
                            <Skeleton key={i} height={28} />
                        ))}
                    </Box>
                ) : moves.isError ? (
                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                        {errorMessage(moves.error, 'Could not load the changed rows.')}
                    </Alert>
                ) : (
                    <>
                        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflowX: 'auto', maxHeight: 360, overflowY: 'auto' }}>
                            <Table size="small" stickyHeader sx={{ minWidth: 640 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell sx={tableHeadCellSx}>Change</TableCell>
                                        <TableCell sx={tableHeadCellSx}>Table · column</TableCell>
                                        <TableCell sx={tableHeadCellSx}>Row</TableCell>
                                        <TableCell sx={tableHeadCellSx}>Old</TableCell>
                                        <TableCell sx={tableHeadCellSx}>New</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {items.map((m) => (
                                        <TableRow key={m.id}>
                                            <TableCell sx={{ ...tableCellSx, whiteSpace: 'nowrap' }}>{MOVE_KIND_LABEL[m.kind] ?? m.kind}</TableCell>
                                            <TableCell sx={{ ...tableCellSx, overflowWrap: 'anywhere' }}>
                                                {m.table} · {m.column}
                                            </TableCell>
                                            <TableCell sx={{ ...tableCellSx, fontFamily: 'monospace', fontSize: '0.72rem', overflowWrap: 'anywhere' }}>{m.rowId}</TableCell>
                                            <TableCell sx={{ ...tableCellSx, overflowWrap: 'anywhere' }}>
                                                {shortValue(m.kind === 'repoint' && m.oldName ? `${m.oldValue ?? ''} (${m.oldName})` : m.oldValue)}
                                            </TableCell>
                                            <TableCell sx={{ ...tableCellSx, overflowWrap: 'anywhere' }}>{shortValue(m.newValue)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </Box>
                        {moves.hasNextPage && (
                            <Box>
                                <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => void moves.fetchNextPage()} disabled={moves.isFetchingNextPage}>
                                    {moves.isFetchingNextPage ? 'Loading…' : 'Load more'}
                                </Button>
                            </Box>
                        )}
                    </>
                ))}
            <Typography sx={hintSx}>Rows are listed as the merge logged them; an undo moves back the ones that still point at the kept record.</Typography>
        </Box>
    );
}
