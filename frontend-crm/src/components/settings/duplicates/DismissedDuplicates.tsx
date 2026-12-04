'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Skeleton, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { AppToast } from '@/components/common/AppToast';
import { RecordLink } from '@/components/common/RecordLink';
import { DUPLICATE_MODULE_ROUTE } from '@/components/forms/duplicateMatchDisplay';
import { ConfirmDismissDialog } from '@/components/record-merge/ConfirmDismissDialog';
import { FINDER_MODULE_LABEL, FINDER_MODULE_SERIES, chipSx, hiddenRecordLabel, maskValue, outlinedActionSx } from '@/components/record-merge/duplicateFinderUi';
import { EmptyState, PillTabs, errorMessage } from '@/components/settings/form-customization/builderUi';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { useDuplicateDismissals, useUndismissDuplicates } from '@/hooks/queries/useDuplicateFinder';
import { findCrmUser } from '@/services/masterData.store';
import { FINDER_MODULES, type DuplicateDismissal, type DuplicateGroupMember, type FinderModule } from '@/types/duplicates.types';
import { fmtInstant } from '@/utils/formats';

const headCellSx = {
    fontSize: '0.68rem',
    fontWeight: 700,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
    whiteSpace: 'nowrap',
} as const;
const cellSx = { fontSize: '0.8rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-light)', verticalAlign: 'top', overflowWrap: 'anywhere' } as const;
const mutedCellSx = { ...cellSx, color: 'var(--mui-palette-text-secondary)' } as const;

/**
 * Admin › Duplicates › Dismissed (DAT-02, Data admins): the pairs marked "Not duplicates" and the values ignored, per
 * module, newest first. "Undo dismissal" lets the pair (or value) show up as possible duplicates again. Ignored
 * values are shown masked (they are phone numbers or emails).
 */
export function DismissedDuplicates() {
    const [module, setModule] = useState<FinderModule>('leads');
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <PillTabs
                items={FINDER_MODULES.map((m) => ({ key: m, label: FINDER_MODULE_LABEL[m] }))}
                value={module}
                onChange={setModule}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />
            <ModuleDismissals key={module} module={module} />
        </Box>
    );
}

