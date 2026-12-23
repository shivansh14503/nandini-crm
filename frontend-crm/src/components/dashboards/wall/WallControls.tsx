'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import { Box } from '@mui/material';
import { dash, focusRing, HOVER, stillSx, tint } from '../kit/dash';
import { enterFullscreen, leaveFullscreen, useFullscreen } from '../tv/tvScreen';
import { useWallSize } from './wallSize';

/** How long the buttons and the pointer stay after the pointer last moved or a key was pressed. */
const REST_MS = 4_000;
const MARK = 'data-wall-controls';

/** Whether somebody is at the screen. */
export function useAwake(): boolean {
    const [awake, setAwake] = useState(true);
    useEffect(() => {
        let timer = 0;
        let last = '';
        const rest = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                // A button that is gone can't keep the focus.
                if (document.activeElement instanceof HTMLElement && document.activeElement.closest(`[${MARK}]`)) document.activeElement.blur();
                setAwake(false);
            }, REST_MS);
        };
        const wake = () => {
            setAwake(true);
            rest();
        };
        const moved = ({ screenX, screenY }: PointerEvent) => {
            // The browser reports a resting pointer again when the page moves under it.
            const at = `${screenX},${screenY}`;
            if (at === last) return;
            last = at;
            wake();
        };
        rest();
        window.addEventListener('pointermove', moved, { passive: true });
        window.addEventListener('pointerdown', wake, { passive: true });
        window.addEventListener('keydown', wake);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('pointermove', moved);
            window.removeEventListener('pointerdown', wake);
            window.removeEventListener('keydown', wake);
        };
    }, []);
    return awake;
}

const toggleFullscreen = () => (document.fullscreenElement ? leaveFullscreen() : enterFullscreen());

const NEXT = ['ArrowRight', 'ArrowDown', 'PageDown', ' '];
const BACK = ['ArrowLeft', 'ArrowUp', 'PageUp'];

/** A keyboard or a TV remote: F fills the display, Esc leaves, the arrows, Page Up / Down and Space turn the pages. */
export function useWallKeys(onExit: () => void, step?: (by: 1 | -1) => void): void {
    useEffect(() => {
        const press = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
            const on = event.target instanceof Element ? event.target : null;
            // A dialog over the wall (the session ended) and whatever is typed into have their keys to themselves.
            if (on?.closest('[role="dialog"], input, textarea, select, [contenteditable="true"]')) return;
            const { key } = event;
            if (key === 'Escape') onExit();
            else if (key === 'f' || key === 'F') toggleFullscreen();
            // Space presses the button that has the focus.
            else if (step && NEXT.includes(key) && !(key === ' ' && on?.closest('button'))) step(1);
            else if (step && BACK.includes(key)) step(-1);
            else return;
            event.preventDefault();
        };
        window.addEventListener('keydown', press);
        return () => window.removeEventListener('keydown', press);
    }, [onExit, step]);
}

export interface WallControlsProps {
    awake: boolean;
    /** Turns the pages, while there are some. */
    step?: (by: 1 | -1) => void;
    onExit: () => void;
}

/** What can be done with the wall itself. The buttons float over it, and go away when nobody is there. */
export function WallControls({ awake, step, onExit }: WallControlsProps) {
    const { form, zoom } = useWallSize();
    const full = useFullscreen();
    return (
        <Box
            role="group"
            aria-label="Wall"
            {...{ [MARK]: '' }}
            sx={{
                position: 'fixed',
                left: '50%',
                bottom: 10,
                transform: 'translateX(-50%)',
                display: 'flex',
                gap: '4px',
                p: '6px',
                borderRadius: '16px',
                backgroundColor: dash.card,
                border: `1px solid ${dash.line}`,
                boxShadow: dash.shadowPop,
                transition: 'opacity 240ms ease-out',
                ...(awake ? {} : { opacity: 0, pointerEvents: 'none' }),
                ...stillSx,
            }}
            // Never smaller than on a desk.
            style={{ zoom: Math.max(1, zoom) }}
        >
            {step && (
                <>
                    <WallButton Icon={ChevronLeftIcon} label="Previous" hint="←" brief={form === 'phone'} onClick={() => step(-1)} />
                    <WallButton Icon={ChevronRightIcon} label="Next" hint="→" brief={form === 'phone'} onClick={() => step(1)} />
                </>
            )}
            {document.fullscreenEnabled && <WallButton Icon={full ? FullscreenExitIcon : FullscreenIcon} label={full ? 'Exit full screen' : 'Full screen'} hint="F" brief={form === 'phone'} onClick={toggleFullscreen} />}
            <WallButton Icon={CloseIcon} label="Leave" hint="Esc" brief={form === 'phone'} onClick={onExit} />
        </Box>
    );
}

interface WallButtonProps {
    Icon: SvgIconComponent;
    label: string;
    /** The key that does the same. */
    hint: ReactNode;
    /** No room for the key. */
    brief: boolean;
    onClick: () => void;
}

const WallButton = ({ Icon, label, hint, brief, onClick }: WallButtonProps) => (
    <Box
        component="button"
        type="button"
        onClick={onClick}
        sx={{
            appearance: 'none',
            border: 0,
            background: 'none',
            font: 'inherit',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            height: 44,
            px: brief ? '12px' : '14px',
            borderRadius: '11px',
            fontSize: '0.9375rem',
            fontWeight: 600,
            color: dash.ink2,
            whiteSpace: 'nowrap',
            transition: `background-color ${HOVER}, color ${HOVER}`,
            '&:hover': { backgroundColor: tint(dash.accent, 9), color: 'var(--crm-text-blue-700)' },
            ...focusRing,
            ...stillSx,
        }}
    >
        <Icon aria-hidden sx={{ fontSize: 22 }} />
        {label}
        {!brief && (
            <Box component="kbd" aria-hidden sx={{ font: 'inherit', fontSize: '0.8125rem', fontWeight: 500, color: dash.muted }}>
                {hint}
            </Box>
        )}
    </Box>
);
