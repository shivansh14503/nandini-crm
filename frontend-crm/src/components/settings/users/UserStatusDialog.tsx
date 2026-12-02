'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useActivateAdminUser, useDeactivateAdminUser } from '@/hooks/queries/useUserAdmin';
import type { AdminUserDto, DeactivateResult } from '@/types/userAdmin.types';
import { solidButtonSx } from '@/components/profile/profileUi';
import { SwitchRow } from '@/components/common/SwitchRow';
import { LeaverTransferForm, leaverOwnerErrors, transferSummaryText, useLeaverTransfer, useOwnerName } from './LeaverTransferForm';
import { phoneDialogPaperSx, userLabel } from './userAdminUi';

const dangerButtonSx = {
    ...primaryButtonSx,
    color: '#ffffff',
    // --crm-fill-red-* stays a deep red in both schemes, so white text stays readable (error-dark turns pale in dark mode).
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
    '&.Mui-disabled': { background: 'var(--mui-palette-background-hover)', color: 'var(--mui-palette-text-muted)' },
} as const;

/**
 * Confirms Deactivate / Activate. Deactivating is two steps: who takes over their records (SEC-11a: one background
 * run, or "don't move"), then the confirmation. It signs the person out of every session and stops new sign-ins; their
 * direct reports stay as they are. Mount with a `key` per user so it starts fresh.
 */
