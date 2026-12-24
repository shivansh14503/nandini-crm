'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Box } from '@mui/material';
import { Navbar } from '@/components/layout/Navbar';
import { dash, ellipsis, focusRing, HOVER, pressedSx, stillSx, surface, tint, type, type Sx } from '@/components/dashboards/kit/dash';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';
import { PulseIcon } from './PulseIcon';
import { pulseHref, type PulseTab } from './tabs';

const LABELS: Record<PulseTab, string> = { now: 'Right now', settings: 'Settings' };

export interface PulseFrameProps {
    /** The tabs the person may open. */
    tabs: readonly PulseTab[];
    open: PulseTab;
    /** The tab's own controls, at the right end of the header. */
    actions?: ReactNode;
    children: ReactNode;
}

/** The Pulse page around a tab: the menu bar, and one header with the tabs and what the open one can do. */
export function PulseFrame({ tabs, open, actions, children }: PulseFrameProps) {
    return (
        <Box sx={pageSx}>
            <Navbar />
            <TipLayer>
                <Box sx={mainSx}>
                    <Box component="header" sx={{ ...surface, ...headerSx }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '9px', mr: '6px' }}>
                            <Box component="span" aria-hidden sx={{ display: 'inline-flex', color: dash.accentText }}>
                                <PulseIcon sx={{ fontSize: 21 }} />
                            </Box>
                            <Box component="h1" sx={{ m: 0, ...type.title, fontSize: '1.0625rem', fontWeight: 700 }}>
                                Pulse
                            </Box>
                        </Box>
                        <Box component="nav" aria-label="Pulse" sx={{ display: 'flex', gap: '2px', minWidth: 0, maxWidth: '100%', overflowX: 'auto', scrollbarWidth: 'none' }}>
                            {tabs.map((tab) => (
                                <Box key={tab} component={Link} href={pulseHref(tab)} aria-current={tab === open ? 'page' : undefined} sx={tabSx(tab === open)}>
                                    {LABELS[tab]}
                                </Box>
                            ))}
                        </Box>
                        {actions && <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', ml: 'auto', minWidth: 0, maxWidth: '100%', width: { xs: '100%', md: 'auto' } }}>{actions}</Box>}
                    </Box>
                    {children}
                </Box>
            </TipLayer>
        </Box>
    );
}

const tabSx = (on: boolean): Sx => ({
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: 36,
    px: '13px',
    borderRadius: '9px',
    fontSize: '0.8125rem',
    fontWeight: on ? 600 : 500,
    color: on ? 'var(--crm-text-blue-900)' : dash.ink2,
    textDecoration: 'none',
    transition: `background-color ${HOVER}, color ${HOVER}`,
    ...ellipsis,
    flexShrink: 0,
    ...(on ? pressedSx() : { '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 7) } }),
    '@media (pointer: coarse)': { minHeight: 40 },
    ...focusRing,
    ...stillSx,
});

const pageSx: Sx = {
    minHeight: '100vh',
    backgroundColor: dash.page,
    // The bar above fades scrolled content into the page's own colour.
    '--crm-page-bg': dash.page,
    // Windows' high contrast wipes out what is drawn as a background: bars and marks (`data-ink`) keep theirs.
    '@media (forced-colors: active)': { '& [data-ink]': { forcedColorAdjust: 'none' } },
};
const mainSx: Sx = {
    maxWidth: 1688,
    mx: 'auto',
    px: { xs: '12px', sm: '16px', md: '24px' },
    pt: { xs: '14px', md: '20px' },
    pb: '40px',
    display: 'flex',
    flexDirection: 'column',
    gap: { xs: '12px', md: '14px' },
    minWidth: 0,
};
const headerSx: Sx = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', px: { xs: '14px', md: '16px' }, py: '10px' };