function ModuleDismissals({ module }: { module: FinderModule }) {
    const query = useDuplicateDismissals(module);
    const undo = useUndismissDuplicates();
    const showRecordNumber = useShowRecordNumber();
    const showNumber = showRecordNumber(FINDER_MODULE_SERIES[module]);
    const [confirm, setConfirm] = useState<DuplicateDismissal | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const items = query.data?.pages.flatMap((p) => p.items) ?? [];
    const label = FINDER_MODULE_LABEL[module];

    if (query.isPending) return <Skeleton variant="rounded" height={220} sx={{ borderRadius: '12px' }} aria-busy="true" />;
    if (query.isError) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => void query.refetch()} disabled={query.isFetching}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load the dismissed duplicates.')}
            </Alert>
        );
    }

    return (
        <Box sx={{ borderRadius: '12px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', overflow: 'hidden', minWidth: 0 }}>
            {items.length === 0 ? (
                <EmptyState
                    icon={<VisibilityOffOutlinedIcon sx={{ fontSize: 40 }} />}
                    title="Nothing dismissed"
                    description={`${label} marked "Not duplicates" and values ignored in the finder show here, so you can undo them.`}
                />
            ) : (
                <Box sx={{ overflowX: 'auto' }}>
                    <Table size="small" sx={{ minWidth: 640 }} aria-label={`Dismissed ${label.toLowerCase()} duplicates`}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>Kind</TableCell>
                                <TableCell sx={headCellSx}>Records or value</TableCell>
                                <TableCell sx={headCellSx}>Dismissed by</TableCell>
                                <TableCell sx={headCellSx}>When</TableCell>
                                <TableCell sx={headCellSx} align="right">
                                    <Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                                        Actions
                                    </Box>
                                </TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id} hover sx={{ '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' } }}>
                                    <TableCell sx={cellSx}>
                                        <Box component="span" sx={chipSx}>
                                            {item.kind === 'pair' ? 'Not duplicates' : 'Ignored value'}
                                        </Box>
                                    </TableCell>
                                    <TableCell sx={cellSx}>
                                        {item.kind === 'pair' ? <PairRecords module={module} item={item} showNumber={showNumber} /> : <IgnoredValue item={item} />}
                                    </TableCell>
                                    <TableCell sx={mutedCellSx}>{item.dismissedByName || findCrmUser(item.dismissedBy)?.name || item.dismissedBy}</TableCell>
                                    <TableCell sx={{ ...mutedCellSx, whiteSpace: 'nowrap' }}>{fmtInstant(item.dismissedAt)}</TableCell>
                                    <TableCell sx={cellSx} align="right">
                                        <Button variant="outlined" size="small" disabled={undo.isPending} onClick={() => setConfirm(item)} sx={{ ...outlinedActionSx, whiteSpace: 'nowrap' }}>
                                            Undo dismissal
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </Box>
            )}
            {query.hasNextPage && (
                <Box sx={{ p: 1.5, display: 'flex', justifyContent: 'center', borderTop: '1px solid var(--mui-palette-border-light)' }}>
                    <Button variant="outlined" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} sx={outlinedActionSx}>
                        {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                </Box>
            )}

            <ConfirmDismissDialog
                open={Boolean(confirm)}
                title="Undo this dismissal?"
                confirmLabel="Undo dismissal"
                tone="primary"
                busy={undo.isPending}
                onClose={() => setConfirm(null)}
                onConfirm={() => {
                    if (!confirm) return;
                    undo.mutate(confirm.id, {
                        onSuccess: () => {
                            setConfirm(null);
                            setToast({ open: true, severity: 'success', message: 'Dismissal undone. The records show up as possible duplicates again.' });
                        },
                        onError: (err) => setToast({ open: true, severity: 'error', message: errorMessage(err, 'Could not undo the dismissal.') }),
                    });
                }}
            >
                {confirm?.kind === 'value'
                    ? 'Records sharing this value group together again under its rule in the finder.'
                    : 'These two records show up as possible duplicates of each other again in the finder.'}
            </ConfirmDismissDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}

function PairRecords({ module, item, showNumber }: { module: FinderModule; item: DuplicateDismissal; showNumber: boolean }) {
    const members: DuplicateGroupMember[] = item.records ?? [];
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            {members.map((m, index) =>
                m.visible && m.id ? (
                    // Opens in a new tab, so the Dismissed list keeps its place.
                    <RecordLink
                        key={m.id}
                        href={DUPLICATE_MODULE_ROUTE[module](m.id)}
                        onOpen={() => window.open(DUPLICATE_MODULE_ROUTE[module](m.id!), '_blank', 'noopener')}
                        sx={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', minHeight: 24 }}
                    >
                        {[showNumber ? m.code : null, m.name].filter(Boolean).join(' · ') || `Record ${index + 1}`}
                    </RecordLink>
                ) : (
                    <Typography key={`hidden-${index}`} component="span" sx={{ fontSize: '0.78rem', fontStyle: 'italic', color: 'var(--mui-palette-text-secondary)' }}>
                        {hiddenRecordLabel(module)}
                    </Typography>
                ),
            )}
            {item.ruleLabel && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>From “{item.ruleLabel}”</Typography>}
        </Box>
    );
}

function IgnoredValue({ item }: { item: DuplicateDismissal }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            <Typography component="span" sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)', fontFamily: 'monospace' }}>
                {maskValue(item.value) || 'A value'}
            </Typography>
            <Typography component="span" sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                Under “{item.ruleLabel || item.ruleId || 'a rule'}”
            </Typography>
        </Box>
    );
}
