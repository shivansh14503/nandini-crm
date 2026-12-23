'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import { Box, ButtonBase } from '@mui/material';
import { dash, surface, tint, type, wash, type Sx } from './dash';

/** A grey block the size of what will take its place. It doesn't shimmer: a screen that is read all day keeps still. */
export const Ghost = ({ sx }: { sx?: Sx }) => <Box aria-hidden sx={{ borderRadius: '8px', backgroundColor: dash.track, ...sx }} />;

/** A card that is still being read for the first time. */
export function GhostCard({ height, rows = 0, sx }: { height?: number | string | { xs: number; md: number }; rows?: number; sx?: Sx }) {
    return (
        <Box sx={{ ...surface, p: { xs: '16px', md: '20px' }, height, overflow: 'hidden', ...sx }}>
            <Ghost sx={{ width: '38%', maxWidth: 150, height: 14, mb: '18px' }} />
            {rows > 0 ? (
                Array.from({ length: rows }, (_, i) => (
                    <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '12px', height: 52 }}>
                        <Ghost sx={{ width: 34, height: 34, borderRadius: '10px', flexShrink: 0 }} />
                        <Ghost sx={{ height: 12, flex: 1, maxWidth: `${62 - ((i * 17) % 30)}%` }} />
                        <Ghost sx={{ width: 56, height: 12, ml: 'auto' }} />
                    </Box>
                ))
            ) : (
                <Ghost sx={{ height: 'calc(100% - 32px)', minHeight: 40 }} />
            )}
        </Box>
    );
}

/** Rows that are still being read for the first time. */
export function GhostRows({ rows, height = 44, sx }: { rows: number; height?: number; sx?: Sx }) {
    return (
        <Box aria-hidden sx={sx}>
            {Array.from({ length: rows }, (_, i) => (
                <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '12px', height }}>
                    <Ghost sx={{ height: 12, flex: 1, maxWidth: `${64 - ((i * 17) % 30)}%` }} />
                    <Ghost sx={{ width: 52, height: 12, ml: 'auto' }} />
                </Box>
            ))}
        </Box>
    );
}

export interface EmptyNoteProps {
    Icon: SvgIconComponent;
    /** What will show here. */
    title: string;
    /** What starts it. */
    children?: ReactNode;
    sx?: Sx;
}

/** Nothing to show: what will be here, and the button that starts it. Never "all clear" for an account without data. */
export function EmptyNote({ Icon, title, children, sx }: EmptyNoteProps) {
    return (
        <Box sx={{ flex: 1, minHeight: 160, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', textAlign: 'center', py: 3, px: 2, ...sx }}>
            <Box aria-hidden sx={{ width: 40, height: 40, borderRadius: '12px', display: 'grid', placeItems: 'center', color: dash.muted, backgroundColor: dash.soft }}>
                <Icon sx={{ fontSize: 20 }} />
            </Box>
            <Box sx={{ ...type.label, color: dash.muted, maxWidth: 320 }}>{title}</Box>
            {children}
        </Box>
    );
}

export interface FailNoteProps {
    /** `Couldn't refresh. These are the numbers of 10:42.` */
    children: ReactNode;
    onRetry: () => void;
}

/** The one line under the header when the numbers couldn't be read, also while old ones are still on screen. */
export function FailNote({ children, onRetry }: FailNoteProps) {
    return (
        <Box role="alert" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', px: '14px', py: '8px', borderRadius: '12px', ...type.label, color: dash.ink, backgroundColor: wash(dash.warn, 9), border: `1px solid ${tint(dash.warn, 40)}` }}>
            <SyncProblemIcon aria-hidden sx={{ fontSize: 18, color: dash.warnText }} />
            <Box sx={{ flex: 1, minWidth: 180 }}>{children}</Box>
            <ButtonBase onClick={onRetry} sx={{ minHeight: 32, px: '12px', borderRadius: '8px', fontSize: '0.8125rem', fontWeight: 600, color: dash.ink, '&:hover': { backgroundColor: tint(dash.warn, 18) } }}>
                Try again
            </ButtonBase>
        </Box>
    );
}
