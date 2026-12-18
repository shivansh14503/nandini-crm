'use client';

import React, { useId, useState } from 'react';
import { Alert, Box, Collapse, Link, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { SaveActions } from '@/components/common/SaveActions';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useSaveMailbox } from '@/hooks/queries/useProfile';
import { ApiClientError } from '@/services/apiClient';
import { GOOGLE_APP_PASSWORDS_URL } from '@/types/profile.types';
import { PasswordInput } from './ChangePasswordCard';

/** A Google app password: 16 letters, shown by Google in groups of four (spaces don't matter). */
const APP_PASSWORD = /^[a-z]{16}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const labelSx = { display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const linkSx = { color: 'var(--crm-text-blue-700)', fontWeight: 600, textDecorationColor: 'currentColor', '&:hover': { color: 'var(--crm-text-blue-600)' } } as const;

/** The steps to get an app password, folded away under a link. */
export function AppPasswordHelp() {
    const [open, setOpen] = useState(false);
    const id = useId();
    return (
        <Box sx={{ minWidth: 0 }}>
            <Box
                component="button"
                type="button"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setOpen((v) => !v)}
                sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.25,
                    p: 0,
                    minHeight: 32,
                    border: 0,
                    background: 'none',
                    cursor: 'pointer',
                    font: 'inherit',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--crm-text-blue-700)',
                    '&:hover': { color: 'var(--crm-text-blue-600)' },
                    '&:focus-visible': { outline: '2px solid rgb(var(--crm-accent-rgb) / 0.5)', outlineOffset: 2, borderRadius: '4px' },
                }}
            >
                How do I get an app password?
                <ExpandMoreRoundedIcon sx={{ fontSize: 18, transition: 'transform 0.15s ease', transform: open ? 'rotate(180deg)' : 'none' }} />
            </Box>
            <Collapse in={open} id={id}>
                <Box
                    component="ol"
                    sx={{
                        m: 0,
                        mt: 0.75,
                        pl: 2.5,
                        pr: 1.5,
                        py: 1.25,
                        borderRadius: '8px',
                        backgroundColor: 'var(--mui-palette-background-subtle)',
                        border: '1px solid var(--mui-palette-border-main)',
                        fontSize: '0.8rem',
                        lineHeight: 1.6,
                        color: 'var(--mui-palette-text-secondary)',
                        '& li + li': { mt: 0.5 },
                    }}
                >
                    <li>Turn on 2-Step Verification for your Google account (Google Account › Security).</li>
                    <li>
                        Open{' '}
                        <Link href={GOOGLE_APP_PASSWORDS_URL} target="_blank" rel="noopener noreferrer" sx={linkSx}>
                            Google App passwords
                        </Link>{' '}
                        (opens in a new tab).
                    </li>
                    <li>Type a name such as “Nandini CRM” and choose Create.</li>
                    <li>Copy the 16-letter password Google shows and paste it here. Your normal Gmail password won’t work.</li>
                </Box>
            </Collapse>
        </Box>
    );
}

/**
 * The Gmail address and app password inputs with their Save group (CRM-615), shared by the optional step of new-user
 * setup and My Profile › Gmail sending. Saving signs in to Gmail first; nothing is kept when Gmail refuses, and the
 * reason shows under the field it concerns. With `savedEmail`, the app password may be left empty to keep the saved one
 * while the address stays the same.
 */
