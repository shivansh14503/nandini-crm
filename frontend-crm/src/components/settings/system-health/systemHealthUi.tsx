'use client';

import React from 'react';
import { Alert, Box, Skeleton, Typography } from '@mui/material';
import { surfaceSx } from '@/components/settings/form-customization/builderUi';
import { TONES, type Tone } from '@/components/settings/audit-log/auditLogUi';
import { CopyField } from '@/components/settings/integrations/integrationUi';
import type { SectionUnavailableReason, StorageLimitSource, StorageStatus, SystemHealthWarningDto } from '@/types/systemHealth.types';
import { useNow } from '@/hooks/useNow';
import { fmtCount, fmtInstant, fmtNumber } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const KB = 1024;
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** 7730941132 → `7.2 GB` (binary units, as SQL Server reports them). Non-finite → `—`. */
export function formatBytes(bytes: number | null | undefined): string {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
    let value = Math.abs(bytes);
    let unit = 0;
    while (value >= KB && unit < UNITS.length - 1) {
        value /= KB;
        unit += 1;
    }
    const text = fmtNumber(value, { minDecimals: 0, maxDecimals: unit === 0 || value >= 100 ? 0 : 1 });
    return `${bytes < 0 ? '-' : ''}${text} ${UNITS[unit]}`;
}

const GIB = KB ** 3;

/** A size limit in GB as an admin types it (`40 GB`, `1,00,000 GB`); the edition caps as `formatBytes` shows them. */
const limitSize = (bytes: number, source: StorageLimitSource) => (source === 'override' ? `${fmtCount(Math.round(bytes / GIB))} GB` : formatBytes(bytes));

/**
 * The size limit and where it comes from (CRM-259): `SQL Server 2025 Express limit (50 GB)`, `SQL Server Express limit
 * (10 GB)`, `Set by an admin (40 GB)`, `No size cap on Standard Edition (64-bit)`.
 */
export function storageLimitLabel(limitBytes: number | null, source: StorageLimitSource, edition?: string): string {
    if (source === 'none' || limitBytes === null) return `No size cap on ${edition?.trim() || 'this SQL Server edition'}`;
    const size = limitSize(limitBytes, source);
    if (source === 'override') return `Set by an admin (${size})`;
    return `${source === 'express_2025' ? 'SQL Server 2025 Express' : 'SQL Server Express'} limit (${size})`;
}

/** The limit in force, in a sentence: `the 50 GB SQL Server 2025 Express limit`, `the 40 GB limit set by an admin`. */
export function storageLimitPhrase(s: Pick<StorageStatus, 'limitBytes' | 'limitSource'>): string {
    if (s.limitBytes === null || s.limitSource === 'none') return 'no size limit';
    const size = limitSize(s.limitBytes, s.limitSource);
    if (s.limitSource === 'override') return `the ${size} limit set by an admin`;
    return `the ${size} ${s.limitSource === 'express_2025' ? 'SQL Server 2025 Express' : 'SQL Server Express'} limit`;
}

/** Whole hours as `5 hours` / `1 hour`, and as days from two days on (`3 days`). */
export function hoursLabel(hours: number): string {
    const h = Math.max(0, Math.floor(hours));
    if (h < 1) return 'less than an hour';
    if (h < 48) return `${h} hour${h === 1 ? '' : 's'}`;
    const days = Math.floor(h / 24);
    return `${fmtCount(days)} days`;
}

/** How long ago an instant was at `now` (`useNow`): `12 minutes ago`, `5 hours ago`, `3 days ago`. `<Ago>` keeps counting. */
export function agoLabel(iso: string | null | undefined, now: number): string {
    if (!iso) return '';
    const ms = now - new Date(iso).getTime();
    if (!Number.isFinite(ms)) return '';
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    return `${hoursLabel(minutes / 60)} ago`;
}

/** `agoLabel` that keeps counting on a page left open. */
export function Ago({ iso }: { iso: string | null | undefined }) {
    return <>{agoLabel(iso, useNow().getTime())}</>;
}

/** A duration in minutes: `45 min`, `2 h 10 min`. */
export function minutesLabel(minutes: number | null | undefined): string {
    if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
    const m = Math.max(0, Math.round(minutes));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${fmtCount(h)} h ${rest} min` : `${fmtCount(h)} h`;
}

/** Time between two instants, as `minutesLabel`; under a minute → `< 1 min`. */
export function tookLabel(startIso: string, endIso: string): string {
    const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
    if (!Number.isFinite(ms) || ms < 0) return '—';
    if (ms < 60_000) return '< 1 min';
    return minutesLabel(ms / 60_000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `2026-11` → `Nov 2026`. */
export function monthLabel(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${y}` : month;
}

export const headCellSx = {
    fontSize: '0.72rem',
    fontWeight: 700,
    color: 'var(--crm-slate-600)',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    whiteSpace: 'nowrap',
    py: 1.1,
} as const;
export const cellSx = { py: 0.9, fontSize: '0.8rem', color: 'var(--crm-slate-700)', verticalAlign: 'top' } as const;
export const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;
export const monoSx = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.74rem' } as const;

export function TonePill({ tone, children, title }: { tone: Tone; children: React.ReactNode; title?: string }) {
    return (
        <Box
            component="span"
            title={title}
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 1,
                py: 0.15,
                borderRadius: '9999px',
                fontSize: '0.7rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                color: tone.color,
                backgroundColor: tone.bg,
                border: `1px solid ${tone.border}`,
            }}
        >
            {children}
        </Box>
    );
}

