'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Collapse, LinearProgress, Skeleton, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { MassStatusPill } from '@/components/settings/mass-update/MassStatusPill';
import { detailRecordLabel, formatWhen, runModules } from '@/components/settings/mass-update/massUpdateUi';
import { useCancelUserTransfer, useUserTransfer } from '@/hooks/queries/useUserAdmin';
import { ApiClientError } from '@/services/apiClient';
import { notifyCrmUpdate } from '@/services/crmSync';
import { isMassActionActive, type MassActionDto } from '@/types/massActions.types';
import type { AdminUserDto } from '@/types/userAdmin.types';
import { fmtCount } from '@/utils/formats';
import { TransferRecordsDialog } from './TransferRecordsDialog';
import { userLabel } from './userAdminUi';

const hintSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;

const KIND_COLOR = { failed: 'var(--mui-palette-error-main)', skipped: 'var(--crm-amber-700)' } as const;

/**
 * "Record transfer" in the drawer of an inactive user (SEC-11a): the latest move of their records, live while it runs
 * (progress, moved / skipped / failed, Cancel), with the skipped and failed records; "Transfer records" starts one.
 */
export function UserTransferProgress({ user, lockedReason }: { user: AdminUserDto; lockedReason: string | null }) {
    const query = useUserTransfer(user.id);
    const cancel = useCancelUserTransfer();
    const [showDetails, setShowDetails] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [cancelError, setCancelError] = useState('');
    const none = query.error instanceof ApiClientError && query.error.status === 404;
    const run: MassActionDto | null = none ? null : (query.data ?? null);
    const active = run ? isMassActionActive(run) : false;

    // When a run seen here ends: refresh the open lists of every module it may have changed.
    const seenActive = useRef<string | null>(null);
    useEffect(() => {
        if (!run) return;
        if (isMassActionActive(run)) seenActive.current = run.id;
        else if (seenActive.current === run.id) {
            seenActive.current = null;
            for (const m of runModules(run.module)) notifyCrmUpdate(`/api/${m}`);
        }
    }, [run]);

    const startButton = !lockedReason && !active && (
        <Button size="small" variant="outlined" onClick={() => setDialogOpen(true)} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
            {run ? 'Transfer again' : 'Transfer records'}
        </Button>
    );

    let body: React.ReactNode;
    if (query.isLoading) {
        body = <Skeleton variant="rounded" height={72} />;
    } else if (!run) {
        body = query.isError && !none ? (
            <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                {errorMessage(query.error, 'Could not load the record transfer.')}
            </Alert>
        ) : (
            <Typography sx={hintSx}>Their records haven&apos;t been moved. They keep {userLabel(user)} as owner until you transfer them.</Typography>
        );
    } else {
        const percent = run.total > 0 ? Math.min(100, (run.processed / run.total) * 100) : 0;
        const details = run.details ?? [];
        const notListed = run.skipped + run.failed - details.length;
        body = (
            <Box
                role="status"
                aria-live="polite"
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                    p: 1.5,
                    minWidth: 0,
                    border: '1px solid var(--mui-palette-border-main)',
                    borderRadius: '10px',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <MassStatusPill status={run.status} />
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' }}>
                        {run.summary}
                    </Typography>
                    {active && (
                        <Button
                            size="small"
                            variant="outlined"
                            disabled={cancel.isPending || run.cancelRequested}
                            onClick={() => {
                                setCancelError('');
                                cancel.mutate(user.id, { onError: (err) => setCancelError(errorMessage(err, 'Could not cancel the transfer.')) });
                            }}
                            sx={{ ...secondaryButtonSx, minHeight: 36 }}
                        >
                            {run.cancelRequested ? 'Stopping…' : 'Cancel'}
                        </Button>
                    )}
                </Box>
                {active &&
                    (run.status === 'queued' ? (
                        <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
                    ) : (
                        <LinearProgress variant="determinate" value={Math.round(percent)} aria-label="Records moved" sx={{ height: 6, borderRadius: 3 }} />
                    ))}
                <Typography sx={hintSx}>
                    {fmtCount(run.processed)} of {fmtCount(run.total)} done: {fmtCount(run.succeeded)} moved · {fmtCount(run.skipped)} skipped · {fmtCount(run.failed)} failed.
                    Started {formatWhen(run.startedAt ?? run.createdAt)} by {run.requestedByName || run.requestedBy}
                    {run.finishedAt ? `, finished ${formatWhen(run.finishedAt)}` : ''}.
                </Typography>
                {run.message && (
                    <Alert severity={run.status === 'failed' ? 'error' : 'info'} sx={{ py: 0, fontSize: '0.8rem' }}>
                        {run.message}
                    </Alert>
                )}
                {cancelError && (
                    <Alert severity="error" sx={{ py: 0, fontSize: '0.8rem' }}>
                        {cancelError}
                    </Alert>
                )}
                {details.length > 0 && (
                    <Box>
                        <Button
                            size="small"
                            variant="text"
                            onClick={() => setShowDetails((v) => !v)}
                            aria-expanded={showDetails}
                            endIcon={<ExpandMoreRoundedIcon sx={{ transform: showDetails ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                            sx={{
                                textTransform: 'none',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                minHeight: 32,
                                color: 'var(--crm-text-blue-700)',
                                '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                            }}
                        >
                            {showDetails ? 'Hide details' : `Show details (${fmtCount(run.skipped + run.failed)})`}
                        </Button>
                        <Collapse in={showDetails} unmountOnExit>
                            <Box component="ul" sx={{ m: 0, mt: 0.5, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 0.5, maxHeight: 280, overflowY: 'auto' }}>
                                {details.map((d, i) => (
                                    <Box
                                        component="li"
                                        key={`${d.id}-${i}`}
                                        sx={{ fontSize: '0.78rem', lineHeight: 1.45, color: 'var(--crm-slate-700)', overflowWrap: 'anywhere', borderTop: i === 0 ? 'none' : '1px solid var(--mui-palette-border-light)', pt: i === 0 ? 0 : 0.5 }}
                                    >
                                        <Box component="span" sx={{ fontWeight: 700, color: KIND_COLOR[d.kind] }}>
                                            {d.kind === 'failed' ? 'Failed' : 'Skipped'}
                                        </Box>{' '}
                                        {detailRecordLabel(d)}: {d.reason}
                                    </Box>
                                ))}
                            </Box>
                            {notListed > 0 && <Typography sx={{ ...hintSx, mt: 0.5 }}>{fmtCount(notListed)} more are counted but not listed (the first 500 are kept).</Typography>}
                        </Collapse>
                    </Box>
                )}
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            {body}
            {startButton ? <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>{startButton}</Box> : null}
            <TransferRecordsDialog
                key={dialogOpen ? 'open' : 'closed'}
                user={dialogOpen ? user : null}
                onClose={() => setDialogOpen(false)}
                onStarted={() => setDialogOpen(false)}
            />
        </Box>
    );
}
