'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Box, IconButton, Typography } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EmojiEventsRoundedIcon from '@mui/icons-material/EmojiEventsRounded';
import { hintSx } from '@/components/reports/reportUi';
import { fmtCount, fmtMoney } from '@/utils/formats';
import { riseSx, useMotion } from '@/components/common/motion/motion';
import { dismissCelebration, type Celebration } from './winCelebration';

/**
 * A won deal, celebrated (CRM-599): a banner in the Pipeline widget naming the deal, and, while the dashboard moves,
 * one burst of confetti over the page. The banner closes itself after a while, so a dashboard nobody touches (a wall
 * screen) is ready for the next win.
 */

/** How long the banner stays when nobody closes it. */
const BANNER_MS = 30_000;
const CONFETTI_MS = 3_600;
const PIECES = 56;

const fall = keyframes`
    0% { opacity: 0; transform: translate3d(0, -4vh, 0) rotate(0deg); }
    8% { opacity: 1; }
    100% { opacity: 0.9; transform: translate3d(var(--drift), 108vh, 0) rotate(var(--spin)); }
`;

/** Confetti over the whole page, drawn once: pieces in the chart colours fall from the top edge, each on its own path. */
function Confetti() {
    return createPortal(
        <Box aria-hidden sx={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: (theme) => theme.zIndex.tooltip + 1 }}>
            {Array.from({ length: PIECES }, (_, i) => {
                // Spread by the index alone, so every burst looks scattered and none needs a random number.
                const size = 6 + (i % 3) * 2;
                return (
                    <Box
                        key={i}
                        style={{ '--drift': `${((i * 29) % 160) - 80}px`, '--spin': `${360 + ((i * 97) % 540)}deg` } as React.CSSProperties}
                        sx={{
                            position: 'absolute',
                            top: 0,
                            left: `${(i * 37) % 100}%`,
                            width: size,
                            height: size * (i % 2 ? 1.7 : 1),
                            borderRadius: i % 4 === 0 ? '50%' : '1px',
                            backgroundColor: `var(--crm-chart-series-${(i % 6) + 1})`,
                            opacity: 0,
                            animation: `${fall} ${1700 + ((i * 53) % 1300)}ms cubic-bezier(0.3, 0.1, 0.6, 1) ${(i % 14) * 45}ms 1 both`,
                        }}
                    />
                );
            })}
        </Box>,
        document.body,
    );
}

export function WinCelebration({ celebration }: { celebration: Celebration }) {
    const motion = useMotion();
    const { win, count } = celebration;
    const [confetti, setConfetti] = useState(motion);

    useEffect(() => {
        const close = window.setTimeout(dismissCelebration, BANNER_MS);
        const sweep = window.setTimeout(() => setConfetti(false), CONFETTI_MS);
        return () => {
            window.clearTimeout(close);
            window.clearTimeout(sweep);
        };
    }, [win.id]);

    return (
        <Box
            role="status"
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                px: 1.5,
                py: 1,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-success-softBorder)',
                backgroundColor: 'var(--mui-palette-success-soft)',
                minWidth: 0,
                ...riseSx(motion),
            }}
        >
            {confetti && <Confetti />}
            <EmojiEventsRoundedIcon aria-hidden sx={{ fontSize: 26, flexShrink: 0, color: 'var(--mui-palette-warning-main)' }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    Deal won:{' '}
                    <Box component={Link} href={win.href} sx={{ color: 'var(--crm-text-blue-700)', textDecoration: 'none', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' } }}>
                        {win.title}
                    </Box>
                </Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.76rem', overflowWrap: 'anywhere' }}>
                    {fmtMoney(win.amount, { maxDecimals: 0 })} by {win.ownerName}
                    {count > 1 && `, and ${fmtCount(count - 1)} more ${count === 2 ? 'win' : 'wins'}`}
                </Typography>
            </Box>
            <IconButton
                size="small"
                aria-label="Close"
                onClick={dismissCelebration}
                sx={{ flexShrink: 0, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
            >
                <CloseRoundedIcon sx={{ fontSize: 18 }} />
            </IconButton>
        </Box>
    );
}
