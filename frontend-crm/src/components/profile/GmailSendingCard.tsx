'use client';

import { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Skeleton, Typography } from '@mui/material';
import ForwardToInboxOutlinedIcon from '@mui/icons-material/ForwardToInboxOutlined';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import WifiTetheringRoundedIcon from '@mui/icons-material/WifiTetheringRounded';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { StatusChip } from '@/components/settings/integrations/integrationUi';
import { useMyMailbox, useMyProfile, useRemoveMailbox, useTestMailbox } from '@/hooks/queries/useProfile';
import type { UserMailboxDto } from '@/types/profile.types';
import { GmailSendingForm } from './GmailSendingForm';
import type { Notify } from './ProfileView';
import { AgoInSentence, cardButtonLayoutSx, ProfileCard, ProfileNote } from './profileUi';

const removeButtonSx = {
    ...secondaryButtonSx,
    ...cardButtonLayoutSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

function statusOf(mailbox: UserMailboxDto): { tone: 'success' | 'warning' | 'error'; label: string } {
    if (mailbox.needsPassword) return { tone: 'warning', label: 'Enter the app password again' };
    if (mailbox.lastTestOk === false) return { tone: 'error', label: 'Sign-in failed' };
    return { tone: 'success', label: 'Connected' };
}

/**
 * My Profile › Connected accounts › Gmail sending (CRM-615): the user's own Gmail address and Google app password, so
 * the emails they send from a lead, opportunity, quotation, contact or ticket go out from their Gmail. New users are
 * offered the same form as an optional step right after choosing their password; this is where they add it later.
 * Test signs in again; Change replaces the address or app password; Remove goes back to the company sender.
 */
export function GmailSendingCard({ notify, readOnly = false }: { notify: Notify; readOnly?: boolean }) {
    const mailbox = useMyMailbox();
    const profile = useMyProfile();
    const test = useTestMailbox();
    const remove = useRemoveMailbox();
    const [editing, setEditing] = useState(false);
    const data = mailbox.data;
    const busy = test.isPending || remove.isPending;

    const onTest = async () => {
        try {
            const result = await test.mutateAsync();
            notify(result.message, result.ok ? 'success' : 'error');
        } catch (err) {
            notify(errorMessage(err, 'Could not check your Gmail.'), 'error');
        }
    };

    const onRemove = async () => {
        try {
            await remove.mutateAsync();
            setEditing(false);
            notify('Gmail removed. Your emails go out from the company address again.');
        } catch (err) {
            notify(errorMessage(err, 'Could not remove your Gmail.'), 'error');
        }
    };

    const onSaved = (message: string) => {
        setEditing(false);
        notify(message);
    };

    let body: React.ReactNode;
    if (mailbox.isPending) {
        body = <Skeleton variant="rounded" height={120} />;
    } else if (mailbox.isError || !data) {
        body = <Alert severity="error">{errorMessage(mailbox.error, 'Could not load your Gmail setting.')}</Alert>;
    } else if (!data.available && !data.email) {
        body = <ProfileNote tone="warning">Gmail sending isn’t available on this server yet. Ask your administrator to turn it on.</ProfileNote>;
    } else if (!data.email || editing) {
        body = (
            <GmailSendingForm
                key={data.email ?? 'new'}
                initialEmail={data.email ?? profile.data?.email ?? ''}
                savedEmail={data.needsPassword ? null : data.email}
                saveLabel={data.email ? 'Save changes' : 'Connect Gmail'}
                onCancel={data.email ? () => setEditing(false) : undefined}
                cancelAlwaysEnabled={Boolean(data.email)}
                onSaved={onSaved}
                note={
                    data.email ? undefined : (
                        <ProfileNote>Until you connect it, your emails go out from the company address with replies coming to you.</ProfileNote>
                    )
                }
            />
        );
    } else {
        const status = statusOf(data);
        body = (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', minWidth: 0 }}>{data.email}</Typography>
                    <StatusChip tone={status.tone}>{status.label}</StatusChip>
                </Box>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55, overflowWrap: 'anywhere' }}>
                    {data.needsPassword ? (
                        'The saved app password can no longer be read on the server, so your emails go out from the company address. Choose Change and enter it again.'
                    ) : data.lastTestOk === false ? (
                        data.lastTestMessage
                    ) : (
                        <>
                            Emails you send from records go out from this address.
                            {data.lastTestAt && (
                                <>
                                    {' '}
                                    Last checked <AgoInSentence iso={data.lastTestAt} />.
                                </>
                            )}
                        </>
                    )}
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <Button
                        variant="outlined"
                        startIcon={remove.isPending ? <CircularProgress size={14} /> : <DeleteOutlinedIcon />}
                        onClick={() => void onRemove()}
                        disabled={busy || readOnly}
                        sx={removeButtonSx}
                    >
                        Remove
                    </Button>
                    <Button
                        variant="outlined"
                        startIcon={test.isPending ? <CircularProgress size={14} /> : <WifiTetheringRoundedIcon />}
                        onClick={() => void onTest()}
                        disabled={busy || readOnly || data.needsPassword}
                        sx={{ ...secondaryButtonSx, ...cardButtonLayoutSx }}
                    >
                        {test.isPending ? 'Checking…' : 'Test connection'}
                    </Button>
                    <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => setEditing(true)} disabled={busy || readOnly} sx={{ ...secondaryButtonSx, ...cardButtonLayoutSx }}>
                        Change
                    </Button>
                </Box>
            </Box>
        );
    }

    return (
        <ProfileCard
            id="gmail-sending"
            icon={<ForwardToInboxOutlinedIcon fontSize="small" />}
            title="Gmail sending"
            description="Send the emails you write from a lead, opportunity, quotation, contact or ticket from your own Gmail, using a Google app password."
        >
            {body}
        </ProfileCard>
    );
}
