'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDeleteAdminUser } from '@/hooks/queries/useUserAdmin';
import type { AdminUserDto } from '@/types/userAdmin.types';
import { fmtCount } from '@/utils/formats';
import { useLeaverTransfer } from './LeaverTransferForm';
import { dangerButtonSx, phoneDialogPaperSx, userLabel } from './userAdminUi';

/**
 * Confirms "Delete user" for a deactivated user (CRM-465). Only a user who owns no records can go: while they own any,
 * the dialog lists them and points to "Transfer records" (the server refuses with USER_HAS_RECORDS too). Mount with a
 * `key` per user so it starts fresh.
 */
export function DeleteUserDialog({
    user,
    onClose,
    onDeleted,
    onTransfer,
}: {
    user: AdminUserDto | null;
    onClose: () => void;
    onDeleted: (user: AdminUserDto) => void;
    /** Opens "Transfer records" for the same user. */
    onTransfer: (user: AdminUserDto) => void;
}) {
    const remove = useDeleteAdminUser();
    const [error, setError] = useState('');
    const transfer = useLeaverTransfer(user?.id ?? null, Boolean(user));
    const name = user ? userLabel(user) : '';
    const loading = transfer.records.isLoading;
    const owned = transfer.modules;
    const blocked = loading || transfer.records.isError || owned.length > 0;

    const confirm = async () => {
        if (!user) return;
        setError('');
        try {
            await remove.mutateAsync(user.id);
            onDeleted(user);
        } catch (err) {
            setError(errorMessage(err, 'Could not delete the user.'));
        }
    };

    return (
        <Dialog
            open={Boolean(user)}
            onClose={remove.isPending ? undefined : onClose}
            maxWidth="xs"
            fullWidth
            aria-labelledby="delete-user-title"
            slotProps={{ paper: { sx: phoneDialogPaperSx } }}
        >
            <DialogTitle id="delete-user-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                Delete {name}?
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                {loading ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <CircularProgress size={16} />
                        <Typography sx={{ fontSize: '0.85rem' }}>Checking their records…</Typography>
                    </Box>
                ) : transfer.records.isError ? (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {errorMessage(transfer.records.error, 'Could not check their records.')}
                    </Alert>
                ) : owned.length > 0 ? (
                    <>
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                            They still own records. Move them to someone else first, then delete the user.
                        </Typography>
                        <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: '0.82rem', lineHeight: 1.5 }}>
                            {owned.map((m) => (
                                <li key={m.module}>
                                    {m.label}: {fmtCount(m.all + (m.series ?? 0))}
                                </li>
                            ))}
                        </Box>
                    </>
                ) : (
                    <>
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                            The account is <strong>removed for good</strong>. This can&apos;t be undone.
                        </Typography>
                        <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: '0.82rem', lineHeight: 1.5 }}>
                            <li>They own no records.</li>
                            <li>History and the audit log keep showing their name.</li>
                            <li>Their notifications, saved filters and group memberships go with them.</li>
                        </Box>
                    </>
                )}
                {error && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={remove.isPending} sx={{ ...secondaryButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                {owned.length > 0 && user ? (
                    <Button variant="outlined" onClick={() => onTransfer(user)} sx={{ ...secondaryButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}>
                        Transfer records
                    </Button>
                ) : (
                    <Button
                        variant="contained"
                        onClick={() => void confirm()}
                        disabled={blocked || remove.isPending}
                        startIcon={remove.isPending ? <CircularProgress size={14} color="inherit" /> : undefined}
                        sx={{ ...dangerButtonSx, minHeight: 36, flex: { xs: 1, sm: 'none' } }}
                    >
                        Delete user
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
