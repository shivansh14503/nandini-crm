'use client';

import { useState, type ReactNode } from 'react';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Box } from '@mui/material';
import { useDisplayFormats } from '@/utils/formats';
import type { GoalDto } from '@/types/dashboardScreens.types';
import { dash, ellipsis, hueMark, hueText, stillSx, tint, tnum, wash, type Hue } from '../kit/dash';
import { Delta, type DeltaProps } from '../kit/Delta';
import { Figure } from '../kit/Figure';
import { exactFigure, shareText, shortFigure } from '../kit/numbers';
import { Sparkline } from '../kit/Sparkline';
import { GoalBar } from '../kit/Tiles';
import { Enlarged } from './Enlarged';
import { NOTE, NUMBER_LINE, TILE_GAP, TILE_PAD, type TileFace, type TileFit } from './wallFit';
import { wallCard, wallText } from './wallLook';
import { useWallSize } from './wallSize';

export interface WallTile {
    key: string;
    label: string;
    /** A count or an amount; a length of time is written out: `6h 8m`. */
    value: number | string;
    money?: boolean;
    /** The one number of the wall that says something is wrong (`bad`), or about to be (`warn`). */
    tone?: 'bad' | 'warn';
    /** Larger than its neighbours: what the wall is about, or what is wrong. */
    big?: boolean;
    /** Beside or under the number: how it changed, how many records it stands for. */
    note?: ReactNode;
    /** The note in words, for screen readers. */
    said?: string;
    foot?: WallFoot | null;
}

/** What stands along the bottom of a tile: `historyFoot`, `goalFoot` or `shareFoot`. */
export interface WallFoot {
    height: number;
    /** The room its words need. */
    width?: number;
    /** It goes from edge to edge. */
    bleed?: boolean;
    body: ReactNode;
}

export const faceOf = ({ label, value, money = false, big = false, tone, note, foot }: WallTile): TileFace => ({
    big,
    words: Math.max(label.length * 16.2 + (tone ? 44 : 0), typeof note === 'string' ? note.length * 12.6 : 0, foot?.width ?? 0),
    noted: Boolean(note),
    foot: foot?.height ?? 0,
    text: typeof value === 'number' ? shortFigure(value, money) : value,
});

/** The giant numbers. Together they answer the wall's question; at most one of them has a colour. */
export function WallNumbers({ tiles, fit }: { tiles: readonly WallTile[]; fit: TileFit }) {
    useDisplayFormats();
    const tallest = tiles.some((tile) => tile.big) ? fit.big : fit.number;
    return (
        <Box sx={{ display: 'grid', gap: `${TILE_GAP}px`, flexShrink: 0 }} style={{ gridTemplateColumns: fit.columns }}>
            {tiles.map((tile, i) => {
                const type = tile.big ? fit.big : fit.number;
                // In a row the smaller numbers stand on the line of the larger one.
                const line = fit.spans.every((span) => span === 1) ? tallest : type;
                return <Tile key={tile.key} tile={tile} type={type} line={line} span={fit.spans[i]} height={fit.heights[i]} footed={fit.feet[i]} />;
            })}
        </Box>
    );
}

/** From the bottom of a line to the letters' own line, of the type size (the app font at `NUMBER_LINE`). */
const UNDER = 0.186;

interface TileProps {
    tile: WallTile;
    /** Of its number, and of the largest one in its row. */
    type: number;
    line: number;
    span: number;
    height: number;
    footed: boolean;
}

function Tile({ tile: { label, value, money = false, tone, note, said, foot }, type, line, span, height, footed }: TileProps) {
    const { form } = useWallSize();
    const pad = TILE_PAD[form];
    const exact = typeof value === 'number' ? exactFigure(value, money) : value;
    const Icon = tone === 'bad' ? ErrorOutlineIcon : WarningAmberIcon;
    const color = tone ? hueText(tone) : dash.ink;
    return (
        <Box
            role="img"
            aria-label={`${label}: ${exact}${said ? `, ${said}` : ''}`}
            sx={{
                ...wallCard,
                display: 'flex',
                flexDirection: 'column',
                px: `${pad}px`,
                pt: '24px',
                ...(tone ? { backgroundColor: wash(dash[tone], 10), borderColor: tint(dash[tone], 45) } : {}),
            }}
            style={{ height, gridColumn: span > 1 ? `span ${span}` : undefined }}
        >
            <Changed value={exact} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', height: 37, ...wallText.label, ...(form === 'phone' ? { fontSize: 24 } : {}), ...(tone ? { color, fontWeight: 600 } : {}) }}>
                {tone && <Icon sx={{ fontSize: 32 }} />}
                <Box component="span" sx={ellipsis}>
                    {label}
                </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', whiteSpace: 'nowrap', mt: '4px', lineHeight: NUMBER_LINE, fontWeight: 600, letterSpacing: '-0.03em', color, ...tnum }} style={{ height: line * NUMBER_LINE, fontSize: type, paddingBottom: (line - type) * UNDER }}>
                {typeof value === 'number' ? <Figure value={value} money={money} /> : <Length text={value} />}
            </Box>
            {note && (
                <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', height: NOTE, ...wallText.small, whiteSpace: 'nowrap' }}>
                    {typeof note === 'string' ? (
                        <Box component="span" sx={ellipsis}>
                            {note}
                        </Box>
                    ) : (
                        note
                    )}
                </Box>
            )}
            {footed && foot && <Box sx={{ mt: 'auto', ...(foot.bleed ? { mx: `${-pad}px` } : {}) }}>{foot.body}</Box>}
        </Box>
    );
}

