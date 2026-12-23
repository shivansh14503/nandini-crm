'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, ellipsis, staleSx } from '../kit/dash';
import { Ghost } from '../kit/States';
import { Enlarged } from './Enlarged';
import { EDGE, fitPanels, fitTiles, GAP, TILE_GAP, TILE_PAD, type TileFace } from './wallFit';
import { wallCard, wallText } from './wallLook';
import { faceOf, WallNumbers, type WallTile } from './WallNumbers';
import { useWallSize } from './wallSize';

export interface WallPanel {
    key: string;
    title: string;
    /** What its marks stand for, beside the title: `LegendItem`s of the kit. */
    legend?: ReactNode;
    /** Its part of the row, against the other panels. */
    share: number;
    /** The least height it can be read at, for a window that stacks its panels. */
    least: number;
    /** Draws it into the height that is left under its title. */
    draw: (height: number) => ReactNode;
}

const PANEL = { x: 28, top: 22, title: 40, gap: 12, bottom: 26 } as const;
const PANEL_REST = PANEL.top + PANEL.title + PANEL.gap + PANEL.bottom;
/** What a panel holds besides rows of this height. */
export const heightFor = (rows: number, each: number) => rows * each + PANEL_REST;

export interface WallBodyProps {
    tiles: readonly WallTile[];
    /** One or two trends or lists. */
    panels: readonly WallPanel[];
    /** The numbers are still those of the people or the period shown before. */
    stale?: boolean;
}

/** A fixed wall: the giant numbers, and under them what drives them. It fills the window; only a small one scrolls. */
export function WallBody({ tiles, panels, stale = false }: WallBodyProps) {
    const size = useWallSize();
    const { x, bottom } = EDGE[size.form];
    const fit = fitTiles(tiles.map(faceOf), size);
    const { columns, heights } = fitPanels(panels, fit.total, size);
    return (
        <Box sx={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: `${GAP}px`, pt: `${GAP}px`, px: `${x}px`, pb: `${bottom}px`, ...staleSx(stale) }} style={{ zoom: size.zoom }}>
            <WallNumbers tiles={tiles} fit={fit} />
            {panels.length > 0 && (
                <Box sx={{ display: 'grid', gap: `${GAP}px` }} style={{ gridTemplateColumns: columns }}>
                    {panels.map(({ key, title, legend, draw }, i) => (
                        <Box key={key} component="section" aria-label={title} sx={{ ...wallCard, display: 'flex', flexDirection: 'column', px: `${PANEL.x}px`, pt: `${PANEL.top}px`, pb: `${PANEL.bottom}px` }} style={{ height: heights[i] }}>
                            <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', columnGap: '24px', height: PANEL.title, mb: `${PANEL.gap}px` }}>
                                <Box component="h2" sx={{ m: 0, ...wallText.label, fontWeight: 600, color: dash.ink, ...ellipsis }}>
                                    {title}
                                </Box>
                                {legend && <Enlarged sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: '12px' }}>{legend}</Enlarged>}
                            </Box>
                            {draw(heights[i] - PANEL_REST)}
                        </Box>
                    ))}
                </Box>
            )}
        </Box>
    );
}

const GHOST: TileFace = { text: '000', big: false, words: 0, noted: true, foot: 86 };

/** The same wall before its first numbers: grey where they will stand, and as still. */
export function WallGhost({ tiles }: { tiles: number }) {
    const size = useWallSize();
    const { x, bottom } = EDGE[size.form];
    const fit = fitTiles(Array.from({ length: tiles }, (_, i) => ({ ...GHOST, big: i === 0 })), size);
    const { columns, heights } = fitPanels([{ share: 64, least: 360 }, { share: 36, least: 400 }], fit.total, size);
    return (
        <Box aria-busy aria-label="Loading" sx={{ display: 'flex', flexDirection: 'column', gap: `${GAP}px`, pt: `${GAP}px`, px: `${x}px`, pb: `${bottom}px` }} style={{ zoom: size.zoom }}>
            <Box sx={{ display: 'grid', gap: `${TILE_GAP}px` }} style={{ gridTemplateColumns: fit.columns }}>
                {fit.heights.map((height, i) => (
                    <Box key={i} sx={{ ...wallCard, px: `${TILE_PAD[size.form]}px`, pt: '30px' }} style={{ height, gridColumn: `span ${fit.spans[i]}` }}>
                        <Ghost sx={{ width: '52%', height: 24, borderRadius: '10px' }} />
                        <Ghost sx={{ width: '78%', height: 104, mt: '26px', borderRadius: '16px' }} />
                    </Box>
                ))}
            </Box>
            <Box sx={{ display: 'grid', gap: `${GAP}px` }} style={{ gridTemplateColumns: columns }}>
                {heights.map((height, i) => (
                    <Box key={i} sx={{ ...wallCard, p: '30px 28px' }} style={{ height }}>
                        <Ghost sx={{ width: '24%', height: 24, borderRadius: '10px', mb: '26px' }} />
                        <Ghost sx={{ height: 'calc(100% - 50px)', borderRadius: '16px' }} />
                    </Box>
                ))}
            </Box>
        </Box>
    );
}
