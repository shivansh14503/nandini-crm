'use client';

import React, { useState } from 'react';
import { Alert, Box, FormControlLabel, Skeleton, Switch, Typography } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { errorMessage, panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { CUSTOMER_EMAIL_SETTING_KEY, type CustomerEmailSettings } from '@/types/customerEmail.types';
import { hintSx } from './emailUi';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/**
 * Admin › Email › Outbound Email › Customer emails (COM-01, setting `email.customerEmails`): whether emails people send
 * from records go out from their own Gmail mailbox or from the company sender with their name. Saves on change.
 */
export function CustomerEmailsCard({ gmail }: { gmail: boolean }) {
    const { query, save } = useAdminSetting<CustomerEmailSettings>(CUSTOMER_EMAIL_SETTING_KEY);
    const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
    const value = query.data?.value;

    const change = (sendAsUser: boolean) => {
        if (!value) return;
        save.mutate(
            { ...value, sendAsUser },
            {
                onSuccess: () => setToast({ message: 'Customer email setting saved', error: false }),
                onError: (err) => setToast({ message: errorMessage(err, 'Could not save the setting.'), error: true }),
            }
        );
    };

    return (
        <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
            <Box sx={panelHeaderSx}>
                <Typography sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)' }}>Customer emails</Typography>
                <Typography sx={{ ...hintSx, mt: 0.25 }}>Emails people send with Send email on a lead, opportunity, quotation, contact or ticket.</Typography>
            </Box>
            <Box sx={{ p: { xs: 2, md: 2.5 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {query.isLoading && <Skeleton variant="rounded" height={48} />}
                {query.isError && <Alert severity="error">{errorMessage(query.error, 'Could not load the setting.')}</Alert>}
                {value && (
                    <FormControlLabel
                        control={<Switch size="small" checked={value.sendAsUser} disabled={save.isPending} onChange={(e) => change(e.target.checked)} />}
                        label={
                            <Box>
                                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>Send from the person&apos;s own mailbox</Typography>
                                <Typography sx={{ ...hintSx, mt: 0.25 }}>
                                    Gmail only, for people whose address is on the sender&apos;s domain: the email goes out from their mailbox and stays in their Sent folder. Off, or with SMTP: it goes
                                    out from the sender address above with the person&apos;s name, and replies go to the person.
                                </Typography>
                            </Box>
                        }
                        sx={{ alignItems: 'flex-start', ml: 0, gap: 1, '& .MuiSwitch-root': { mt: 0.25 } }}
                    />
                )}
                {value?.sendAsUser && !gmail && <Alert severity="info">Outgoing email uses SMTP, so customer emails go out from the sender address with the person&apos;s name.</Alert>}
            </Box>
            <AppToast open={Boolean(toast)} message={toast?.message ?? ''} severity={toast?.error ? 'error' : 'success'} onClose={() => setToast(null)} />
        </Box>
    );
}
