'use client';

import React from 'react';
import Link from 'next/link';
import { Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import type { SvgIconComponent } from '@mui/icons-material';
import { surfaceSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { liftSx, riseSx, useMotion } from '@/components/common/motion/motion';

/**
 * The card every dashboard widget sits in (CRM-594): a coloured dot and title, the widget's own actions on the right
 * (or the customize tools while the dashboard is being changed), and the widget below. Cards rise in one after
 * another and lift under the pointer while the dashboard moves.
 */
export function WidgetCard({
    title,
    caption,
    dot,
    actions,
    index,
    still = false,
    children,
}: {
    title: string;
    /** The small line under the title (the report's module, the widget's kind). */
    caption?: string;
    /** The colour of the dot before the title; none without one. */
    dot?: string | null;
    /** Buttons at the end of the header. */
    actions?: React.ReactNode;
    /** Its place on the dashboard: later cards rise a moment later. */
    index: number;
    /** While the dashboard is being changed: the card doesn't lift, and what it shows can't be clicked. */
    still?: boolean;
    children: React.ReactNode;
}) {
    const motion = useMotion();
    return (
        <Box
            component="section"
            aria-label={title}
            sx={{ ...surfaceSx, height: '100%', display: 'flex', flexDirection: 'column', minWidth: 0, ...riseSx(motion, index), ...(still ? null : liftSx(motion)) }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 1.5, sm: 2 }, pt: 1.5, pb: 1, minWidth: 0, minHeight: 56 }}>
                {dot && <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: dot }} />}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h3" sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {title}
                    </Typography>
                    {caption && <Typography sx={{ ...hintSx, fontSize: '0.72rem' }}>{caption}</Typography>}
                </Box>
                {actions}
            </Box>
            <Box inert={still} sx={{ px: { xs: 1.5, sm: 2 }, pb: 2, flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', opacity: still ? 0.72 : 1 }}>
                {children}
            </Box>
        </Box>
    );
}

/** A small round-cornered icon button of a widget's header. */
export const widgetIconButtonSx = {
    width: 32,
    height: 32,
    borderRadius: '8px',
    color: 'var(--mui-palette-text-secondary)',
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

/** What a widget shows while its first read is on the way. */
export function WidgetLoading() {
    return (
        <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
            <CircularProgress size={22} aria-label="Loading" />
        </Box>
    );
}

/** What a widget shows with nothing to list: an icon and one line. */
export function WidgetEmpty({ Icon, text, tone = 'muted' }: { Icon: SvgIconComponent; text: string; tone?: 'muted' | 'success' }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 0.75, py: 3, flex: 1, textAlign: 'center' }}>
            <Icon sx={{ fontSize: 30, color: tone === 'success' ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-text-muted)' }} />
            <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{text}</Typography>
        </Box>
    );
}

/** The header button that opens the page behind a widget. */
export function WidgetOpenLink({ href, label }: { href: string; label: string }) {
    return (
        <Tooltip title={label}>
            <IconButton component={Link} href={href} size="small" aria-label={label} sx={widgetIconButtonSx}>
                <OpenInNewRoundedIcon sx={{ fontSize: 17 }} />
            </IconButton>
        </Tooltip>
    );
}

/** A row of a widget's list that opens a record or a page: a full-width link with a hover and focus state. */
export const widgetRowLinkSx = {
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
} as const;

/** One line of a widget's row that never wraps: the rest is cut with an ellipsis. */
export const oneLineSx = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;

/** The "and 4 more" link under a widget's list. */
export const widgetMoreLinkSx = {
    alignSelf: 'flex-start',
    px: 1,
    py: 0.5,
    fontSize: '0.78rem',
    fontWeight: 600,
    color: 'var(--crm-text-blue-700)',
    textDecoration: 'none',
    '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' },
} as const;
