'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, ButtonBase, Skeleton, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { errorMessage, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { useMyDay } from '@/hooks/queries/useDashboards';
import { getModuleColor } from '@/theme/moduleColors';
import type { MyDayKey, MyDaySection } from '@/types/dashboard.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { CountUp } from '@/components/common/motion/CountUp';
import { glowSx, liftSx, riseSx, useMotion } from '@/components/common/motion/motion';
import { MyDayDrawer } from './MyDayDrawer';
import { MY_DAY_META, tileHint } from './myDayUi';

/**
 * My Day (CRM-594): the strip on top of every dashboard. One tile per thing that waits for the user today (schedule,
 * overdue work, approvals, tickets, renewals), each with its number, what needs attention, and the list behind it
 * one tap away. Only the tiles the user's role may see are shown; the strip refreshes with the page.
 */

/** How many times `value` changed since the tile appeared: a refresh that moves a number makes the tile glow once. */
function useChanges(value: number): number {
    const [seen, setSeen] = useState({ value, changes: 0 });
    if (seen.value !== value) setSeen({ value, changes: seen.changes + 1 });
    return seen.changes;
}

const ACCENT = { main: 'var(--mui-palette-primary-main)', soft: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)' } as const;

function Tile({ section, today, index, onOpen }: { section: MyDaySection; today: string; index: number; onOpen: () => void }) {
    const motion = useMotion();
    const meta = MY_DAY_META[section.key];
    const color = meta.module ? getModuleColor(meta.module) : ACCENT;
    const Icon = meta.icon;
    const hint = tileHint(section, today);
    const clear = section.count === 0;
    const attention = section.alert > 0;
    const changes = useChanges(section.count);
    return (
        <ButtonBase
            onClick={onOpen}
            aria-label={`${meta.label}: ${fmtCount(section.count)}. ${hint}. Show the list.`}
            sx={{
                ...surfaceSx,
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                textAlign: 'left',
                gap: 0.5,
                p: { xs: 1.25, sm: 1.5 },
                minWidth: 0,
                overflow: 'hidden',
                // A wash of the tile's own colour, so the five read apart at a glance.
                backgroundImage: `linear-gradient(160deg, color-mix(in srgb, ${color.main} 9%, transparent) 0%, transparent 55%)`,
                ...riseSx(motion, index),
                ...liftSx(motion),
                '&:hover': { borderColor: 'var(--crm-blue-300)' },
                '&:focus-visible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
            }}
        >
            {changes > 0 && <Box key={changes} aria-hidden sx={{ position: 'absolute', inset: 0, borderRadius: 'inherit', pointerEvents: 'none', ...glowSx(motion) }} />}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                <Box
                    aria-hidden
                    sx={{
                        width: 32,
                        height: 32,
                        borderRadius: '9px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        color: color.main,
                        backgroundColor: color.soft,
                        border: `1px solid ${color.border}`,
                    }}
                >
                    <Icon sx={{ fontSize: 18 }} />
                </Box>
                <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {meta.label}
                </Typography>
                {attention && <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: `var(--mui-palette-${meta.alertTone}-main)` }} />}
            </Box>
            <Typography
                component="span"
                sx={{
                    fontSize: { xs: '1.6rem', sm: '1.9rem' },
                    fontWeight: 800,
                    lineHeight: 1.1,
                    fontVariantNumeric: 'tabular-nums',
                    color: clear ? 'var(--mui-palette-text-muted)' : 'var(--crm-slate-900)',
                }}
            >
                <CountUp value={section.count} format={fmtCount} />
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                {clear && <CheckCircleRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'var(--mui-palette-success-main)', flexShrink: 0 }} />}
                <Typography
                    sx={{
                        ...hintSx,
                        fontSize: '0.74rem',
                        fontWeight: attention ? 700 : 500,
                        color: attention ? `var(--mui-palette-${meta.alertTone}-main)` : 'var(--mui-palette-text-secondary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                    }}
                >
                    {hint}
                </Typography>
            </Box>
        </ButtonBase>
    );
}

const gridSx = (tiles: number) =>
    ({
        display: 'grid',
        gap: { xs: 1, sm: 1.5 },
        gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: `repeat(${Math.min(tiles, 3)}, minmax(0, 1fr))`, md: `repeat(${tiles}, minmax(0, 1fr))` },
        minWidth: 0,
    }) as const;

export function MyDayStrip() {
    useDisplayFormats();
    const myDay = useMyDay();
    const [openKey, setOpenKey] = useState<MyDayKey | null>(null);
    const data = myDay.data;

    if (myDay.isError && !data) {
        return (
            <Alert
                severity="warning"
                action={
                    <Button color="inherit" size="small" onClick={() => void myDay.refetch()}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(myDay.error, 'Could not load My Day.')}
            </Alert>
        );
    }
    // Nothing of My Day is open to this role: the page starts at its widgets.
    if (data && data.sections.length === 0) return null;

    return (
        <Box component="section" aria-label="My day" sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Typography component="h2" sx={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', ...sectionTitleCaseSx }}>
                My day
            </Typography>
            {data ? (
                <Box sx={gridSx(data.sections.length)}>
                    {data.sections.map((section, index) => (
                        <Tile key={section.key} section={section} today={data.day} index={index} onOpen={() => setOpenKey(section.key)} />
                    ))}
                </Box>
            ) : (
                <Box sx={gridSx(4)} aria-busy>
                    {Array.from({ length: 4 }, (_, i) => (
                        <Skeleton key={i} variant="rounded" height={112} sx={{ borderRadius: '12px' }} />
                    ))}
                </Box>
            )}
            {data && <MyDayDrawer section={data.sections.find((s) => s.key === openKey) ?? null} today={data.day} onClose={() => setOpenKey(null)} />}
        </Box>
    );
}
