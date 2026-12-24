'use client';

import { Children, isValidElement, type ReactNode } from 'react';
import { Box } from '@mui/material';
import { CardHeading, useCardName } from './CardHeading';
import { staleSx, type, type Sx } from './dash';

/** Between the cards of a dashboard, both ways. */
export const GAP = { xs: '12px', md: '16px' } as const;

/** The room a tile needs to read well, with the gap beside it (px), and from how wide a dashlet on two of them can do with less, as on a phone. */
const TILE = 187;
const PAIR = 300;
const roomFor = (tiles: number) => `@container (min-width: ${tiles * TILE}px)`;
const rowOf = (tiles: number) => ({ gridTemplateColumns: `repeat(${tiles}, minmax(0, 1fr))` });
/** Every tile as wide as the others, whatever the rule before said. */
const EVEN: Sx = { '& > :nth-of-type(n)': { gridColumn: 'auto' } };

/**
 * Where `count` tiles stand by the width of their dashlet: all in one row, else three and three, else two by two as on a
 * phone, else one under the other. What doesn't fill a row stands first, and wider, so that no row has a hole.
 */
const tilesSx = (count: number): Sx => ({
    ...rowOf(1),
    [`@container (min-width: ${PAIR}px)`]: { ...rowOf(2), ...(count % 2 ? { '& > :first-of-type': { gridColumn: '1 / -1' } } : {}) },
    ...(count === 5 ? { [roomFor(3)]: { ...rowOf(6), '& > :nth-of-type(n)': { gridColumn: 'span 2' }, '& > :nth-of-type(-n + 2)': { gridColumn: 'span 3' } } } : {}),
    ...(count === 6 ? { [roomFor(3)]: rowOf(3) } : {}),
    [roomFor(count)]: { ...rowOf(count), ...EVEN },
});

/** Rows of a card as wide as the page stand in two or three columns: a name and its figure stay close enough to be read together. */
export const columnsSx: Sx = { columnGap: '36px', '& > li': { breakInside: 'avoid' }, '@container (min-width: 760px)': { columnCount: 2 }, '@container (min-width: 1180px)': { columnCount: 3 } };

export interface GrowProps {
    children: ReactNode;
    /** The least the plot takes (px). */
    min?: { xs: number; md: number };
}

/** Around one `ChartFrame`: its plot takes the height that is left on the card, so that beside a taller card it leaves no hole under itself. */
export const Grow = ({ children, min = { xs: 190, md: 236 } }: GrowProps) => (
    <Box
        sx={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            '& [role="group"]': { flex: 1, display: 'flex', flexDirection: 'column' },
            // The plot; the labels under it keep their height.
            '& [role="group"] > :first-of-type': { flex: '1 0 auto', height: 'auto', minHeight: min },
        }}
    >
        {children}
    </Box>
);

export interface TileRowProps {
    /** What the row is called where no board gives it a name. */
    title: string;
    /** Old numbers while others are being read. */
    stale?: boolean;
    /** One tile after the other. */
    children: ReactNode;
}

/** A dashlet of headline tiles: a slim line with its name over them, and no card around them, for each of them is one. */
export function TileRow({ title, stale = false, children }: TileRowProps) {
    const tiles = Children.toArray(children);
    return (
        <Box component="section" aria-label={useCardName(title)} sx={{ minWidth: 0, containerType: 'inline-size' }}>
            <CardHeading title={title} sx={{ mb: '4px', px: '4px', '& h2': { ...type.label, fontWeight: 600 } }} />
            <Box sx={{ display: 'grid', gap: GAP, ...tilesSx(tiles.length), ...staleSx(stale) }}>
                {tiles.map((tile, i) => (
                    // Each in a box: some tiles are buttons and some are not, and the grid counts them by their place.
                    <Box key={isValidElement(tile) ? tile.key : i} sx={{ display: 'grid', minWidth: 0 }}>
                        {tile}
                    </Box>
                ))}
            </Box>
        </Box>
    );
}
