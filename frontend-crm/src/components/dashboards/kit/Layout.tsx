'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { Sx } from './dash';

/** Between the cards of a dashboard, both ways. */
export const GAP = { xs: '12px', md: '16px' } as const;

export interface ColumnsProps {
    /** How wide each card is next to the others: `[7, 5]`. */
    parts: readonly number[];
    /** The screen width from which they stand side by side; below it they stack. */
    from?: 'sm' | 'md' | 'lg';
    children: ReactNode;
    sx?: Sx;
}

/** A row of cards. Give it as many children as it has parts. */
export const Columns = ({ parts, from = 'lg', children, sx }: ColumnsProps) => (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', [from]: parts.map((part) => `minmax(0, ${part}fr)`).join(' ') }, gap: GAP, ...sx }}>{children}</Box>
);

/** Headline tiles side by side; two by two on phones, where the first takes the whole row when their number is odd. */
export const TileRow = ({ count, label, children }: { count: number; label: string; children: ReactNode }) => (
    <Box
        role="group"
        aria-label={label}
        sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${count > 4 ? 3 : Math.max(1, count)}, minmax(0, 1fr))`, lg: `repeat(${Math.max(1, count)}, minmax(0, 1fr))` },
            gap: GAP,
            ...(count % 2 ? { '& > :first-of-type': { gridColumn: { xs: '1 / -1', md: 'auto' } } } : {}),
        }}
    >
        {children}
    </Box>
);
