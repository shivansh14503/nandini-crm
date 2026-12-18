'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { CountUp } from '@/components/common/motion/CountUp';
import { useMotion } from '@/components/common/motion/motion';

/**
 * A goal as a ring (CRM-606): how much of it is reached, filled clockwise from the top, with the share in the middle
 * and a notch where it should stand today for the month to end on the goal. Drawn in SVG; while the dashboard moves the
 * ring draws in once and glides to a new share.
 */

const RADIUS = 40;
const STROKE = 10;
const LENGTH = 2 * Math.PI * RADIUS;

const draw = keyframes`
    from { stroke-dashoffset: ${LENGTH}; }
`;

const percent = (share: number) => `${Math.round(share)}%`;

interface GoalRingProps {
    /** What is reached of the goal: 1 = all of it, more when it is passed. */
    share: number;
    /** Where the share should stand today, 0 to 1; null when there is no pace to keep (the month is over). */
    pace: number | null;
    color: string;
    size?: number;
}

export function GoalRing({ share, pace, color, size = 92 }: GoalRingProps) {
    const motion = useMotion();
    const reached = share >= 1;
    const filled = Math.min(1, Math.max(0, share));
    const notch = pace !== null && !reached ? pace * 2 * Math.PI : null;
    return (
        <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
            {/* Turned a quarter back, so the ring and its notch start at the top. */}
            <Box component="svg" viewBox="0 0 100 100" aria-hidden sx={{ display: 'block', width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
                <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--mui-palette-background-hover)" strokeWidth={STROKE} />
                {filled > 0 && (
                    <Box
                        component="circle"
                        cx="50"
                        cy="50"
                        r={RADIUS}
                        sx={{
                            fill: 'none',
                            stroke: color,
                            strokeWidth: STROKE,
                            strokeLinecap: 'round',
                            strokeDasharray: LENGTH,
                            strokeDashoffset: LENGTH * (1 - filled),
                            ...(motion ? { transition: 'stroke-dashoffset 700ms cubic-bezier(0.2, 0.7, 0.2, 1)', animation: `${draw} 900ms cubic-bezier(0.2, 0.7, 0.2, 1) both` } : null),
                        }}
                    />
                )}
                {notch !== null && (
                    <line
                        x1={50 + (RADIUS - STROKE / 2 - 2) * Math.cos(notch)}
                        y1={50 + (RADIUS - STROKE / 2 - 2) * Math.sin(notch)}
                        x2={50 + (RADIUS + STROKE / 2 + 2) * Math.cos(notch)}
                        y2={50 + (RADIUS + STROKE / 2 + 2) * Math.sin(notch)}
                        stroke="var(--crm-slate-900)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                    />
                )}
            </Box>
            <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                {reached && <CheckRoundedIcon aria-hidden sx={{ fontSize: 16, mb: -0.25, color: 'var(--mui-palette-success-main)' }} />}
                <Typography component="span" sx={{ fontSize: size >= 80 ? '1.05rem' : '0.82rem', fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color: 'var(--crm-slate-900)' }}>
                    <CountUp value={share * 100} format={percent} />
                </Typography>
            </Box>
        </Box>
    );
}
