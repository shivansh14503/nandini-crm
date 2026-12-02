'use client';

import React, { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { solidButtonSx } from '@/components/profile/profileUi';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import type { AdminUserDto } from '@/types/userAdmin.types';
import { phoneDialogPaperSx, userLabel } from './userAdminUi';

/**
 * Admin › Users › row menu › "Sign in as" (SEC-11c): confirms, then this browser's session becomes the user's for up to
 * an hour and the app reloads on their dashboard (AuthContext `startImpersonation`). A refusal (inactive, Invited, not
 * allowed to manage them, session store down) is shown here and nothing changes. Mount with a `key` per user.
 */
export function SignInAsDialog({ user, onClose }: { user: AdminUserDto | null; onClose: () => void }) {
    const { startImpersonation } = useAuth();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const name = user ? userLabel(user) : '';
    const firstName = user?.firstName?.trim() || name;

    const submit = async () => {
        if (!user || busy) return;
        setBusy(true);
        setError(null);
        try {
            // On success the app loads the dashboard as them; the dialog stays busy until the page goes.
            await startImpersonation(user.id);
        } catch (err) {
            setError(errorMessage(err, `Could not sign in as ${name}.`));
            setBusy(false);
        }
    };

    return (
        <Dialog
            open={Boolean(user)}
            onClose={busy ? undefined : onClose}
            maxWidth="xs"
            fullWidth
            aria-labelledby="sign-in-as-title"
            slotProps={{ paper: { sx: phoneDialogPaperSx } }}
        >
            <DialogTitle id="sign-in-as-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                Sign in as {name}?
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-700)', lineHeight: 1.55, overflowWrap: 'anywhere' }}>
                    You&apos;ll see the CRM as they do for up to an hour. Everything you do is saved as them and recorded under your name in the Audit Log.
                </Typography>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                    Meetings you create send real invitations from their calendar. You can&apos;t change their password or profile.
                </Typography>
                {error && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={busy} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    onClick={() => void submit()}
                    disabled={busy}
                    startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
                    sx={{ ...solidButtonSx, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                >
                    {busy ? 'Signing in…' : `Sign in as ${firstName}`}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
