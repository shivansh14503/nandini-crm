'use client';

import { useEffect } from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';
import { GmailSendingForm } from '@/components/profile/GmailSendingForm';
import { useMyMailbox, useMyProfile } from '@/hooks/queries/useProfile';

/** "Step 2 of 2" and the like above a setup step's heading. */
export function SetupStepLabel({ step, of }: { step: number; of: number }) {
    return (
        <Typography sx={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--crm-text-blue-700)', mb: 0.5 }}>
            Step {step} of {of}
        </Typography>
    );
}

/**
 * New-user setup, step 2 (CRM-615): right after a new user chose their password (and is signed in), offer to connect
 * their Gmail so the emails they send from records go out from it. Optional: "Skip for now" opens the CRM, and My
 * Profile › Connected accounts › Gmail sending has the same form for later. Skipped on its own when the server can't
 * keep app passwords, or when a Gmail is already connected.
 */
export function GmailSetupStep({ onDone }: { onDone: () => void }) {
    const mailbox = useMyMailbox();
    const profile = useMyProfile();
    const data = mailbox.data;
    const nothingToAsk = mailbox.isError || (data && (!data.available || data.email !== null));

    useEffect(() => {
        if (nothingToAsk) onDone();
    }, [nothingToAsk, onDone]);

    if (!data || nothingToAsk || profile.isPending) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5, py: 4 }} aria-live="polite">
                <CircularProgress size={28} sx={{ color: 'var(--crm-text-blue-600)' }} />
                <Typography sx={{ fontSize: '14px', color: 'var(--mui-palette-text-secondary)' }}>Signing you in…</Typography>
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <SetupStepLabel step={2} of={2} />
                <Typography component="h1" sx={{ fontSize: '22px', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                    Send emails from your Gmail
                </Typography>
                <Typography sx={{ fontSize: '14px', color: 'var(--mui-palette-text-secondary)', mt: 0.5, lineHeight: 1.6 }}>
                    Your password is set. Connect your Gmail so the emails you send to customers from the CRM come from your own address. You can skip this and do it later.
                </Typography>
            </Box>
            <GmailSendingForm
                initialEmail={profile.data?.email ?? ''}
                onSaved={onDone}
                onCancel={onDone}
                cancelLabel="Skip for now"
                cancelAlwaysEnabled
                note={
                    <Typography sx={{ fontSize: '12px', color: 'var(--mui-palette-text-muted)', lineHeight: 1.5 }}>
                        You can add or change it any time on My Profile › Connected accounts › Gmail sending.
                    </Typography>
                }
            />
        </Box>
    );
}