/** `6h 8m` with small letters: the figures are what is read from across the room. */
const Length = ({ text }: { text: string }) => (
    <span>
        {text.split(/(\d+)/).map((part, i) =>
            /\d/.test(part) ? (
                part
            ) : (
                <Box key={i} component="span" sx={{ fontSize: '0.55em', fontWeight: 500, letterSpacing: 0, opacity: 0.72, whiteSpace: 'pre' }}>
                    {part}
                </Box>
            ),
        )}
    </span>
);

/** A breath of colour over a number that just changed, so the eye finds what is new. Nothing on the first look. */
function Changed({ value }: { value: string }) {
    const [seen, setSeen] = useState({ value, turns: 0 });
    if (seen.value !== value) setSeen({ value, turns: seen.turns + 1 });
    return (
        seen.turns > 0 && (
            <Box
                key={seen.turns}
                aria-hidden
                sx={{ position: 'absolute', inset: 0, opacity: 0, backgroundColor: tint(dash.accent, 16), '@keyframes wall-changed': { from: { opacity: 1 }, to: { opacity: 0 } }, animation: 'wall-changed 1.5s ease-out', pointerEvents: 'none', ...stillSx }}
            />
        )
    );
}

/** How a number changed, and against which days if that is still to be said. Grey either way: colour is for what is wrong. */
export const WallChange = ({ against, ...figures }: Pick<DeltaProps, 'value' | 'previous' | 'money' | 'base' | 'against'>) => (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <Enlarged sx={{ flexShrink: 0, display: 'flex' }}>
            <Delta {...figures} more="neutral" />
        </Enlarged>
        {against && figures.previous !== null && (
            <Box component="span" sx={ellipsis}>
                vs {against}
            </Box>
        )}
    </Box>
);

/** A number's history, faint and from edge to edge, over the same days as the chart under it. */
export const historyFoot = (values: readonly (number | null)[], hue: Hue): WallFoot => ({
    height: 86,
    bleed: true,
    body: (
        <Enlarged sx={{ opacity: 0.55 }}>
            <Sparkline values={values} color={hueMark(hue)} height={40} />
        </Enlarged>
    ),
});

/** How far a number is into its goal, and where an even pace would be by now. */
export const goalFoot = (goal: GoalDto, money: boolean, hue: Hue): WallFoot => ({
    height: 104,
    width: 300,
    body: (
        <Enlarged sx={{ mb: '11px' }}>
            <GoalBar goal={goal} money={money} hue={hue} height={20} />
        </Enlarged>
    ),
});

/** The bar of something that would be a problem, while another number is the worse one: neither good nor bad. */
export const QUIET_BAR = tint(dash.ink2, 50);

/** A part of a whole as one slim bar. `name` says what part, where the tile itself doesn't. */
export const shareFoot = (part: number, whole: number, fill: string, name?: string): WallFoot => ({
    height: name ? 82 : 50,
    width: name ? name.length * 13 + 80 : 0,
    body: (
        <Box sx={{ mb: name ? '20px' : '28px' }}>
            <Enlarged sx={{ height: 7, borderRadius: '4px', backgroundColor: dash.track, overflow: 'hidden' }}>
                <Box sx={{ height: '100%', borderRadius: '4px' }} style={{ width: whole > 0 && part > 0 ? `max(${Math.min(100, (100 * part) / whole)}%, 4px)` : 0, background: fill }} />
            </Enlarged>
            {name && (
                <Box sx={{ mt: '8px', display: 'flex', justifyContent: 'space-between', gap: '12px', ...wallText.small, whiteSpace: 'nowrap' }}>
                    <Box component="span" sx={ellipsis}>
                        {name}
                    </Box>
                    <Box component="span" sx={{ fontWeight: 600, color: dash.ink2 }}>
                        {shareText(part, whole)}
                    </Box>
                </Box>
            )}
        </Box>
    ),
});
