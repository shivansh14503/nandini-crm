'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { dash, staleSx, surface, type Sx } from '@/components/dashboards/kit/dash';

export interface PulseCardProps {
    title: string;
    /** Under the title: what the card tells, or how to read it, in one line. */
    hint?: ReactNode;
    /** At the right end of the heading: a legend, a filter, a switch. */
    aside?: ReactNode;
    /** Old numbers while others are being read. */
    stale?: boolean;
    children: ReactNode;
    sx?: Sx;
}

/** A panel of the Pulse screens: a heading band and what it is about. What is inside brings its own padding. */
export function PulseCard({ title, hint, aside, stale = false, children, sx }: PulseCardProps) {
    return (
        <Box component="section" aria-label={title} sx={{ ...surface, overflow: 'hidden', display: 'flex', flexDirection: 'column', ...sx }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px', minHeight: 44, px: '16px', py: '6px', backgroundColor: 'var(--mui-palette-background-hover)', borderBottom: `1px solid ${dash.line}` }}>
                <Box sx={{ flex: hint ? '1 1 240px' : '1 1 auto', minWidth: 0 }}>
                    <Box component="h2" sx={{ m: 0, fontSize: '0.79rem', fontWeight: 700, lineHeight: 1.35, color: dash.ink, ...sectionTitleCaseSx }}>
                        {title}
                    </Box>
                    {hint && <Box sx={{ mt: '1px', fontSize: '0.75rem', lineHeight: 1.4, color: dash.ink2 }}>{hint}</Box>}
                </Box>
                {aside}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, ...staleSx(stale) }}>{children}</Box>
        </Box>
    );
}
