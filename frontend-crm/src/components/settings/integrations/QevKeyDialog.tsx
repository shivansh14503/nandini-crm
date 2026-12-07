'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConfirmDeleteDialog, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useQevMutations } from '@/hooks/queries/useIntegrationsAdmin';
import { findCrmUser } from '@/services/masterData.store';
import type { Connector, QevKeyTest } from '@/types/integration.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

const smallText = { fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

function TestResult({ result }: { result: QevKeyTest }) {
    const credits = result.remainingCredits !== null ? ` ${fmtCount(result.remainingCredits)} credits left.` : '';
    return (
        <Alert severity={result.ok ? 'success' : result.code === 'out_of_credits' || result.code === 'rate_limited' ? 'warning' : 'error'} sx={{ overflowWrap: 'anywhere' }}>
            {result.message}
            {credits}
        </Alert>
    );
}

/**
 * QuickEmailVerification set-up (INT-07): the key is sealed on the server and never shown again (only its last 4
 * characters). Test a typed key before saving it, replace it, or remove it to go back to the server's key.
 */
export function QevKeyDialog({ connector, onClose, onSaved }: { connector: Connector; onClose: () => void; onSaved: (message: string) => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const setup = connector.setup;
    const { save, removeKey, test } = useQevMutations();
    const [apiKey, setApiKey] = useState('');
    const [show, setShow] = useState(false);
    const [testResult, setTestResult] = useState<QevKeyTest | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const typed = apiKey.trim();
    const tooShort = typed.length > 0 && typed.length < 8;
    const busy = save.isPending || removeKey.isPending || test.isPending;

    const runTest = (key?: string) => {
        setError(null);
        setTestResult(null);
        test.mutate(key, { onSuccess: setTestResult, onError: (err) => setError(errorMessage(err, 'Could not test the key.')) });
    };

    const saveKey = () => {
        setError(null);
        save.mutate(
            { apiKey: typed },
            {
                onSuccess: () => {
                    onSaved(setup?.savedKey ? 'API key replaced.' : 'API key saved.');
                    onClose();
                },
                onError: (err) => setError(errorMessage(err, 'Could not save the key.')),
            },
        );
    };

    const remove = () => {
        setConfirmRemove(false);
        removeKey.mutate(undefined, {
            onSuccess: () => {
                onSaved(setup?.serverKey ? 'Saved key removed. The server key is used again.' : 'Saved key removed.');
                onClose();
            },
            onError: (err) => setError(errorMessage(err, 'Could not remove the key.')),
        });
    };

    const hint = setup?.savedKey;
    const updatedBy = hint ? findCrmUser(hint.updatedBy)?.name || hint.updatedBy : '';

    return (
        <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>QuickEmailVerification API key</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={smallText}>
                    With a key, the CRM checks that an address has a real mailbox when it is saved, and Admin › Email Validation can check addresses in bulk. Without
                    one, only the free checks run (format, typos, disposable providers, whether the domain takes email). Each check uses one credit.
                </Typography>

                <Box sx={{ p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Key in use</Typography>
                    <Typography sx={smallText}>
                        {setup?.keySource === 'page' && hint
                            ? `Saved here${hint.last4 ? `, ending in ${hint.last4}` : ''}. Added by ${updatedBy} on ${fmtInstant(hint.updatedAt)}.`
                            : setup?.keySource === 'server'
                              ? 'The key set on the server (QUICKEMAILVERIFICATION_API_KEY). Save a key here to manage it on this page; the server key is then no longer used.'
                              : 'None.'}
                    </Typography>
                    {setup?.keySource && (
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, mt: 1, minHeight: 36 }} disabled={busy} onClick={() => runTest()}>
                            {test.isPending && !typed ? 'Testing…' : 'Test the key in use'}
                        </Button>
                    )}
                </Box>

                {setup && !setup.encryptionReady ? (
                    <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>
                        The server has no encryption key (INTEGRATIONS_ENCRYPTION_KEY), so a key can&apos;t be saved here yet. The Calendar &amp; email tab shows how to set it.
                    </Alert>
                ) : (
                    <TextField
                        label={hint ? 'New API key' : 'API key'}
                        value={apiKey}
                        onChange={(e) => {
                            setApiKey(e.target.value);
                            setTestResult(null);
                        }}
                        type={show ? 'text' : 'password'}
                        autoComplete="off"
                        size="small"
                        error={tooShort}
                        helperText={tooShort ? 'The API key looks too short.' : 'From your QuickEmailVerification account, under API settings.'}
                        sx={inputSx}
                        slotProps={{
                            htmlInput: { spellCheck: false, 'data-1p-ignore': true },
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton aria-label={show ? 'Hide the key' : 'Show the key'} onClick={() => setShow((v) => !v)} edge="end" size="small">
                                            {show ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                )}

                {testResult && <TestResult result={testResult} />}
                {error && (
                    <Alert severity="error" sx={{ overflowWrap: 'anywhere' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <Box>
                    {hint && (
                        <Button
                            onClick={() => setConfirmRemove(true)}
                            disabled={busy}
                            sx={{ minHeight: 40, textTransform: 'none', fontWeight: 600, color: 'var(--mui-palette-error-main)', '&:hover': { backgroundColor: 'var(--mui-palette-error-soft)' } }}
                        >
                            Remove saved key
                        </Button>
                    )}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} onClick={onClose} disabled={busy}>
                        Cancel
                    </Button>
                    <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} disabled={busy || !typed || tooShort} onClick={() => runTest(typed)}>
                        {test.isPending && typed ? 'Testing…' : 'Test this key'}
                    </Button>
                    <Button variant="contained" sx={{ ...primaryButtonSx, minHeight: 40 }} disabled={busy || !typed || tooShort || setup?.encryptionReady === false} onClick={saveKey}>
                        {save.isPending ? 'Saving…' : 'Save key'}
                    </Button>
                </Box>
            </DialogActions>
            <ConfirmDeleteDialog open={confirmRemove} title="Remove the saved key?" confirmLabel="Remove" onConfirm={remove} onClose={() => setConfirmRemove(false)}>
                <Typography sx={{ fontSize: '0.85rem' }}>
                    {setup?.serverKey
                        ? 'The key set on the server is used again.'
                        : 'Without a key, only the free checks run until a new key is saved.'}
                </Typography>
            </ConfirmDeleteDialog>
        </Dialog>
    );
}
