'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Dialog, IconButton, Tooltip, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import FullscreenExitRoundedIcon from '@mui/icons-material/FullscreenExitRounded';
import FullscreenRoundedIcon from '@mui/icons-material/FullscreenRounded';
import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import { CompanyLogo } from '@/components/common/CompanyLogo';
import { hintSx } from '@/components/reports/reportUi';
import { useDashboardRefresh } from '@/hooks/queries/useDashboards';
import type { DashboardDto, DashboardFilters, DashboardPeople } from '@/types/dashboard.types';
import { businessWallClock, fmtLongDay, fmtTime } from '@/utils/formats';
import { DashboardGrid } from '../DashboardGrid';
import { periodLabel, rangeText } from '../filters/dashboardFilters';
import { beatSx, useMotion } from '@/components/common/motion/motion';
import { WidgetEmpty } from '../WidgetCard';
import { enterFullscreen, leaveFullscreen, useFullscreen, useScreenAwake, useTvScale } from './tvScreen';
import { useTvPages } from './useTvPages';

/**
 * TV mode (CRM-609): one dashboard on an office screen. It covers the whole page (no menu, no buttons to change
 * anything), draws the widgets larger the wider the screen is, keeps the screen awake, and keeps itself fresh like
 * the page does. A dashboard taller than the screen is shown a screenful at a time. The address keeps `tv=1`, so a
 * wall screen's bookmark opens straight into it.
 *
 * Keys (a keyboard or a TV remote): arrows, Page Up / Down and Space step through the screens, F fills the display,
 * Esc leaves.
 */

/** How long the buttons and the pointer stay after the mouse last moved. */
const IDLE_MS = 4_000;
const CLOCK_TICK_MS = 15_000;

const buttonSx = {
    width: 40,
    height: 40,
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '10px',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

/** The business time now, as a wall clock, kept current. */
function useWallClock(): string | null {
    const [wall, setWall] = useState(() => businessWallClock(new Date()));
    useEffect(() => {
        const timer = window.setInterval(() => setWall(businessWallClock(new Date())), CLOCK_TICK_MS);
        return () => window.clearInterval(timer);
    }, []);
    return wall;
}

/** Whether the mouse moved lately: the buttons and the pointer go away on a screen nobody touches. */
function usePointerActive(): { active: boolean; wake: () => void } {
    const [active, setActive] = useState(true);
    const timer = useRef<number | undefined>(undefined);
    const rest = useCallback(() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setActive(false), IDLE_MS);
    }, []);
    useEffect(() => {
        rest();
        return () => window.clearTimeout(timer.current);
    }, [rest]);
    // Called on every move of the mouse: only the first one after a rest draws anything again.
    const wake = useCallback(() => {
        setActive(true);
        rest();
    }, [rest]);
    return { active, wake };
}

/** Whose records and which period the screen shows, in a line. */
function filtersCaption(filters: DashboardFilters | null, people: DashboardPeople | undefined): string {
    if (!filters) return '';
    const who = filters.people;
    const whose = 'username' in who ? (people?.users.find((u) => u.username === who.username)?.name ?? who.username) : who.kind === 'me' ? 'My records' : who.kind === 'team' ? 'My team' : 'Everyone';
    const when = filters.period.preset === 'custom' && filters.period.from && filters.period.to ? rangeText({ from: filters.period.from, to: filters.period.to }) : periodLabel(filters.period);
    return `${whose} · ${when}`;
}

const INTERACTIVE = 'input, textarea, select, button, a, [role="button"], [role="menuitem"], [contenteditable="true"]';

