'use client';

import React, { useState } from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { ApiClientError } from '@/services/apiClient';
import type { NotSyncedReason, PersonWebhookStatus, ProviderWebhookStatus, WebhooksOffReason } from '@/types/integration.types';
import { fmtDay, fmtInstant, fmtInstantDay } from '@/utils/formats';

/** Shared pieces of Admin › Integrations: status chips, copyable read-only values, provider marks. */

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

/** Organizations whose own logo `ProviderMark` draws. */
export const BRAND_MARK_KEYS = ['google', 'microsoft', 'zoom', 'whatsapp'] as const;
export type BrandMarkKey = (typeof BRAND_MARK_KEYS)[number];

/** True when `ProviderMark` has the organization's logo for this provider or connector key. */
export function hasBrandMark(key: string): key is BrandMarkKey {
    return (BRAND_MARK_KEYS as readonly string[]).includes(key);
}

/**
 * Provider and connector logos in the organization's own colours (CRM-90), the same in light and dark mode. These are
 * third-party brand colours, not the CRM accent, so they are the one place the fixed hex values below are right; sit
 * them on a neutral tile (`brandMarkTileSx`), never a brand-tinted one.
 */
export function ProviderMark({ provider, size = 20 }: { provider: BrandMarkKey; size?: number }) {
    const common = { width: size, height: size, 'aria-hidden': true, focusable: false, style: { display: 'block', flexShrink: 0 } } as const;
    if (provider === 'google') {
        return (
            <svg {...common} viewBox="0 0 48 48">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
        );
    }
    if (provider === 'microsoft') {
        return (
            <svg {...common} viewBox="0 0 24 24">
                <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
                <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
                <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
                <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
            </svg>
        );
    }
    if (provider === 'whatsapp') {
        return (
            <svg {...common} viewBox="0 0 24 24">
                <path
                    fill="#25D366"
                    d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"
                />
            </svg>
        );
    }
    // Zoom: the app icon, a white camera on Zoom blue.
    return (
        <svg {...common} viewBox="0 0 24 24">
            <rect width="24" height="24" rx="6" fill="#0B5CFF" />
            <path fill="#FFFFFF" d="M5 9.2A2.2 2.2 0 0 1 7.2 7h5.6A2.2 2.2 0 0 1 15 9.2v5.6a2.2 2.2 0 0 1-2.2 2.2H7.2A2.2 2.2 0 0 1 5 14.8V9.2Zm11 1.3 2.4-1.7a.7.7 0 0 1 1.1.6v5.2a.7.7 0 0 1-1.1.6L16 13.5v-3Z" />
        </svg>
    );
}

/** The neutral tile a logo sits on (paper with the standard border), so its own colours read in both modes. */
export const brandMarkTileSx = {
    backgroundColor: 'var(--mui-palette-background-paper)',
    border: '1px solid var(--mui-palette-border-main)',
} as const;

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
