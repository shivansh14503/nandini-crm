'use client';

import React, { useEffect, useRef } from 'react';
import { Alert, Box, Button, LinearProgress, Snackbar } from '@mui/material';
import { useAfterMergeChange, useRecordMergeRun } from '@/hooks/queries/useRecordMerge';
import { isMergeActive } from '@/types/recordMerge.types';
import { fmtCount } from '@/utils/formats';
import type { MergeOutcome } from './RecordMergeDialog';

/**
 * After a merge (DAT-02 PR 3): "Merged. Undo" for a merge done in the request; for one running in the background, a
 * progress snackbar that polls GET /api/record-merge/:id and turns into "Merged. Undo" (or the failure) when it ends.
 */
export function MergeResultSnackbar({ outcome, onUndo, onClose }: { outcome: MergeOutcome; onUndo: (mergeId: string) => void; onClose: () => void }) {
    const background = outcome.status === 'running';
    const run = useRecordMergeRun(background ? outcome.mergeId : null);
    const afterChange = useAfterMergeChange();
    const status = background ? (run.data?.status ?? 'running') : 'done';
    const active = isMergeActive(status);

    // A background merge refreshes the screens of every module it moved rows of once it ends.
    const refreshed = useRef(false);
    useEffect(() => {
        if (!background || active || refreshed.current || !run.data) return;
        refreshed.current = true;
        afterChange(outcome.module, [outcome.survivorId, outcome.loserId], run.data.counts);
    }, [background, active, run.data, afterChange, outcome]);

    const failed = status === 'failed';
    const total = run.data ? Math.max(run.data.estimatedRows, run.data.movedRows) : 0;
    const message = active
        ? `Merging ${outcome.loserName} into ${outcome.survivorName}${run.data && total > 0 ? `: ${fmtCount(run.data.movedRows)} of about ${fmtCount(total)} related records moved` : '…'}`
        : failed
          ? `The merge into ${outcome.survivorName} stopped${run.data?.error ? `: ${run.data.error}` : ''}. Retry or undo it from the merge history.`
          : `Merged ${outcome.loserName} into ${outcome.survivorName}.`;

    return (
        <Snackbar
            open
            autoHideDuration={active ? null : 10000}
            onClose={(_e, reason) => {
                if (reason !== 'clickaway' && !active) onClose();
            }}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            sx={{ zIndex: 2000, maxWidth: { xs: 'calc(100% - 16px)', sm: 560 } }}
        >
            <Alert
                severity={failed ? 'error' : active ? 'info' : 'success'}
                variant="filled"
                onClose={active ? undefined : onClose}
                role="status"
                sx={{ width: '100%', borderRadius: '8px', fontSize: '0.84rem', fontWeight: 600, alignItems: 'center', boxShadow: '0 4px 16px rgba(0,0,0,0.18)' }}
                action={
                    !active && !failed ? (
                        <Button
                            size="small"
                            onClick={() => onUndo(outcome.mergeId)}
                            sx={{ minHeight: 36, color: 'inherit', fontWeight: 700, textTransform: 'none', '&:hover': { backgroundColor: 'rgba(255,255,255,0.16)' } }}
                        >
                            Undo
                        </Button>
                    ) : undefined
                }
            >
                <Box sx={{ overflowWrap: 'anywhere' }}>{message}</Box>
                {active && (
                    <LinearProgress
                        variant={total > 0 ? 'determinate' : 'indeterminate'}
                        value={total > 0 && run.data ? Math.min(100, (run.data.movedRows / total) * 100) : undefined}
                        sx={{ mt: 0.75, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', '& .MuiLinearProgress-bar': { backgroundColor: '#ffffff' } }}
                    />
                )}
            </Alert>
        </Snackbar>
    );
}
