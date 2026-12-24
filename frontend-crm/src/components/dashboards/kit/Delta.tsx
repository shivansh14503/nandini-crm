'use client';

import { Box } from '@mui/material';
import { dash, tnum, type Sx } from './dash';
import { Figure } from './Figure';
import { exactFigure } from './numbers';

export interface DeltaProps {
    value: number;
    /** What it is compared with; null = nothing. */
    previous: number | null;
    money?: boolean;
    /** Whether more is good (green), bad (red) or neither (grey). */
    more?: 'good' | 'bad' | 'neutral';
    /** The days it is compared with, as text: `1–22 Nov`. Shown after the change where there is room for them, and in the tooltip. */
    against?: string;
    /** Leave the days to the tooltip. */
    brief?: boolean;
    /** How many records the earlier figure is made of: a change from a handful says nothing. Default: the figure itself. */
    base?: number;
    sx?: Sx;
}

/** From this many records on, a change is a percentage; below, only what it was. */
const SMALL_BASE = 5;

const Arrow = ({ up }: { up: boolean }) => (
    <svg width="8" height="7" viewBox="0 0 8 7" aria-hidden focusable="false" style={{ flexShrink: 0, transform: up ? undefined : 'rotate(180deg)' }}>
        <path d="M4 0.6 7.6 6.4H0.4z" fill="currentColor" />
    </svg>
);

/** How a figure changed against the period before: `▲ 13%`, `±0%`, or `was 3` when there was too little to compare with. */
export function Delta({ value, previous, money = false, more = 'good', against, brief = false, base, sx }: DeltaProps) {
    if (previous === null) return null;
    const was = exactFigure(previous, money);
    const days = against && !brief ? <span>vs {against}</span> : null;
    const small = (base ?? (money ? SMALL_BASE : previous)) < SMALL_BASE || previous <= 0;
    const change = previous > 0 ? ((value - previous) / previous) * 100 : 0;
    const rounded = Math.round(Math.abs(change));
    const up = value > previous;
    const tone = small || rounded === 0 || more === 'neutral' ? dash.muted : up === (more === 'good') ? dash.goodText : dash.badText;
    const text = Math.abs(change) > 999 ? '10×+' : `${rounded}%`;
    return (
        <Box
            component="span"
            data-tip={`${was}${against ? `\n${against}` : ''}`}
            data-tip-below
            aria-label={small ? `was ${was}` : rounded === 0 ? `the same as ${was}` : `${up ? 'up' : 'down'} ${text}, was ${was}${against ? ` on ${against}` : ''}`}
            role="img"
            // Days that don't fit in the line wrap out of sight.
            sx={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.75rem', lineHeight: 1.35, color: dash.muted, whiteSpace: 'nowrap', ...tnum, ...(days ? { flexWrap: 'wrap', height: 17, overflow: 'hidden' } : {}), ...sx }}
        >
            {small ? (
                <span>
                    was <Figure value={previous} money={money} />
                </span>
            ) : (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, color: tone }}>
                    {rounded === 0 ? '±0%' : (
                        <>
                            <Arrow up={up} />
                            {text}
                        </>
                    )}
                </Box>
            )}
            {!small && days}
        </Box>
    );
}
