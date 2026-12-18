'use client';

import React from 'react';
import { Box } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import { useMotion } from '@/components/common/motion/motion';

/**
 * One block of the 3D pipeline (CRM-599): a box drawn with CSS 3D transforms alone (a front, a top and a side face, no
 * library, no canvas), as wide as its share of the track. While the dashboard moves, the blocks drop in one after
 * another and sway together, which is what shows their depth; with motion off they stand still. A browser without CSS
 * 3D draws the front face only, as a flat bar.
 */

/** How deep a block is, in px. */
const DEPTH = 38;
// Tipped towards the viewer first, then turned: a block's long edges stay level with its row whatever the turn.
const tilt = (turn: number) => `perspective(1100px) rotateY(${turn}deg) rotateX(-18deg)`;
/** The angle a still block is seen at. */
const REST = tilt(-22);

const sway = keyframes`
    from { transform: ${tilt(-32)}; }
    to { transform: ${tilt(-12)}; }
`;
const drop = keyframes`
    from { opacity: 0; transform: translateY(-22px); }
    to { opacity: 1; transform: none; }
`;

const faceSx = { position: 'absolute', backfaceVisibility: 'hidden' } as const;
const FLAT = '@supports not (transform-style: preserve-3d)';

interface Block3DProps {
    /** The front face's colour (a CSS colour or variable); the top is drawn lighter, the side darker. */
    color: string;
    /** Its width, in percent of the track. */
    width: number;
    height?: number;
    /** Its place in the pipeline: later blocks drop in a moment later. */
    index: number;
    /** An empty stage: an outline where its block would stand. */
    ghost?: boolean;
}

export function Block3D({ color, width, height = 30, index, ghost = false }: Block3DProps) {
    const motion = useMotion();
    return (
        <Box
            aria-hidden
            sx={{
                position: 'relative',
                width: `${width}%`,
                minWidth: 26,
                ...(motion ? { animation: `${drop} 520ms cubic-bezier(0.2, 0.7, 0.2, 1) both`, animationDelay: `${index * 70}ms` } : null),
                // The glow a block throws on the card under it: drawn once, it never moves.
                ...(ghost ? null : { '&::after': { content: '""', position: 'absolute', left: '5%', right: 0, bottom: -7, height: 9, borderRadius: '50%', backgroundColor: `color-mix(in srgb, ${color} 38%, transparent)`, filter: 'blur(6px)', [FLAT]: { display: 'none' } } }),
            }}
        >
            <Box
                sx={{
                    position: 'relative',
                    height,
                    transformStyle: 'preserve-3d',
                    transform: REST,
                    ...(motion ? { animation: `${sway} 7s ease-in-out infinite alternate` } : null),
                    [FLAT]: { transform: 'none', animation: 'none' },
                }}
            >
                {ghost ? (
                    <Box sx={{ ...faceSx, inset: 0, borderRadius: '3px', border: '1px dashed var(--mui-palette-border-strong)', backgroundColor: 'var(--mui-palette-background-subtle)' }} />
                ) : (
                    <>
                        <Box
                            sx={{
                                ...faceSx,
                                inset: 0,
                                transform: `translateZ(${DEPTH / 2}px)`,
                                background: `linear-gradient(180deg, color-mix(in srgb, ${color} 86%, white) 0%, ${color} 55%, color-mix(in srgb, ${color} 90%, black) 100%)`,
                                [FLAT]: { transform: 'none', borderRadius: '4px' },
                            }}
                        />
                        <Box
                            sx={{
                                ...faceSx,
                                top: 0,
                                left: 0,
                                width: '100%',
                                height: DEPTH,
                                transformOrigin: '50% 0',
                                transform: `translateZ(-${DEPTH / 2}px) rotateX(90deg)`,
                                backgroundColor: `color-mix(in srgb, ${color} 62%, white)`,
                                [FLAT]: { display: 'none' },
                            }}
                        />
                        <Box
                            sx={{
                                ...faceSx,
                                top: 0,
                                right: 0,
                                width: DEPTH,
                                height: '100%',
                                transformOrigin: '100% 50%',
                                transform: `translateZ(-${DEPTH / 2}px) rotateY(90deg)`,
                                backgroundColor: `color-mix(in srgb, ${color} 70%, black)`,
                                [FLAT]: { display: 'none' },
                            }}
                        />
                    </>
                )}
            </Box>
        </Box>
    );
}
