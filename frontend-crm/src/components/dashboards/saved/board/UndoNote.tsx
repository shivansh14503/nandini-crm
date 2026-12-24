'use client';

import { useEffect, useRef } from 'react';
import { Box, Snackbar } from '@mui/material';
import type { WidgetDto } from '@/types/dashboard.types';
import { dash, ellipsis, focusRing, HOVER, tint, type } from '../../kit/dash';
import { widgetName } from '../widgetFace';

/** Long enough to read it and to reach the button; it waits while the pointer or the focus is on it. */
const STAYS_MS = 8_000;
const MENU_CLOSES_MS = 300;

export interface UndoNoteProps {
    /** The widgets taken off since the note came up. */
    removed: readonly WidgetDto[];
    /** They were removed from the keyboard: the focus, whose button went with the card, is on Undo. */
    byKey: boolean;
    onUndo: () => void;
    onGone: () => void;
}

/** What was just removed, and the way back: instead of asking first. */
export function UndoNote({ removed, byKey, onUndo, onGone }: UndoNoteProps) {
    const button = useRef<HTMLButtonElement>(null);
    const { length } = removed;
    // The menu it was picked from closes over a moment, and has the last word about the focus until then.
    useEffect(() => {
        if (!length || !byKey) return;
        const timer = setTimeout(() => button.current?.focus(), MENU_CLOSES_MS);
        return () => clearTimeout(timer);
    }, [length, byKey]);
    if (!length) return null;
    return (
        <Snackbar
            // Another one removed: the time starts over.
            key={length}
            open
            autoHideDuration={STAYS_MS}
            onClose={(_event, reason) => reason !== 'clickaway' && onGone()}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            // In the middle of what a docked panel leaves of the window.
            sx={{ left: { sm: 'calc(50% - var(--crm-right-panel-space, 0px) / 2)' } }}
        >
            <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: '12px', maxWidth: 420, width: { xs: '100%', sm: 'auto' }, pl: '16px', pr: '6px', py: '6px', borderRadius: '12px', color: dash.tipInk, backgroundColor: dash.tip, boxShadow: dash.shadowPop }}>
                <Box sx={{ ...type.label, ...ellipsis, flex: 1, color: 'inherit' }}>{length === 1 ? `Removed ${widgetName(removed[0])}` : `Removed ${length} dashlets`}</Box>
                <Box
                    ref={button}
                    component="button"
                    type="button"
                    onClick={onUndo}
                    sx={{
                        appearance: 'none',
                        border: 0,
                        font: 'inherit',
                        cursor: 'pointer',
                        minHeight: 36,
                        px: '14px',
                        borderRadius: '8px',
                        ...type.label,
                        fontWeight: 600,
                        color: 'inherit',
                        backgroundColor: tint(dash.tipInk, 14),
                        transition: `background-color ${HOVER}`,
                        '&:hover': { backgroundColor: tint(dash.tipInk, 24) },
                        ...focusRing,
                    }}
                >
                    Undo
                </Box>
            </Box>
        </Snackbar>
    );
}
