'use client';

import React from 'react';
import Link from 'next/link';
import { Box, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import { hintSx } from '@/components/reports/reportUi';
import type { MyDayRow, MyDaySection, MyDayTone } from '@/types/dashboard.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { oneLineSx, WidgetEmpty, widgetMoreLinkSx, widgetRowLinkSx } from '../WidgetCard';
import { MY_DAY_META, rowHref, rowWhen } from './myDayUi';

/**
 * The rows of one My Day section (CRM-594): when, what, about whom, and a chip for a state that needs attention.
 * Each row opens its record. Shown in the tile's drawer, in the "My work" widgets and in Needs attention (CRM-672).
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
        <Box component={Link} href={rowHref(row)} role="listitem" sx={widgetRowLinkSx}>
            <Box aria-hidden sx={{ width: 3, alignSelf: 'stretch', borderRadius: '2px', flexShrink: 0, backgroundColor: TONE_COLOR[row.tone] }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                    sx={{
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        color: done ? 'var(--mui-palette-text-secondary)' : 'var(--crm-slate-900)',
                        textDecoration: done ? 'line-through' : 'none',
                        ...oneLineSx,
                    }}
                >
                    {row.title}
                </Typography>
                {row.subtitle && <Typography sx={{ ...hintSx, fontSize: '0.74rem', ...oneLineSx }}>{row.subtitle}</Typography>}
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

/** A list of such rows, with how many it leaves out and the page that has them; one line saying so when it is empty. */
export function WorkRows({ rows, label, today, clear, more, allHref }: { rows: MyDayRow[]; label: string; today: string; clear: string; more: number; allHref: string }) {
    useDisplayFormats();
    if (rows.length === 0) return <WidgetEmpty Icon={CheckCircleOutlineRoundedIcon} text={clear} tone="success" />;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
            <Box role="list" aria-label={label} sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
                {rows.map((row) => (
                    <Row key={row.key} row={row} today={today} />
                ))}
            </Box>
            {more > 0 && (
                <Box component={Link} href={allHref} sx={widgetMoreLinkSx}>
                    and {fmtCount(more)} more
                </Box>
            )}
        </Box>
    );
}

export function MyDayRows({ section, today, limit }: { section: MyDaySection; today: string; limit?: number }) {
    const meta = MY_DAY_META[section.key];
    const rows = limit ? section.rows.slice(0, limit) : section.rows;
    // Rows the list leaves out: finished items aren't part of `count`, so only what is still open is promised.
    const open = rows.filter((row) => row.tone !== 'done').length;
    return <WorkRows rows={rows} label={meta.label} today={today} clear={meta.clear} more={Math.max(0, section.count - open)} allHref={meta.allHref(today)} />;
}