export function DashboardTv({ dashboard, filters, people, onExit }: { dashboard: DashboardDto; filters: DashboardFilters | null; people: DashboardPeople | undefined; onExit: () => void }) {
    const motion = useMotion();
    const scale = useTvScale();
    const full = useFullscreen();
    const wall = useWallClock();
    const { refreshing, updatedAt } = useDashboardRefresh();
    const { attach, count: screens, index: screen, step } = useTvPages(motion);
    const pointer = usePointerActive();
    useScreenAwake();

    const updated = updatedAt ? businessWallClock(new Date(updatedAt)) : null;
    const onKeyDown = (e: React.KeyboardEvent) => {
        // A key pressed on a control inside a widget is that control's.
        if (e.target instanceof Element && e.target.closest(INTERACTIVE)) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') step(1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') step(-1);
        else if (e.key === 'f' || e.key === 'F') (full ? leaveFullscreen : enterFullscreen)();
        else return;
        e.preventDefault();
    };
    // Shown while the mouse moves, and always for whoever reaches them with the keyboard.
    const controlsSx = { display: 'flex', alignItems: 'center', gap: 1, opacity: pointer.active ? 1 : 0, transition: 'opacity 0.3s ease', '&:focus-within': { opacity: 1 } } as const;

    return (
        <Dialog
            fullScreen
            open
            onClose={onExit}
            aria-label={`TV mode: ${dashboard.name}`}
            onKeyDown={onKeyDown}
            onMouseMove={pointer.wake}
            slotProps={{ paper: { sx: { backgroundColor: 'var(--mui-palette-background-default)', backgroundImage: 'none', cursor: pointer.active ? 'auto' : 'none', display: 'flex', flexDirection: 'column', overflow: 'hidden' } } }}
        >
            <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1.5, md: 2.5 }, flexWrap: 'wrap', px: { xs: 2, md: 4 }, py: { xs: 1.5, md: 2 }, minWidth: 0, zoom: scale }}>
                <CompanyLogo height={36} maxWidth={140} />
                <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 800, fontSize: { xs: '1.15rem', md: '1.45rem' }, lineHeight: 1.2, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {dashboard.name}
                    </Typography>
                    <Typography sx={{ ...hintSx, fontWeight: 600 }}>{filtersCaption(filters, people)}</Typography>
                </Box>
                {screens > 1 && (
                    <Box role="img" aria-label={`Screen ${screen + 1} of ${screens}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        {Array.from({ length: screens }, (_, i) => (
                            <Box
                                key={i}
                                sx={{
                                    width: i === screen ? 22 : 8,
                                    height: 8,
                                    borderRadius: '999px',
                                    backgroundColor: i === screen ? 'var(--crm-fill-blue-600)' : 'var(--mui-palette-border-strong)',
                                    transition: motion ? 'width 0.3s ease, background-color 0.3s ease' : 'none',
                                }}
                            />
                        ))}
                    </Box>
                )}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: 'var(--mui-palette-success-main)', opacity: refreshing ? 0.5 : 1, ...beatSx(motion) }} />
                    <Typography sx={{ ...hintSx, fontWeight: 600, whiteSpace: 'nowrap' }}>{updated ? `Live · updated ${fmtTime(updated.slice(11, 16))}` : 'Live'}</Typography>
                </Box>
                {wall && (
                    <Box sx={{ textAlign: 'right', minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.15rem', md: '1.45rem' }, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums', color: 'var(--crm-slate-900)', whiteSpace: 'nowrap' }}>
                            {fmtTime(wall.slice(11, 16))}
                        </Typography>
                        <Typography sx={{ ...hintSx, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtLongDay(wall.slice(0, 10))}</Typography>
                    </Box>
                )}
                <Box sx={controlsSx}>
                    <Tooltip title={full ? 'Leave full screen (F)' : 'Full screen (F)'}>
                        <IconButton aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={full ? leaveFullscreen : enterFullscreen} sx={buttonSx}>
                            {full ? <FullscreenExitRoundedIcon sx={{ fontSize: 22 }} /> : <FullscreenRoundedIcon sx={{ fontSize: 22 }} />}
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Leave TV mode (Esc)">
                        <IconButton aria-label="Leave TV mode" onClick={onExit} sx={buttonSx}>
                            <CloseRoundedIcon sx={{ fontSize: 22 }} />
                        </IconButton>
                    </Tooltip>
                </Box>
            </Box>

            <Box
                ref={attach}
                sx={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    overflowX: 'hidden',
                    // A screenful at a time, each starting on a row of widgets; no scrollbar on a wall.
                    scrollSnapType: 'y proximity',
                    scrollbarWidth: 'none',
                    '&::-webkit-scrollbar': { display: 'none' },
                    '& [data-widget-cell]': { scrollSnapAlign: 'start', scrollMarginTop: '8px' },
                }}
            >
                <Box sx={{ px: { xs: 2, md: 4 }, pt: 0.5, pb: { xs: 2, md: 3 }, zoom: scale }}>
                    {dashboard.widgets.length === 0 ? <WidgetEmpty Icon={SpaceDashboardOutlinedIcon} text="This dashboard has no widgets yet." /> : <DashboardGrid widgets={dashboard.widgets} />}
                </Box>
            </Box>
        </Dialog>
    );
}
