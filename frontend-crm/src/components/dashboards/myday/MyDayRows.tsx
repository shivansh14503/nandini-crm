'use client';

import React from 'react';
import Link from 'next/link';
import { Box, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import { hintSx } from '@/components/reports/reportUi';
import type { MyDayRow, MyDaySection, MyDayTone } from '@/types/dashboard.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { MY_DAY_META, rowHref, rowWhen } from './myDayUi';

/**
 * The rows of one My Day section (CRM-594): when, what, about whom, and a chip for a state that needs attention.
 * Each row opens its record. Shown in the tile's drawer and in the "My work" widgets.
 */

const TONE_COLOR: Record<MyDayTone, string> = {
    default: 'var(--mui-palette-border-strong)',
    done: 'var(--mui-palette-success-main)',
    warning: 'var(--mui-palette-warning-main)',
    danger: 'var(--mui-palette-error-main)',
};

const TAG_SX: Record<'warning' | 'danger' | 'default', { color: string; backgroundColor: string; borderColor: string }> = {
    default: { color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-subtle)', borderColor: 'var(--mui-palette-border-main)' },
    warning: { color: 'var(--mui-palette-warning-main)', backgroundColor: 'var(--mui-palette-warning-soft)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    danger: { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
};

function Row({ row, today }: { row: MyDayRow; today: string }) {
    const done = row.tone === 'done';
    const when = rowWhen(row, today);
    return (
        <Box
            component={Link}
            href={rowHref(row)}
            role="listitem"
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                minHeight: 44,
                px: 1,
                py: 0.75,
                borderRadius: '8px',
                textDecoration: 'none',
                minWidth: 0,
                transition: 'background-color 0.15s ease',
                '&:hover, &:focus-visible': { backgroundColor: 'var(--mui-palette-background-hover)', outline: 'none' },
                '&:focus-visible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
            }}
        >
            <Box aria-hidden sx={{ width: 3, alignSelf: 'stretch', borderRadius: '2px', flexShrink: 0, backgroundColor: TONE_COLOR[row.tone] }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                    sx={{
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        color: done ? 'var(--mui-palette-text-secondary)' : 'var(--crm-slate-900)',
                        textDecoration: done ? 'line-through' : 'none',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                    }}
                >
                    {row.title}
                </Typography>
                {row.subtitle && <Typography sx={{ ...hintSx, fontSize: '0.74rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.subtitle}</Typography>}
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.25, flexShrink: 0, maxWidth: '45%' }}>
                {when && (
                    <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: row.tone === 'danger' ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)' }}>
                        {when}
                    </Typography>
                )}
                {row.tag && (
                    <Box component="span" sx={{ px: 0.75, borderRadius: '999px', border: '1px solid', fontSize: '0.66rem', fontWeight: 700, lineHeight: 1.7, whiteSpace: 'nowrap', ...TAG_SX[row.tone === 'done' ? 'default' : row.tone] }}>
                        {row.tag}
                    </Box>
                )}
            </Box>
        </Box>
    );
}

export function MyDayRows({ section, today, limit }: { section: MyDaySection; today: string; limit?: number }) {
    useDisplayFormats();
    const meta = MY_DAY_META[section.key];
    const rows = limit ? section.rows.slice(0, limit) : section.rows;
    // Rows the list leaves out: finished items aren't part of `count`, so only what is still open is promised.
    const open = rows.filter((row) => row.tone !== 'done').length;
    const more = Math.max(0, section.count - open);

    if (rows.length === 0) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 0.75, py: 3, flex: 1, textAlign: 'center' }}>
                <CheckCircleOutlineRoundedIcon sx={{ fontSize: 30, color: 'var(--mui-palette-success-main)' }} />
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{meta.clear}</Typography>
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
            <Box role="list" aria-label={meta.label} sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
                {rows.map((row) => (
                    <Row key={row.key} row={row} today={today} />
                ))}
            </Box>
            {more > 0 && (
                <Box
                    component={Link}
                    href={meta.allHref(today)}
                    sx={{ alignSelf: 'flex-start', px: 1, py: 0.5, fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-text-blue-700)', textDecoration: 'none', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' } }}
                >
                    and {fmtCount(more)} more
                </Box>
            )}
        </Box>
    );
}