/** A titled card; `action` sits on the right of the title and wraps under it on phones. */
export function SectionCard({
    title,
    subtitle,
    action,
    children,
    padded = true,
}: {
    title: string;
    subtitle?: React.ReactNode;
    action?: React.ReactNode;
    children: React.ReactNode;
    /** false: the body runs edge to edge (tables). */
    padded?: boolean;
}) {
    return (
        <Box component="section" sx={{ ...surfaceSx, minWidth: 0, overflow: 'hidden' }}>
            <Box sx={{ px: 2, pt: 1.75, pb: padded ? 0 : 1.25, display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                    <Typography component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)' }}>
                        {title}
                    </Typography>
                    {subtitle && <Typography sx={{ ...hintSx, mt: 0.25 }}>{subtitle}</Typography>}
                </Box>
                {action && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{action}</Box>}
            </Box>
            <Box sx={padded ? { p: 2 } : undefined}>{children}</Box>
        </Box>
    );
}

/** A small fact tile: label, a big value, and a line or two under it. */
export function Tile({
    label,
    value,
    hint,
    icon,
    tone,
}: {
    label: string;
    value: React.ReactNode;
    hint?: React.ReactNode;
    icon: React.ReactNode;
    /** warning / error / success tint for the icon; brand otherwise. */
    tone?: 'warning' | 'error' | 'success' | 'neutral';
}) {
    const iconTone = tone ? TONES[tone] : null;
    return (
        <Box sx={{ ...surfaceSx, p: 1.75, display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
            <Box
                aria-hidden
                sx={{
                    width: 34,
                    height: 34,
                    borderRadius: '9px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    '& svg': { fontSize: 19 },
                    ...(iconTone
                        ? { color: iconTone.color, backgroundColor: iconTone.bg, border: `1px solid ${iconTone.border}` }
                        : { color: 'var(--crm-text-blue-600)', backgroundColor: 'var(--mui-palette-primary-soft)', border: '1px solid var(--mui-palette-primary-softBorder)' }),
                }}
            >
                {icon}
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
                <Typography component="div" sx={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--crm-slate-900)', lineHeight: 1.35, overflowWrap: 'anywhere' }}>
                    {value}
                </Typography>
                {hint && (
                    <Typography component="div" sx={{ ...hintSx, fontSize: '0.72rem', overflowWrap: 'anywhere' }}>
                        {hint}
                    </Typography>
                )}
            </Box>
        </Box>
    );
}

/** A section the server couldn't read: why, and (for a missing permission) the statement that grants it. */
export function SectionUnavailable({ what, reason, hint }: { what: string; reason?: SectionUnavailableReason; hint?: string }) {
    const permission = reason === 'permission';
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            <Alert severity={permission ? 'warning' : 'error'} sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                {permission
                    ? `The CRM's database login isn't allowed to read ${what}. A database administrator can allow it by running the statement below on the SQL Server.`
                    : `Could not read ${what}. The server log has the details; try Refresh in a minute.`}
            </Alert>
            {permission && hint && <CopyField label="Run on the SQL Server" value={hint} />}
        </Box>
    );
}

/** Loading placeholders for a panel. */
export function PanelSkeleton() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
            <Skeleton variant="rounded" height={56} sx={{ borderRadius: '10px' }} />
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' } }}>
                {[0, 1, 2].map((i) => (
                    <Skeleton key={i} variant="rounded" height={96} sx={{ borderRadius: '12px' }} />
                ))}
            </Box>
            <Skeleton variant="rounded" height={220} sx={{ borderRadius: '12px' }} />
        </Box>
    );
}

const WARNING_TONES: Record<string, Tone> = { critical: TONES.error, stale: TONES.error, warning: TONES.warning };
const WARNING_LABELS: Record<string, string> = { critical: 'Critical', stale: 'Stale', warning: 'Warning' };

/** The warnings the hourly check raised, newest first. */
export function WarningsList({ warnings, empty }: { warnings: SystemHealthWarningDto[]; empty: string }) {
    if (warnings.length === 0) return <Typography sx={hintSx}>{empty}</Typography>;
    return (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column' }}>
            {warnings.map((w, i) => (
                <Box
                    component="li"
                    key={w.id}
                    sx={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 1.25,
                        flexWrap: 'wrap',
                        py: 1,
                        borderTop: i === 0 ? 'none' : '1px solid var(--mui-palette-border-light)',
                    }}
                >
                    <TonePill tone={WARNING_TONES[w.level] ?? TONES.neutral}>{WARNING_LABELS[w.level] ?? w.level}</TonePill>
                    <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{w.title}</Typography>
                        <Typography sx={{ ...hintSx, fontSize: '0.72rem' }}>
                            {fmtInstant(w.createdAt)} · {w.recipients === 1 ? '1 admin notified' : `${fmtCount(w.recipients)} admins notified`}
                        </Typography>
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

/** A thin horizontal bar (share of a whole), brand coloured. `percent` 0–100. */
export function ShareBar({ percent, label }: { percent: number; label?: string }) {
    const value = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
    return (
        <Box
            role="img"
            aria-label={label ?? `${Math.round(value)}%`}
            sx={{ position: 'relative', height: 8, borderRadius: '9999px', backgroundColor: 'var(--mui-palette-background-hover)', overflow: 'hidden', minWidth: 60 }}
        >
            <Box sx={{ position: 'absolute', inset: 0, width: `${value}%`, borderRadius: '9999px', backgroundColor: 'var(--crm-text-blue-600)' }} />
        </Box>
    );
}
