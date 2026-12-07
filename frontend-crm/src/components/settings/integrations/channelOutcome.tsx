import React from 'react';
import { Box } from '@mui/material';

/**
 * What a lead channel (IndiaMART INT-01, web forms SAL-05) did with one enquiry, and the small tinted chips its logs
 * show it with. The outcomes are the backend's ChannelOutcome (leads/lead.channel.ts) plus `failed`.
 */

export const TONES = {
    ok: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    warning: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    error: { backgroundColor: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', borderColor: 'var(--mui-palette-error-softBorder)' },
    neutral: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
    brand: { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', borderColor: 'var(--mui-palette-primary-softBorder)' },
} as const;
export type Tone = keyof typeof TONES;

export type ChannelOutcome = 'created' | 'linked' | 'skipped' | 'failed';

export const CHANNEL_OUTCOMES: Record<ChannelOutcome, { label: string; tone: Tone }> = {
    created: { label: 'New lead', tone: 'ok' },
    linked: { label: 'Note on a match', tone: 'brand' },
    skipped: { label: 'Not added', tone: 'neutral' },
    failed: { label: 'Could not be added', tone: 'error' },
};

const chipSx = { px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' } as const;

export function ToneChip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
    return (
        <Box component="span" sx={{ ...chipSx, ...TONES[tone] }}>
            {children}
        </Box>
    );
}

export function OutcomeChip({ outcome }: { outcome: ChannelOutcome }) {
    const o = CHANNEL_OUTCOMES[outcome] ?? CHANNEL_OUTCOMES.failed;
    return <ToneChip tone={o.tone}>{o.label}</ToneChip>;
}
