'use client';

import React, { useState } from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ApiClientError } from '@/services/apiClient';
import type { IntegrationProviderKey, NotSyncedReason, PersonWebhookStatus, ProviderWebhookStatus, WebhooksOffReason } from '@/types/integration.types';
import { fmtDay, fmtInstant, fmtInstantDay } from '@/utils/formats';

/** Shared pieces of Admin › Integrations: card styles, status chips, copyable read-only values, provider marks. */

/** An Integrations card: lifted off the page with a soft shadow, so it never reads as part of the page background. */
export const cardSx = { ...surfaceSx, boxShadow: '0 1px 2px rgb(15 23 42 / 0.06), 0 4px 14px -4px rgb(15 23 42 / 0.1)' } as const;

/** A card's header band: a shade darker than the page (background-subtle) in both modes, so the header stands apart. */
export const cardHeaderSx = { ...panelHeaderSx, backgroundColor: 'var(--mui-palette-background-hover)' } as const;

export type ChipTone = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'brand';

const TONES: Record<ChipTone, { color: string; backgroundColor: string; borderColor: string }> = {
    success: { color: 'var(--crm-emerald-700)', backgroundColor: 'var(--mui-palette-success-soft)', borderColor: 'var(--mui-palette-success-softBorder)' },
    warning: { color: 'var(--crm-amber-700)', backgroundColor: 'var(--mui-palette-warning-soft)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    error: { color: 'var(--crm-red-700)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
    info: { color: 'var(--mui-palette-info-main)', backgroundColor: 'var(--mui-palette-info-soft)', borderColor: 'var(--mui-palette-info-softBorder)' },
    neutral: { color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-subtle)', borderColor: 'var(--mui-palette-border-main)' },
    brand: { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)', borderColor: 'var(--mui-palette-primary-softBorder)' },
};

/**
 * A small tone-coloured pill. `truncate` lets it shrink to its container with an ellipsis (put the full text in
 * `title`) where a long label would otherwise push past a narrow column on phones.
 */
export function StatusChip({ tone, children, title, truncate = false }: { tone: ChipTone; children: React.ReactNode; title?: string; truncate?: boolean }) {
    return (
        <Box
            component="span"
            title={title}
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 1,
                py: 0.15,
                borderRadius: '999px',
                fontSize: '0.7rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                border: `1px solid ${TONES[tone].borderColor}`,
                color: TONES[tone].color,
                backgroundColor: TONES[tone].backgroundColor,
                ...(truncate && { display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'top' }),
            }}
        >
            {children}
        </Box>
    );
}

export const fieldLabelSx = { fontSize: '0.75rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
export const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;

/** A read-only value admins paste elsewhere (redirect URI, webhook URL, a command), with a copy button. */
export function CopyField({ label, value, monospace = true }: { label?: string; value: string; monospace?: boolean }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            // Clipboard blocked (http, permissions): the value stays selectable.
        }
    };
    return (
        <Box sx={{ minWidth: 0 }}>
            {label && <Typography sx={fieldLabelSx}>{label}</Typography>}
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    minWidth: 0,
                    pl: 1.25,
                    pr: 0.25,
                    borderRadius: '8px',
                    border: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                }}
            >
                <Typography
                    component="code"
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        py: 0.9,
                        fontSize: '0.76rem',
                        fontFamily: monospace ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : 'inherit',
                        color: 'var(--crm-slate-900)',
                        overflowWrap: 'anywhere',
                        userSelect: 'all',
                    }}
                >
                    {value}
                </Typography>
                <Tooltip title={copied ? 'Copied' : 'Copy'}>
                    <IconButton
                        size="small"
                        onClick={() => void copy()}
                        aria-label={label ? `Copy ${label}` : 'Copy'}
                        sx={{
                            width: 36,
                            height: 36,
                            flexShrink: 0,
                            borderRadius: '8px',
                            color: copied ? 'var(--crm-text-blue-600)' : 'var(--mui-palette-text-secondary)',
                            '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                        }}
                    >
                        {copied ? <CheckRoundedIcon sx={{ fontSize: 17 }} /> : <ContentCopyRoundedIcon sx={{ fontSize: 16 }} />}
                    </IconButton>
                </Tooltip>
            </Box>
        </Box>
    );
}

/**
 * Small monochrome provider marks (they follow the text colour, never the provider's brand colours, so the page stays on
 * the CRM theme in both modes).
 */
