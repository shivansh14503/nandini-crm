'use client';

import React from 'react';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import { secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { isMassActionActive, type MassActionDto } from '@/types/massActions.types';
import { fmtCount } from '@/utils/formats';
import { countOf, hintSx, moduleLabel, sectionTitleSx } from './massUpdateUi';
import { MassStatusPill } from './MassStatusPill';

export interface MassRunCardProps {
    run: MassActionDto;
    onCancel: () => void;
    cancelling: boolean;
    onDetails: () => void;
    onDismiss: () => void;
}

/** The run in progress (or just finished): live progress bar, counts, Cancel; then the outcome and Details. */
export function MassRunCard({ run, onCancel, cancelling, onDetails, onDismiss }: MassRunCardProps) {
    const active = isMassActionActive(run);
    const percent = run.total > 0 ? Math.min(100, (run.processed / run.total) * 100) : 0;
    const hasDetails = run.skipped + run.failed > 0;

    return (
        <Box
            role="status"
            aria-live="polite"
            sx={{ ...surfaceSx, p: { xs: 1.75, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ ...sectionTitleSx, flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' }}>
                    {moduleLabel(run.module)}: {run.summary}
                </Typography>
                <MassStatusPill status={run.status} />
                {active ? (
                    <Button size="small" variant="outlined" sx={secondaryButtonSx} disabled={cancelling || run.cancelRequested} onClick={onCancel}>
                        {run.cancelRequested ? 'Stopping…' : 'Cancel run'}
                    </Button>
                ) : (
                    <>
                        {hasDetails && (
                            <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={onDetails}>
                                Details
                            </Button>
                        )}
                        <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={onDismiss}>
                            Close
                        </Button>
                    </>
                )}
            </Box>
            {active &&
                (run.status === 'queued' ? (
                    <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
                ) : (
                    <LinearProgress variant="determinate" value={Math.round(percent)} sx={{ height: 6, borderRadius: 3 }} />
                ))}
            {run.message && (
                <Alert severity={run.status === 'failed' ? 'error' : 'info'} sx={{ py: 0, fontSize: '0.8rem' }}>
                    {run.message}
                </Alert>
            )}
            <Typography sx={hintSx}>
                {fmtCount(run.processed)} of {countOf(run.module, run.total)} done: {fmtCount(run.succeeded)} changed · {fmtCount(run.skipped)} skipped ·{' '}
                {fmtCount(run.failed)} failed. Started by {run.requestedByName || run.requestedBy}.
                {active ? ' You can leave this page; the run carries on.' : ''}
            </Typography>
        </Box>
    );
}
