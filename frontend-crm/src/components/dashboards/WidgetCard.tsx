'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { surfaceSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { liftSx, riseSx, useMotion } from './motion/motion';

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