export function ProviderMark({ provider, size = 20 }: { provider: IntegrationProviderKey; size?: number }) {
    const common = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;
    if (provider === 'google') {
        return (
            <svg {...common}>
                <path
                    fill="currentColor"
                    d="M12 10.2v3.9h5.5c-.24 1.4-1.7 4.1-5.5 4.1a6.2 6.2 0 0 1 0-12.4c1.9 0 3.2.8 3.9 1.5l2.7-2.6A9.9 9.9 0 0 0 12 2a10 10 0 1 0 0 20c5.8 0 9.6-4 9.6-9.8 0-.7-.1-1.2-.2-1.9H12Z"
                />
            </svg>
        );
    }
    if (provider === 'microsoft') {
        return (
            <svg {...common}>
                <path fill="currentColor" d="M3 3h8.5v8.5H3zM12.5 3H21v8.5h-8.5zM3 12.5h8.5V21H3zM12.5 12.5H21V21h-8.5z" opacity="0.9" />
            </svg>
        );
    }
    return (
        <svg {...common}>
            <path fill="currentColor" d="M3 7.5A2.5 2.5 0 0 1 5.5 5h8A2.5 2.5 0 0 1 16 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 3 16.5v-9Zm14 2.2 4-2.7v10l-4-2.7V9.7Z" />
        </svg>
    );
}

/**
 * `2026-12-03` or an instant (`2026-12-03T…`, its business-clock day) → `3 Dec 2026` while the company formats are
 * not customized, else the company date format. Invalid input comes back unchanged.
 */
export function formatDay(iso: string | null | undefined): string {
    if (!iso) return '';
    if (iso.length === 10) return fmtDay(iso, { legacy: 'D MMM YYYY' });
    return fmtInstantDay(iso, { legacy: 'D MMM YYYY' }) || iso;
}

/** `3 Dec 2026, 10:42 am` on the business clock (the company formats once saved). Invalid input comes back unchanged. */
export function formatDateTime(iso: string | null | undefined): string {
    if (!iso) return '';
    return fmtInstant(iso, { legacyDate: 'D MMM YYYY', legacyTime: 'h:mm a' }) || iso;
}

/** Field errors from a failed save, keyed by their joined path (`settings.tenantId`, `email`). */
export function fieldErrorsOf(err: unknown): Record<string, string> {
    if (!(err instanceof ApiClientError)) return {};
    const out: Record<string, string> = {};
    for (const e of err.details?.errors ?? []) {
        const key = (e.path ?? []).join('.');
        if (key && !out[key]) out[key] = e.message;
    }
    return out;
}

/** Calendar providers as the People table names them. */
export const CALENDAR_PROVIDER_LABELS: Record<string, string> = { google: 'Google Workspace', microsoft: 'Microsoft 365', fake: 'Test calendar' };

/** Why a person isn't synced, as the People table says it. */
export const NOT_SYNCED_LABELS: Record<NotSyncedReason, string> = {
    no_email: 'No company email',
    not_company: 'Not a company email',
    no_provider: 'No provider for this domain',
    excluded: 'Excluded',
    inactive: 'Inactive',
    group: 'Shared login',
};

/**
 * Why calendar webhooks are off server-wide (P2-7), as admins read it. `polling`: calendars still sync by polling
 * meanwhile (false when sync itself can't run: switched off, or no encryption key to open the provider credentials).
 */
export const WEBHOOKS_OFF_LABELS: Record<WebhooksOffReason, { chip: string; hint: string; polling: boolean }> = {
    no_public_url: { chip: 'No public address', hint: 'Set PUBLIC_API_URL to the API’s https address.', polling: true },
    needs_https: { chip: 'Needs HTTPS', hint: 'Google and Microsoft only call https addresses. Set PUBLIC_API_URL to https://….', polling: true },
    disabled: { chip: 'Switched off', hint: 'CALENDAR_WEBHOOKS_ENABLED=false on the server.', polling: true },
    sync_disabled: { chip: 'Off', hint: 'Calendar sync is switched off on the server.', polling: false },
    key_missing: { chip: 'Key missing', hint: 'Set INTEGRATIONS_ENCRYPTION_KEY on the server.', polling: false },
};

/** The admin-facing sentence for a webhooks-off reason, with the polling note only when calendars still sync. */
export function webhooksOffSentence(reason: WebhooksOffReason | null | undefined, pollingNote: string): string {
    const words = reason ? WEBHOOKS_OFF_LABELS[reason] : undefined;
    if (!words) return pollingNote;
    return words.polling ? `${words.hint} ${pollingNote}` : words.hint;
}

/** A provider card's webhook line (P2-7). */
export const PROVIDER_WEBHOOK_LABELS: Record<ProviderWebhookStatus, { label: string; tone: ChipTone }> = {
    live: { label: 'Live', tone: 'success' },
    starting: { label: 'Starting', tone: 'info' },
    errors: { label: 'Some refused', tone: 'warning' },
    off: { label: 'Off', tone: 'neutral' },
    unavailable: { label: 'Not available', tone: 'neutral' },
};

/** A person's webhook in the People table (P2-7). */
export const PERSON_WEBHOOK_LABELS: Record<PersonWebhookStatus, { label: string; tone: ChipTone }> = {
    active: { label: 'Instant', tone: 'success' },
    failed: { label: 'Polling only', tone: 'warning' },
    waiting: { label: 'Starting', tone: 'neutral' },
};