export function GmailSendingForm({
    initialEmail = '',
    savedEmail = null,
    saveLabel = 'Connect Gmail',
    cancelLabel = 'Cancel',
    onCancel,
    cancelAlwaysEnabled = false,
    onSaved,
    note,
}: {
    initialEmail?: string;
    /** The address already saved (the password field may stay empty while the address is unchanged). */
    savedEmail?: string | null;
    saveLabel?: string;
    cancelLabel?: string;
    onCancel?: () => void;
    /** Cancel works before anything is typed (e.g. "Skip for now", or closing the change form). */
    cancelAlwaysEnabled?: boolean;
    onSaved: (message: string) => void;
    /** Shown above the buttons, e.g. where to find this later. */
    note?: React.ReactNode;
}) {
    const save = useSaveMailbox();
    const [email, setEmail] = useState(initialEmail);
    const [password, setPassword] = useState('');
    const [touched, setTouched] = useState(false);
    const [serverError, setServerError] = useState<{ field: 'email' | 'appPassword' | null; message: string } | null>(null);
    const emailId = useId();

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.replace(/\s+/g, '');
    const keepsSaved = Boolean(savedEmail) && cleanEmail === savedEmail && cleanPassword === '';
    const emailIssue = cleanEmail === '' ? 'Enter your Gmail address.' : !EMAIL.test(cleanEmail) ? 'Enter a valid email address.' : null;
    const passwordIssue = keepsSaved ? null : cleanPassword === '' ? 'Enter the 16-letter app password.' : !APP_PASSWORD.test(cleanPassword) ? 'A Google app password is 16 letters (spaces are fine).' : null;
    const dirty = cleanEmail !== initialEmail.trim().toLowerCase() || cleanPassword !== '';
    const saving = save.isPending;

    const onSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setTouched(true);
        if (emailIssue || passwordIssue || saving) return;
        setServerError(null);
        try {
            const result = await save.mutateAsync({ email: cleanEmail, ...(cleanPassword ? { appPassword: cleanPassword } : {}) });
            setPassword('');
            onSaved(result.message);
        } catch (err) {
            const message = err instanceof Error && err.message ? err.message : 'Could not connect Gmail. Please try again.';
            const path = err instanceof ApiClientError ? err.details?.errors?.[0]?.path?.[0] : undefined;
            setServerError({ field: path === 'email' || path === 'appPassword' ? path : null, message });
        }
    };

    const showEmailError = touched && Boolean(emailIssue);
    const showPasswordError = touched && Boolean(passwordIssue);

    return (
        <Box component="form" noValidate onSubmit={onSubmit} sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, minWidth: 0 }}>
            <Box sx={{ minWidth: 0 }}>
                <Typography component="label" htmlFor={emailId} sx={labelSx}>
                    Gmail address
                </Typography>
                <TextField
                    id={emailId}
                    fullWidth
                    size="small"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                        setEmail(e.target.value);
                        setServerError(null);
                    }}
                    disabled={saving}
                    error={showEmailError || serverError?.field === 'email'}
                    helperText={showEmailError ? emailIssue : 'A Gmail or Google Workspace address. Customers see your emails come from it.'}
                    placeholder="you@gmail.com"
                    sx={inputSx}
                />
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <PasswordInput
                    label="App password"
                    value={password}
                    onChange={(value) => {
                        setPassword(value);
                        setServerError(null);
                    }}
                    autoComplete="off"
                    disabled={saving}
                    error={showPasswordError || serverError?.field === 'appPassword'}
                    helperText={
                        showPasswordError
                            ? passwordIssue
                            : serverError?.field === 'appPassword'
                              ? 'Gmail did not accept this app password.'
                              : savedEmail && cleanEmail === savedEmail
                              ? 'Leave empty to keep the saved app password.'
                              : 'Kept encrypted and never shown again.'
                    }
                />
                <AppPasswordHelp />
            </Box>

            {serverError && (
                <Alert severity="error" role="alert" sx={{ borderRadius: '10px', fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                    {serverError.message}
                </Alert>
            )}
            {note}

            <SaveActions
                saveType="submit"
                saving={saving}
                saveLabel={saving ? 'Checking with Gmail…' : saveLabel}
                saveDisabled={!dirty}
                onCancel={onCancel}
                cancelLabel={cancelLabel}
                cancelDisabled={saving || (!cancelAlwaysEnabled && !dirty)}
            />
        </Box>
    );
}
