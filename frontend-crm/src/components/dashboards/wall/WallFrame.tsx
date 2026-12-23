'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { Box, GlobalStyles } from '@mui/material';
import { CompanyLogo } from '@/components/common/CompanyLogo';
import { useReducedMotion } from '@/components/common/motion/motionPreference';
import { DASHBOARD_REFRESH_MS } from '@/hooks/queries/dashboardKeys';
import { useDashboardPulse } from '@/hooks/queries/useDashboardScreens';
import { dash, ellipsis, stillSx, tint, tnum } from '../kit/dash';
import { useNow } from '../records/useNow';
import { clockText } from '../shell/PagePills';
import { useScreenAwake } from '../tv/tvScreen';
import type { TvPages } from '../tv/useTvPages';
import { useAwake, useWallKeys, WallControls } from './WallControls';
import { EDGE, HEAD } from './wallFit';
import { wallText } from './wallLook';
import { useWallSize } from './wallSize';

/** Over the CRM's bar, under its dialogs: a session that ended still asks to sign in again. */
const LAYER = 1250;

export interface WallFrameProps {
    name: string;
    /** Whose records, and which days: `Everyone · 1–22 Dec`. */
    caption: string;
    /** There is nothing to show because it couldn't be read. */
    down?: boolean;
    /** A saved dashboard that takes more than one screen. */
    pages?: Pick<TvPages, 'count' | 'index' | 'step'>;
    onExit: () => void;
    /** Under the head, in all the room there is; it brings its own scale. */
    children: ReactNode;
}

/** The whole window as one picture: whose numbers these are, the time, whether they are fresh, and under that what hangs on the wall. */
export function WallFrame({ name, caption, down = false, pages, onExit, children }: WallFrameProps) {
    const still = useReducedMotion();
    const awake = useAwake();
    const { form } = useWallSize();
    const step = pages && pages.count > 1 ? pages.step : undefined;
    useWallKeys(onExit, step);
    useScreenAwake();
    return (
        <Box
            component="section"
            aria-label={`${name || 'Dashboard'} on a wall`}
            data-wall
            data-still={still || undefined}
            sx={{
                position: 'fixed',
                inset: 0,
                zIndex: LAYER,
                display: 'flex',
                flexDirection: 'column',
                // Only a small window scrolls, and never sideways.
                overflow: form === 'wide' ? 'hidden' : 'hidden auto',
                backgroundColor: dash.page,
                color: dash.ink,
                cursor: awake ? 'auto' : 'none',
                // The page's own switch for reduced motion, as on the dashboards themselves.
                '&[data-still] *, &[data-still] *::before, &[data-still] *::after': { transitionDuration: '1ms !important', animation: 'none !important' },
            }}
        >
            {/* The page behind has nothing to scroll: the room it keeps for its scrollbar is the wall's. */}
            <GlobalStyles styles={{ html: { overflow: 'hidden !important', scrollbarGutter: 'auto !important' } }} />
            <WallHead name={name} caption={caption} down={down} pages={pages} />
            {children}
            <WallControls awake={awake} step={step} onExit={onExit} />
        </Box>
    );
}

function WallHead({ name, caption, down, pages }: Pick<WallFrameProps, 'name' | 'caption' | 'down' | 'pages'>) {
    const { form, zoom } = useWallSize();
    const { readAt, stopped } = useFreshness(Boolean(down));
    const phone = form === 'phone';
    const { x, top } = EDGE[form];
    return (
        <Box
            component="header"
            sx={{ flexShrink: 0, display: 'flex', flexWrap: phone ? 'wrap' : 'nowrap', alignItems: 'center', columnGap: phone ? '14px' : '22px', rowGap: '10px', minHeight: top + HEAD, px: `${x}px`, pt: `${top}px` }}
            style={{ zoom }}
        >
            <CompanyLogo height={phone ? 44 : 54} maxWidth={phone ? 90 : 200} />
            <Box sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: phone ? 'column' : 'row', alignItems: phone ? 'stretch' : 'baseline', columnGap: '20px' }}>
                <Box component="h1" sx={{ m: 0, ...wallText.name, ...(phone ? { fontSize: 30 } : {}), ...ellipsis }}>
                    {name}
                </Box>
                <Box sx={{ ...wallText.small, fontSize: phone ? 24 : 26, ...ellipsis }}>{caption}</Box>
            </Box>
            {pages && pages.count > 1 && <PageDots count={pages.count} index={pages.index} />}
            <Box role="status" sx={{ flexShrink: 0, order: phone ? 1 : 0, ...(phone ? { width: '100%' } : {}), fontSize: 26, lineHeight: 1.3, fontWeight: 600, color: dash.warnText, whiteSpace: 'nowrap', ...tnum, '&:empty': { display: 'none' } }}>
                {stopped && readAt > 0 && `Not updated since ${clockText(readAt)}`}
            </Box>
            <LiveDot stopped={stopped} />
            <Clock size={phone ? 30 : 42} />
        </Box>
    );
}

/** The business time, in the corner. */
function Clock({ size }: { size: number }) {
    return (
        <Box sx={{ flexShrink: 0, fontSize: size, lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink, whiteSpace: 'nowrap', ...tnum }}>
            {clockText(useNow().getTime())}
        </Box>
    );
}

const PageDots = ({ count, index }: Pick<TvPages, 'count' | 'index'>) => (
    <Box role="img" aria-label={`Screen ${index + 1} of ${count}`} sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '10px', mr: '8px' }}>
        {Array.from({ length: count }, (_, i) => (
            <Box key={i} sx={{ width: i === index ? 34 : 12, height: 12, borderRadius: '6px', backgroundColor: i === index ? dash.accent : dash.lineStrong, transition: 'width 240ms ease-out, background-color 240ms ease-out', ...stillSx }} />
        ))}
    </Box>
);

/** Numbers this old missed a refresh: a read that waits for the network never says that it failed. */
const OLD_MS = DASHBOARD_REFRESH_MS * 2.5;
const isOld = (readAt: number) => readAt > 0 && Date.now() - readAt > OLD_MS;
const everyWhile = (check: () => void) => {
    const timer = window.setInterval(check, 15_000);
    return () => window.clearInterval(timer);
};

/** Whether the numbers stopped coming, and when the ones on the wall were read. */
function useFreshness(down: boolean): { readAt: number; stopped: boolean } {
    const { readAt, failed } = useDashboardPulse();
    const old = useSyncExternalStore(everyWhile, () => isOld(readAt), () => false);
    return { readAt, stopped: down || failed || old };
}

/** It breathes while the numbers keep coming, and stands still and warm once they don't. */
function LiveDot({ stopped }: { stopped: boolean }) {
    const color = stopped ? dash.warn : 'var(--mui-palette-success-main)';
    return (
        <Box
            aria-hidden
            sx={{
                flexShrink: 0,
                width: 16,
                height: 16,
                m: '6px',
                borderRadius: '50%',
                backgroundColor: color,
                boxShadow: `0 0 0 6px ${tint(color, 20)}`,
                '@keyframes wall-breath': { '50%': { opacity: 0.4 } },
                ...(stopped ? {} : { animation: 'wall-breath 3s ease-in-out infinite' }),
                ...stillSx,
            }}
        />
    );
}
