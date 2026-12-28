'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { Navbar } from '@/components/layout/Navbar';
import { dash, type Sx } from '@/components/dashboards/kit/dash';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';

/** Around every Pulse screen, and the Customer health page: the menu bar, the page's width and its tooltips. */
export const PulseShell = ({ children }: { children: ReactNode }) => (
    <Box sx={pageSx}>
        <Navbar />
        <TipLayer>
            <Box sx={mainSx}>{children}</Box>
        </TipLayer>
    </Box>
);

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
