'use client';

import { Box } from '@mui/material';
import { dash, hatch, hueMark, MORPH, stillSx, type Hue, type Sx } from './dash';

export interface BulletProps {
    value: number;
    /** The goal, as a line across the track. Null = none. */
    target: number | null;
    /** Where an even pace would be by now; the track is darker up to it. */
    expected?: number | null;
    /** The end of the track: the same for every row, so the bars can be compared. */
    max: number;
    /** Behind its pace: warm, and striped so it is told apart without colour. */
    behind?: boolean;
    hue?: Hue;
    height?: number;
    sx?: Sx;
}

const at = (part: number, max: number) => `${max > 0 ? Math.max(0, Math.min(100, (100 * part) / max)) : 0}%`;

/** A figure against its goal in one thin line: the bar, a perpendicular mark for the goal, a darker band up to the pace. Decorative: the row says the numbers. */
export function Bullet({ value, target, expected = null, max, behind = false, hue = 'accent', height = 14, sx }: BulletProps) {
    const color = behind ? dash.warn : hueMark(hue);
    return (
        <Box aria-hidden data-ink sx={{ position: 'relative', height, borderRadius: '4px', backgroundColor: dash.track, overflow: 'hidden', ...sx }}>
            {expected !== null && target !== null && <Box sx={{ position: 'absolute', inset: '0 auto 0 0', backgroundColor: dash.track }} style={{ width: at(expected, max) }} />}
            <Box
                sx={{ position: 'absolute', left: 0, top: 'calc(50% - 3px)', height: 6, borderRadius: '0 3px 3px 0', background: behind ? hatch(color) : color, transition: `width ${MORPH}`, ...stillSx }}
                style={{ width: value > 0 ? `max(${at(value, max)}, 3px)` : 0 }}
            />
            {target !== null && target > 0 && <Box sx={{ position: 'absolute', top: 1, bottom: 1, width: '2px', backgroundColor: dash.ink }} style={{ left: `min(${at(target, max)}, calc(100% - 2px))` }} />}
        </Box>
    );
}
