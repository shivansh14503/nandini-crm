'use client';

import { Box } from '@mui/material';
import { type Sx } from './dash';

export interface SparklineProps {
    /** One value per bar of the chart it stands for; null = not begun. */
    values: readonly (number | null)[];
    color: string;
    height?: number;
    sx?: Sx;
}

/** A figure's history without axes, over the same days as the main chart. Decorative: the figure beside it is the fact. */
export function Sparkline({ values, color, height = 28, sx }: SparklineProps) {
    const drawn = values.flatMap((value, i) => (value === null ? [] : [{ x: values.length > 1 ? (i / (values.length - 1)) * 100 : 0, value }]));
    if (drawn.length < 2) return <Box aria-hidden sx={{ height, ...sx }} />;
    const max = Math.max(...drawn.map((point) => point.value), 0);
    // An empty period is a flat line at the bottom, not at the top.
    const y = (value: number) => (max > 0 ? 29 - (value / max) * 27 : 29);
    const line = drawn.map((point, i) => `${i ? 'L' : 'M'}${point.x.toFixed(2)} ${y(point.value).toFixed(2)}`).join('');
    return (
        <Box aria-hidden sx={{ height, ...sx }}>
            <svg width="100%" height="100%" viewBox="0 0 100 30" preserveAspectRatio="none" focusable="false" style={{ display: 'block', overflow: 'visible' }}>
                <path d={`${line}L${drawn[drawn.length - 1].x.toFixed(2)} 30L0 30Z`} fill={color} opacity={0.08} />
                <path d={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
        </Box>
    );
}