export function UserStatusDialog({
    user,
    onClose,
    onDone,
}: {
    user: AdminUserDto | null;
    onClose: () => void;
    /** `transfer` / `transferError` are null for an activation and for a deactivation without a transfer. */
    onDone: (result: DeactivateResult, action: 'deactivate' | 'activate') => void;
}) {
    const deactivate = useDeactivateAdminUser();
    const activate = useActivateAdminUser();
    const [error, setError] = useState('');
    const action: 'deactivate' | 'activate' = user?.isActive ? 'deactivate' : 'activate';
    const pending = deactivate.isPending || activate.isPending;
    const name = user ? userLabel(user) : '';

    // Step 1 "Their records": shown while their records load, when they own any, or when they could not be counted.
    const transfer = useLeaverTransfer(user?.id ?? null, Boolean(user) && action === 'deactivate');
    const nameOf = useOwnerName(user?.username ?? '');
    const [step, setStep] = useState<'records' | 'confirm'>('records');
    const [moveChoice, setMoveChoice] = useState<boolean | null>(null);
    // On by default only when the admin may move something (edit rights on a module they own records in).
    const move = moveChoice ?? transfer.canMoveAny;
    const showRecordsStep = action === 'deactivate' && (transfer.records.isLoading || transfer.hasRecords || transfer.records.isError);
    const shownStep = showRecordsStep ? step : 'confirm';
    const moving = move && transfer.hasRecords ? transfer.body : null;
    const summary = moving ? transferSummaryText(transfer, nameOf) : null;
    // Next: their records are counted, and either nothing moves or every moving module has a new owner.
    const recordsStepDone = !transfer.records.isLoading && (!move || !transfer.hasRecords || transfer.valid);

    const confirm = async () => {
        if (!user) return;
        setError('');
        try {
            if (action === 'deactivate') {
                onDone(await deactivate.mutateAsync({ id: user.id, transfer: moving ?? undefined }), action);
            } else {
                onDone({ ...(await activate.mutateAsync(user.id)), transfer: null, transferError: null }, action);
            }
        } catch (err) {
            const ownerErrors = action === 'deactivate' && moving ? leaverOwnerErrors(err) : {};
            if (Object.keys(ownerErrors).length > 0) {
                // A new owner was refused before anyone was deactivated: back to the owners, with the reason on the module.
                transfer.setDraft({ ...transfer.draft, perModule: true });
                transfer.setOwnerErrors(ownerErrors);
                setStep('records');
                return;
            }
            setError(errorMessage(err, action === 'deactivate' ? 'Could not deactivate the user.' : 'Could not activate the user.'));
        }
    };

    return (
        <Dialog
            open={Boolean(user)}
            onClose={pending ? undefined : onClose}
            maxWidth={action === 'deactivate' ? 'sm' : 'xs'}
            fullWidth
            aria-labelledby="user-status-title"
            slotProps={{ paper: { sx: phoneDialogPaperSx } }}
        >
            <DialogTitle id="user-status-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                {action === 'deactivate' ? `Deactivate ${name}?` : `Activate ${name}?`}
                {showRecordsStep && (
                    <Typography component="span" sx={{ display: 'block', fontSize: '0.75rem', fontWeight: 500, color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        Step {shownStep === 'records' ? 1 : 2} of 2: {shownStep === 'records' ? 'Their records' : 'Confirm'}
                    </Typography>
                )}
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                {action === 'deactivate' && shownStep === 'records' ? (
                    <>
                        {transfer.hasRecords && (
                            <SwitchRow
                                checked={move}
                                onChange={setMoveChoice}
                                disabled={pending}
                                label="Move their records to someone else"
                                hint="Runs in the background after the deactivation. Off: their records keep them as owner."
                            />
                        )}
                        {(move || !transfer.hasRecords) && (
                            <LeaverTransferForm state={transfer} leaverName={name} leaverUsername={user?.username ?? ''} disabled={pending} />
                        )}
                        {move && transfer.hasRecords && !transfer.valid && (
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                                {transfer.movableModules === 0
                                    ? transfer.draft.scope === 'open' && transfer.movableInAll > 0
                                        ? 'No open records you can move. Pick “All records”, or turn off “Move their records”.'
                                        : 'You can’t move any of their records (you need edit rights on those modules). Turn off “Move their records”.'
                                    : transfer.draft.owner || transfer.draft.perModule
                                      ? `Pick a new owner for every module that moves, or “Keep with ${name}”.`
                                      : 'Pick who takes over, or turn off “Move their records”.'}
                            </Typography>
                        )}
                    </>
                ) : action === 'deactivate' ? (
                    <>
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                            They are <strong>signed out of every session now</strong> and can&apos;t sign in until they are activated again.
                        </Typography>
                        <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: '0.82rem', lineHeight: 1.5 }}>
                            <li>{summary ? `Then ${summary}.` : 'Their records keep them as owner.'}</li>
                            <li>
                                {user && user.directReportsCount > 0
                                    ? `${user.directReportsCount} ${user.directReportsCount === 1 ? 'person still reports' : 'people still report'} to them; change their manager when you can.`
                                    : 'Nobody reports to them.'}
                            </li>
                            <li>They are no longer offered as an assignee, and their email is free for someone else.</li>
                        </Box>
                    </>
                ) : (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                        {user?.invitePending
                            ? 'They are offered as an assignee again. They still have to set their password from an invite link: use “Resend invite” afterwards (links sent before the deactivation no longer work).'
                            : 'They can sign in again with their current password and are offered as an assignee again.'}
                    </Typography>
                )}
                {error && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                {showRecordsStep && shownStep === 'confirm' && (
                    <Button variant="outlined" onClick={() => setStep('records')} disabled={pending} sx={{ ...secondaryButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' }, mr: { sm: 'auto' } }}>
                        Back
                    </Button>
                )}
                <Button variant="outlined" onClick={onClose} disabled={pending} sx={{ ...secondaryButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                {shownStep === 'records' ? (
                    <Button
                        variant="contained"
                        onClick={() => {
                            setError('');
                            setStep('confirm');
                        }}
                        disabled={!recordsStepDone}
                        sx={{ ...solidButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}
                    >
                        Next
                    </Button>
                ) : (
                    <Button
                        variant="contained"
                        onClick={() => void confirm()}
                        disabled={pending}
                        startIcon={pending ? <CircularProgress size={14} color="inherit" /> : undefined}
                        sx={{ ...(action === 'deactivate' ? dangerButtonSx : solidButtonSx), minHeight: 36, flex: { xs: 1, sm: 'none' } }}
                    >
                        {action === 'deactivate' ? (moving ? 'Deactivate and move records' : 'Deactivate') : 'Activate'}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
