'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, IconButton, InputAdornment, MenuItem, TextField, Typography } from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { OutboundEmailDto, SmtpPresetKey } from '@/types/emailAdmin.types';
import { fieldLabelSx, StatusChip } from './emailUi';

/** The SMTP part of the Outbound Email draft (strings as typed; the port is checked by the server). */
export interface SmtpDraft {
    smtpHost: string;
    smtpPort: string;
    smtpSecure: boolean;
    smtpUser: string;
    /** A new password; empty = keep the saved one. Never filled from the server. */
    smtpPassword: string;
    /** Remove the saved password on save. */
    smtpPasswordRemove: boolean;
}

export const smtpDraftOf = (dto: OutboundEmailDto): SmtpDraft => ({
    smtpHost: dto.smtp.host ?? '',
    smtpPort: String(dto.smtp.port),
    smtpSecure: dto.smtp.secure,
    smtpUser: dto.smtp.username ?? '',
    smtpPassword: '',
    smtpPasswordRemove: false,
});

const isMicrosoftHost = (host: string) => /(^|\.)(office365|outlook)\.com$/i.test(host.trim());
const isGmailHost = (host: string) => /(^|\.)gmail\.com$/i.test(host.trim());

const presetChipSx = (active: boolean) => ({
    ...secondaryButtonSx,
    minHeight: 36,
    textTransform: 'none',
    fontWeight: 600,
    ...(active ? { borderColor: 'var(--mui-palette-primary-softBorder)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-900)' } : {}),
});

const codeSx = {
    fontSize: '0.75rem',
    px: 0.5,
    borderRadius: '4px',
    backgroundColor: 'var(--mui-palette-background-hover)',
    color: 'var(--crm-slate-900)',
    overflowWrap: 'anywhere',
} as const;

/**
 * Admin › Email › Outbound Email › SMTP server (CRM-149): host, port, security, username and password, with Gmail and
 * Outlook / Microsoft 365 presets. An empty host = the server's SMTP_* settings. The saved password is never shown:
 * the field stays empty ("leave blank to keep").
 */
