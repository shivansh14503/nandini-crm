'use client';

import React, { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { solidButtonSx } from '@/components/profile/profileUi';
import { useStartUserTransfer } from '@/hooks/queries/useUserAdmin';
import type { MassActionDto } from '@/types/massActions.types';
import type { AdminUserDto } from '@/types/userAdmin.types';
import { LeaverTransferForm, leaverOwnerErrors, transferSummaryText, useLeaverTransfer, useOwnerName } from './LeaverTransferForm';
import { phoneDialogPaperSx, userLabel } from './userAdminUi';

/**
 * "Transfer records" (row menu of an inactive user, SEC-11a): moves their records to new owners in one background run.
 * Mount with a `key` per user so it starts fresh.
 */
export function TransferRecordsDialog({ user, onClose, onStarted }: { user: AdminUserDto | null; onClose: () => void; onStarted: (run: MassActionDto, user: AdminUserDto) => void }) {
    const start = useStartUserTransfer();
    const transfer = useLeaverTransfer(user?.id ?? null, Boolean(user));
    const nameOf = useOwnerName(user?.username ?? '');
    const [error, setError] = useState('');
    const name = user ? userLabel(user) : '';
    const summary = transferSummaryText(transfer, nameOf);

    const submit = async () => {
        if (!user || !transfer.body) return;
        setError('');
        try {
            onStarted(await start.mutateAsync({ id: user.id, body: transfer.body }), user);
        } catch (err) {
            const ownerErrors = leaverOwnerErrors(err);
            if (Object.keys(ownerErrors).length > 0) {
                transfer.setDraft({ ...transfer.draft, perModule: true });
                transfer.setOwnerErrors(ownerErrors);
                return;
            }
            setError(errorMessage(err, 'Could not start moving the records.'));
        }
    };

    return (
        <Dialog
            open={Boolean(user)}
            onClose={start.isPending ? undefined : onClose}
            maxWidth="sm"
            fullWidth
            aria-labelledby="transfer-records-title"
            slotProps={{ paper: { sx: phoneDialogPaperSx } }}
        >
            <DialogTitle id="transfer-records-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                Transfer {name}&apos;s records
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                    The new owners get them as if you changed each record: the record rules and your access apply, and each change is in the audit log. It runs in the
                    background; follow it in their user drawer.
                </Typography>
                <LeaverTransferForm state={transfer} leaverName={name} leaverUsername={user?.username ?? ''} disabled={start.isPending} />
                {summary && <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>This will {summary}.</Typography>}
                {error && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={start.isPending} sx={{ ...secondaryButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    onClick={() => void submit()}
                    disabled={start.isPending || !transfer.valid}
                    startIcon={start.isPending ? <CircularProgress size={14} color="inherit" /> : undefined}
                    sx={{ ...solidButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}
                >
                    Move records
                </Button>
            </DialogActions>
        </Dialog>
    );
}
