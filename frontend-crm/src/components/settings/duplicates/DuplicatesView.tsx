'use client';

import React, { useCallback, useState } from 'react';
import { Box, Typography } from '@mui/material';
import JoinInnerOutlinedIcon from '@mui/icons-material/JoinInnerOutlined';
import { AppToast } from '@/components/common/AppToast';
import { DuplicateFinderView } from '@/components/record-merge/DuplicateFinderView';
import { FINDER_MODULE_SERIES } from '@/components/record-merge/duplicateFinderUi';
import { MergeHistory } from '@/components/record-merge/MergeHistory';
import { MergeResultSnackbar } from '@/components/record-merge/MergeResultSnackbar';
import { MergeUndoDialog } from '@/components/record-merge/MergeUndoDialog';
import { MergeUndoWatcher } from '@/components/record-merge/MergeUndoWatcher';
import type { MergeOutcome } from '@/components/record-merge/RecordMergeDialog';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { PillTabs, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { DismissedDuplicates } from './DismissedDuplicates';

type DuplicatesTab = 'groups' | 'dismissed' | 'history';
type Toast = { open: boolean; message: string; severity: 'success' | 'error' | 'info' };

const TABS: { key: DuplicatesTab; label: string }[] = [
    { key: 'groups', label: 'Groups' },
    { key: 'dismissed', label: 'Dismissed' },
    { key: 'history', label: 'Merge history' },
];

/**
 * Admin › Data › Duplicates (DAT-02, Jira CRM-260): every group of leads, contacts and organizations that share a
 * value under a duplicate rule, with Compare & merge (Groups); what was marked "Not duplicates" or ignored (Dismissed);
 * and every merge, with Details and Undo merge (Merge history). The only place records are merged (owner decision
 * 2026-12-04: nothing on forms, record drawers or lists).
 *
 * The page itself holds a merge's result snackbar (with its Undo) and the watchers of undos running in the background,
 * so a background merge or undo still refreshes every screen it touched when the admin switches module or tab.
 */
export function DuplicatesView() {
    const [tab, setTab] = useState<DuplicatesTab>('groups');
    const showRecordNumber = useShowRecordNumber();
    const [mergeOutcome, setMergeOutcome] = useState<MergeOutcome | null>(null);
    const [undoTarget, setUndoTarget] = useState<MergeOutcome | null>(null);
    const [undoWatches, setUndoWatches] = useState<string[]>([]);
    const [toast, setToast] = useState<Toast>({ open: false, message: '', severity: 'success' });

    const showUndoResult = useCallback((status: 'undone' | 'undo_failed') => {
        setToast(
            status === 'undone'
                ? { open: true, severity: 'success', message: 'Merge undone. Both records are back.' }
                : { open: true, severity: 'error', message: 'The undo failed. Open Details in the merge history to see why.' }
        );
    }, []);
    const watchUndo = useCallback((mergeId: string) => setUndoWatches((ids) => (ids.includes(mergeId) ? ids : [...ids, mergeId])), []);
    const undoSettled = useCallback(
        (mergeId: string, status: 'undone' | 'undo_failed') => {
            setUndoWatches((ids) => ids.filter((id) => id !== mergeId));
            showUndoResult(status);
        },
        [showUndoResult]
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, pb: 2 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <JoinInnerOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Duplicates
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        Leads, contacts and organizations that share a mobile number, email, GST Number, PAN or company name under your duplicate rules. Review
                        each group, merge two records that are the same, mark the records that are different as not duplicates, and ignore placeholder
                        values such as a reception number. Every merge can be undone from the merge history.
                    </Typography>
                </Box>
            </Box>

            <PillTabs items={TABS} value={tab} onChange={setTab} />

            {tab === 'groups' ? <DuplicateFinderView onMerged={setMergeOutcome} /> : tab === 'dismissed' ? <DismissedDuplicates /> : <MergeHistory onUndoStarted={watchUndo} />}

            {mergeOutcome && (
                <MergeResultSnackbar
                    key={mergeOutcome.mergeId}
                    outcome={mergeOutcome}
                    onClose={() => setMergeOutcome(null)}
                    onUndo={() => {
                        setUndoTarget(mergeOutcome);
                        setMergeOutcome(null);
                    }}
                />
            )}
            {undoTarget && (
                <MergeUndoDialog
                    mergeId={undoTarget.mergeId}
                    showNumber={showRecordNumber(FINDER_MODULE_SERIES[undoTarget.module])}
                    onClose={() => setUndoTarget(null)}
                    onStarted={() => watchUndo(undoTarget.mergeId)}
                    onDone={(status) => {
                        setUndoTarget(null);
                        showUndoResult(status);
                    }}
                />
            )}
            {undoWatches.map((mergeId) => (
                <MergeUndoWatcher key={mergeId} mergeId={mergeId} onSettled={(status) => undoSettled(mergeId, status)} />
            ))}
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
