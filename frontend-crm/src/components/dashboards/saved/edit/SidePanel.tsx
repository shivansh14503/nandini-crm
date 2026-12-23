'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import CloseIcon from '@mui/icons-material/Close';
import { Box, Drawer, IconButton, useMediaQuery, useTheme } from '@mui/material';
import { useRegisterRightPanel } from '@/components/layout/rightPanelStore';
import { FLOAT_INSET, GLASS_RADIUS, GLASS_SHADOW } from '@/theme/glass';
import { dash, type } from '../../kit/dash';
import { PANEL_WIDTH } from '../board/panelWidth';

/** The room at its sides. */
export const PANEL_SIDE = { xs: '16px', md: '20px' } as const;

export interface SidePanelProps {
    /** Its heading, and its name for screen readers. */
    title: string;
    /** After the heading: a count. */
    aside?: ReactNode;
    /** Under the heading, above what scrolls: a search box. */
    top?: ReactNode;
    /** It stands beside the board instead of over it. */
    docked: boolean;
    /** What is changed in it shows on the board: over the board, it leaves that in plain sight. */
    clear?: boolean;
    children: ReactNode;
    /** Under what scrolls. */
    foot?: ReactNode;
    /** Escape (`byKey`), or a press beside a panel that lies over the board. */
    onLeave: (byKey: boolean) => void;
    onClose: () => void;
}

/** A panel at the right of a board: beside it on a wide window, over it on a narrower one, a sheet from the bottom on a phone. */
export function SidePanel({ title, aside, top, docked, clear = false, children, foot, onLeave, onClose }: SidePanelProps) {
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    useRegisterRightPanel(docked, PANEL_WIDTH);
    return (
        <Drawer
            open
            variant={docked ? 'persistent' : 'temporary'}
            anchor={phone ? 'bottom' : 'right'}
            onClose={() => onLeave(false)}
            slotProps={{
                backdrop: { invisible: clear && !phone },
                paper: {
                    role: 'dialog',
                    'aria-label': title,
                    onKeyDown: (event: KeyboardEvent) => {
                        if (event.key !== 'Escape') return;
                        event.stopPropagation();
                        onLeave(true);
                    },
                    sx: {
                        backgroundColor: dash.card,
                        backgroundImage: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        ...(docked
                            ? { width: PANEL_WIDTH, top: FLOAT_INSET, right: FLOAT_INSET, height: `calc(100% - ${FLOAT_INSET * 2}px)`, borderRadius: GLASS_RADIUS, border: `1px solid ${dash.line}`, boxShadow: GLASS_SHADOW }
                            : phone
                              ? { height: '92dvh', borderRadius: '18px 18px 0 0' }
                              : { width: 'min(420px, calc(100vw - 48px))' }),
                    },
                },
            }}
        >
            <Box sx={{ px: PANEL_SIDE, pt: '16px', pb: '12px', display: 'grid', gap: '12px', borderBottom: `1px solid ${dash.line}` }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Box component="h2" sx={{ m: 0, ...type.title }}>
                        {title}
                    </Box>
                    {aside}
                    <IconButton onClick={onClose} aria-label="Close" sx={{ width: 40, height: 40, my: '-6px', ml: 'auto', mr: '-8px', color: dash.muted, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                        <CloseIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </Box>
                {top}
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>{children}</Box>
            {foot}
        </Drawer>
    );
}
