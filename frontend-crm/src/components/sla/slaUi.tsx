'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import { SectionCard } from '@/components/forms/SectionCard';
import { useNow } from '@/hooks/useNow';
import { fmtInstant } from '@/utils/formats';
import type { SlaClock, SlaState, TicketSla } from '@/types/sla.types';

/**
 * How a ticket's SLA timer (AUT-04) is shown: a chip with the time left on the Tickets list, and the SLA card on the
 * ticket drawer. Times left are wall-clock time to the due moment (the due moment itself is in business hours).
 */

const MINUTE = 60_000;

export const SLA_STATE_LABELS: Record<SlaState, string> = {
    none: 'No target',
    running: 'On time',
    warning: 'Due soon',
    paused: 'Paused',
    met: 'Met',
    breached: 'Breached',
};

const STATE_COLORS: Record<SlaState, { bg: string; color: string; border: string }> = {
    none: { bg: 'var(--mui-palette-background-hover)', color: 'var(--crm-slate-600)', border: 'var(--mui-palette-border-main)' },
    running: { bg: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', border: 'var(--mui-palette-primary-softBorder)' },
    warning: { bg: 'var(--crm-amber-100)', color: 'var(--crm-amber-700)', border: 'var(--mui-palette-warning-softBorder)' },
    paused: { bg: 'var(--mui-palette-background-hover)', color: 'var(--crm-slate-600)', border: 'var(--mui-palette-border-strong)' },
    met: { bg: 'var(--crm-green-100)', color: 'var(--crm-green-800)', border: 'var(--crm-green-300)' },
    breached: { bg: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', border: 'var(--mui-palette-error-softBorder)' },
};

/** "2h 15m", "3d 4h", "12m". */
export function spanText(ms: number): string {
    const minutes = Math.max(0, Math.round(Math.abs(ms) / MINUTE));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    if (days) return hours ? `${days}d ${hours}h` : `${days}d`;
    if (hours) return mins ? `${hours}h ${mins}m` : `${hours}h`;
    return `${mins}m`;
}

/** The clock still running (first response, else resolution), or the one that decided the state. */
export function currentClock(sla: TicketSla): { clock: SlaClock; label: string } | null {
    const running = (c: SlaClock | null) => c && !c.doneAt;
    if (sla.response && running(sla.response)) return { clock: sla.response, label: 'First response' };
    if (sla.resolve && running(sla.resolve)) return { clock: sla.resolve, label: 'Resolution' };
    if (sla.resolve) return { clock: sla.resolve, label: 'Resolution' };
    return sla.response ? { clock: sla.response, label: 'First response' } : null;
}

/** "Due in 2h 15m", "Overdue by 1h", "Paused", "Met". */
export function clockText(clock: SlaClock, now: number): string {
    if (clock.state === 'paused') return 'Paused';
    if (clock.doneAt) return clock.state === 'breached' ? 'Met late' : 'Met';
    if (!clock.dueAt) return SLA_STATE_LABELS[clock.state];
    const left = new Date(clock.dueAt).getTime() - now;
    return left >= 0 ? `Due in ${spanText(left)}` : `Overdue by ${spanText(left)}`;
}

/** Where a clock stands at `now`: one that ran out since the ticket was read missed its target (as the API's `clockState`). */
export function clockStateAt(clock: SlaClock, now: number): SlaState {
    const running = (clock.state === 'running' || clock.state === 'warning') && !clock.doneAt && Boolean(clock.dueAt);
    return running && Date.parse(clock.dueAt!) <= now ? 'breached' : clock.state;
}

/** The timer's state at `now`: breached once the clock still running is, else as the API sent it. */
export function slaStateAt(sla: TicketSla, now: number): SlaState {
    const current = currentClock(sla);
    return current && clockStateAt(current.clock, now) === 'breached' ? 'breached' : sla.state;
}

function StateChip({ state, children }: { state: SlaState; children: React.ReactNode }) {
    const c = STATE_COLORS[state];
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.5,
                px: 0.9,
                py: 0.2,
                borderRadius: '12px',
                border: `1px solid ${c.border}`,
                backgroundColor: c.bg,
                color: c.color,
                fontSize: '0.72rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                // The text counts on every minute: digits of one width keep the column (and so the table) as wide as it was.
                fontVariantNumeric: 'tabular-nums',
            }}
        >
            <TimerOutlinedIcon sx={{ fontSize: 14 }} />
            {children}
        </Box>
    );
}

/** The Tickets list's SLA cell: the running clock's time left, coloured by the timer's state. */
export function SlaCell({ sla }: { sla: TicketSla | null | undefined }) {
    const now = useNow().getTime();
    if (!sla) return <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-600)' }}>-</Typography>;
    const current = currentClock(sla);
    if (!current) return <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-600)' }}>-</Typography>;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.25 }}>
            <StateChip state={slaStateAt(sla, now)}>{clockText(current.clock, now)}</StateChip>
            <Typography sx={{ fontSize: '0.68rem', color: 'var(--mui-palette-text-secondary)' }}>{current.label}</Typography>
        </Box>
    );
}

function ClockRow({ label, clock, now }: { label: string; clock: SlaClock; now: number }) {
    const due = clock.dueAt ? fmtInstant(clock.dueAt) : '';
    const done = clock.doneAt ? fmtInstant(clock.doneAt) : '';
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
            <Typography sx={{ flex: '1 1 140px', minWidth: 0, fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{label}</Typography>
            <StateChip state={clockStateAt(clock, now)}>{clockText(clock, now)}</StateChip>
            <Typography sx={{ flexBasis: '100%', fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                {done ? `Due ${due} · done ${done}` : clock.state === 'paused' ? `Due ${due} when paused; the time stands still until the ticket moves on.` : `Due ${due}`}
            </Typography>
        </Box>
    );
}

/**
 * The SLA card on the ticket drawer: the policy and both clocks, the time left read again every minute. Nothing when
 * no policy covers the ticket.
 */
export function TicketSlaCard({ sla }: { sla: TicketSla | null | undefined }) {
    const now = useNow().getTime();
    if (!sla || (!sla.response && !sla.resolve)) return null;
    return (
        <SectionCard label="SLA" icon={<TimerOutlinedIcon sx={{ fontSize: 18 }} />} contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                Policy: <strong>{sla.policyName}</strong>. Times are counted in business hours.
            </Typography>
            {sla.response && <ClockRow label="First response" clock={sla.response} now={now} />}
            {sla.resolve && <ClockRow label="Resolution" clock={sla.resolve} now={now} />}
        </SectionCard>
    );
}