export function SmtpServerSection({
    dto,
    draft,
    errors,
    onChange,
    locked = false,
}: {
    dto: OutboundEmailDto;
    draft: SmtpDraft;
    errors: Record<string, string>;
    onChange: (patch: Partial<SmtpDraft>) => void;
    /** Shown but not editable: only a full admin changes how mail is sent (SEC-10). */
    locked?: boolean;
}) {
    const [showPassword, setShowPassword] = useState(false);
    const { smtp } = dto;
    const host = draft.smtpHost.trim();
    const activePreset = (Object.keys(smtp.presets) as SmtpPresetKey[]).find((k) => smtp.presets[k].host === host.toLowerCase());
    const passwordSaved = smtp.passwordSaved && !draft.smtpPasswordRemove;

    const applyPreset = (key: SmtpPresetKey) => {
        const preset = smtp.presets[key];
        onChange({ smtpHost: preset.host, smtpPort: String(preset.port), smtpSecure: preset.secure });
    };

    const onSecurity = (secure: boolean) => {
        // Follow the usual port of each mode unless a custom port was typed.
        const port = draft.smtpPort.trim();
        const next = port === '' || port === '587' || port === '465' ? (secure ? '465' : '587') : port;
        onChange({ smtpSecure: secure, smtpPort: next });
    };

    return (
        <Box sx={{ borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)', p: 2, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--crm-slate-900)', flex: 1, minWidth: 0 }}>SMTP server</Typography>
                {smtp.source === 'page' ? (
                    <StatusChip tone="success">Set up here</StatusChip>
                ) : smtp.source === 'server' ? (
                    <StatusChip tone="info">Using server settings</StatusChip>
                ) : (
                    <StatusChip tone="warning">Not set up</StatusChip>
                )}
            </Box>

            <Box>
                <Typography sx={{ ...fieldLabelSx, mb: 0.75 }}>Quick setup</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    {(Object.keys(smtp.presets) as SmtpPresetKey[]).map((key) => (
                        <Button key={key} variant="outlined" size="small" sx={{ ...presetChipSx(activePreset === key), flex: { xs: '1 1 100%', sm: 'none' } }} onClick={() => applyPreset(key)} aria-pressed={activePreset === key} disabled={locked}>
                            {smtp.presets[key].label}
                        </Button>
                    ))}
                </Box>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', md: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.4fr)' }, gap: 2 }}>
                <Box sx={{ gridColumn: { sm: '1 / -1', md: 'auto' } }}>
                    <Typography component="label" htmlFor="smtp-host" sx={fieldLabelSx}>
                        SMTP server
                    </Typography>
                    <TextField
                        id="smtp-host"
                        fullWidth
                        size="small"
                        placeholder={smtp.server.host ?? 'smtp.office365.com'}
                        value={draft.smtpHost}
                        onChange={(e) => onChange({ smtpHost: e.target.value })}
                        disabled={locked}
                        error={Boolean(errors.smtpHost)}
                        helperText={
                            errors.smtpHost ||
                            (host
                                ? undefined
                                : smtp.server.configured
                                  ? `Empty: the server's settings are used (${smtp.server.host}, port ${smtp.server.port}).`
                                  : 'Enter a server, or pick Gmail or Outlook above.')
                        }
                        slotProps={{ htmlInput: { autoCapitalize: 'none', spellCheck: false } }}
                        sx={inputSx}
                    />
                </Box>
                <Box>
                    <Typography component="label" htmlFor="smtp-port" sx={fieldLabelSx}>
                        Port
                    </Typography>
                    <TextField
                        id="smtp-port"
                        fullWidth
                        size="small"
                        type="number"
                        value={draft.smtpPort}
                        onChange={(e) => onChange({ smtpPort: e.target.value })}
                        error={Boolean(errors.smtpPort)}
                        helperText={errors.smtpPort || undefined}
                        slotProps={{ htmlInput: { min: 1, max: 65535, 'data-align': 'start' } }}
                        sx={inputSx}
                        disabled={locked || !host}
                    />
                </Box>
                <Box>
                    <Typography component="label" htmlFor="smtp-security" sx={fieldLabelSx}>
                        Security
                    </Typography>
                    <TextField
                        id="smtp-security"
                        select
                        fullWidth
                        size="small"
                        value={draft.smtpSecure ? 'ssl' : 'starttls'}
                        onChange={(e) => onSecurity(e.target.value === 'ssl')}
                        error={Boolean(errors.smtpSecure)}
                        helperText={errors.smtpSecure || undefined}
                        sx={inputSx}
                        disabled={locked || !host}
                    >
                        <MenuItem value="starttls">STARTTLS (usually port 587)</MenuItem>
                        <MenuItem value="ssl">SSL/TLS (usually port 465)</MenuItem>
                    </TextField>
                </Box>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                <Box>
                    <Typography component="label" htmlFor="smtp-user" sx={fieldLabelSx}>
                        Username
                    </Typography>
                    <TextField
                        id="smtp-user"
                        fullWidth
                        size="small"
                        placeholder="crm@nandiniinfosys.com"
                        autoComplete="off"
                        value={draft.smtpUser}
                        onChange={(e) => onChange({ smtpUser: e.target.value })}
                        error={Boolean(errors.smtpUser)}
                        helperText={errors.smtpUser || 'Usually the full mailbox address. Leave empty for a relay that needs no sign-in.'}
                        slotProps={{ htmlInput: { autoCapitalize: 'none', spellCheck: false } }}
                        sx={inputSx}
                        disabled={locked || !host}
                    />
                </Box>
                <Box>
                    <Typography component="label" htmlFor="smtp-password" sx={fieldLabelSx}>
                        Password
                    </Typography>
                    <TextField
                        id="smtp-password"
                        fullWidth
                        size="small"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder={passwordSaved ? '•••••••• (saved)' : ''}
                        value={draft.smtpPassword}
                        onChange={(e) => onChange({ smtpPassword: e.target.value, smtpPasswordRemove: false })}
                        error={Boolean(errors.smtpPassword)}
                        helperText={
                            errors.smtpPassword ||
                            (!smtp.canStorePassword
                                ? 'Passwords cannot be stored until INTEGRATIONS_ENCRYPTION_KEY is set on the server.'
                                : draft.smtpPasswordRemove
                                  ? 'The saved password will be removed when you save.'
                                  : passwordSaved
                                    ? 'A password is saved. Leave blank to keep it, or type a new one.'
                                    : 'Stored encrypted and never shown again.')
                        }
                        disabled={locked || !host || !smtp.canStorePassword}
                        sx={inputSx}
                        slotProps={{
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            size="small"
                                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                                            onClick={() => setShowPassword((v) => !v)}
                                            edge="end"
                                            disabled={!draft.smtpPassword}
                                            sx={{ width: 32, height: 32, color: 'var(--mui-palette-text-muted)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                                        >
                                            {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                    {smtp.passwordSaved && host && !locked && (
                        <Button
                            size="small"
                            onClick={() => onChange({ smtpPassword: '', smtpPasswordRemove: !draft.smtpPasswordRemove })}
                            sx={{
                                mt: 0.5,
                                px: 0.5,
                                minHeight: 32,
                                textTransform: 'none',
                                fontWeight: 600,
                                fontSize: '0.75rem',
                                color: draft.smtpPasswordRemove ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-secondary)',
                                '&:hover': draft.smtpPasswordRemove
                                    ? { color: 'var(--crm-text-blue-600)', backgroundColor: 'var(--mui-palette-primary-soft)' }
                                    : { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                            }}
                        >
                            {draft.smtpPasswordRemove ? 'Keep the saved password' : 'Remove saved password'}
                        </Button>
                    )}
                </Box>
            </Box>

            {isMicrosoftHost(host) && (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.78rem' }}>
                    Microsoft is phasing out password sign-in (basic auth) for SMTP on Exchange Online. For this to work, your Microsoft 365 admin must turn on{' '}
                    <strong>Authenticated SMTP</strong> for this mailbox (Microsoft 365 admin center › Users › the mailbox › Mail › Manage email apps), and{' '}
                    <strong>Security defaults</strong> must not block it. If the account uses MFA, use an app password. Signing in with a Microsoft account (OAuth) instead can be added later.
                </Alert>
            )}
            {isGmailHost(host) && (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.78rem' }}>
                    Gmail needs an <strong>app password</strong>, not the normal password: turn on 2-Step Verification for the mailbox, then create one under Google Account › Security › App
                    passwords and paste the 16 characters here. Gmail sends as the username, so set the sender address to the same mailbox (or one of its verified aliases). For the Google
                    Workspace relay without a password, use <Box component="code" sx={codeSx}>smtp-relay.gmail.com</Box> with the username empty.
                </Alert>
            )}
        </Box>
    );
}
