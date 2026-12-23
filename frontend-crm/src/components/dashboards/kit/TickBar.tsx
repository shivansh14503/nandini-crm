'use client';

import { Box } from '@mui/material';
import { dash, hueMark, MORPH, stillSx, type Hue, type Sx } from './dash';

const ticks = (color: string) => `repeating-linear-gradient(90deg, ${color} 0 2px, transparent 2px 5px)`;
const at = (share: number) => `${Math.max(0, Math.min(1, share)) * 100}%`;
/** Cut between two ticks, so none is drawn half. The last tick is left for whoever reached the goal, and any start at all shows one. */
const reachedTo = (share: number) => (share >= 1 ? '100%' : share > 0 ? `max(5px, round(down, ${at(share)}, 5px))` : 0);

export interface TickBarProps {
    /** How much of the goal is reached, 0 to 1 (more is drawn as full). */
    share: number;
    /** Where an even pace would be by now, 0 to 1. */
    pace?: number | null;
    hue?: Hue;
    height?: number;
    sx?: Sx;
}

/** Progress to a goal as a row of thin ticks, with one taller dark tick where an even pace would be. Decorative: say the numbers beside it. */
export function TickBar({ share, pace = null, hue = 'accent', height = 26, sx }: TickBarProps) {
    return (
        <Box aria-hidden data-ink sx={{ position: 'relative', height, ...sx }}>
            <Box sx={{ position: 'absolute', inset: '3px 0', backgroundImage: ticks(dash.lineStrong), opacity: 0.75 }} />
            <Box sx={{ position: 'absolute', inset: '3px auto 3px 0', backgroundImage: ticks(hueMark(hue)), transition: `width ${MORPH}`, ...stillSx }} style={{ width: reachedTo(share) }} />
            {pace !== null && pace > 0 && pace < 1 && (
                <Box sx={{ position: 'absolute', top: 0, bottom: 0, width: '2px', borderRadius: '1px', backgroundColor: dash.ink, boxShadow: `0 0 0 2px ${dash.card}` }} style={{ left: `calc(${at(pace)} - 1px)` }} />
            )}
        </Box>
    );
}
