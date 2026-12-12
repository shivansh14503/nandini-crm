'use client';

import { useEffect, useId, useSyncExternalStore } from 'react';
import { FLOAT_INSET } from '@/theme/glass';

/**
 * Tracks floating right-side panels (detail drawers docked beside a list on wide screens) so the floating navbar
 * can end short of them and switch to its compact, icon-only controls, and dialogs open in the space left of them.
 */
const panels = new Map<string, number>();
const listeners = new Set<() => void>();
let snapshot = 0;

/**
 * CSS variable on <html> holding the room the docked panel takes from the right edge (its width plus its inset) while
 * one is open. The theme's MuiDialog container pads its right side by it, so a dialog centres in the space beside the
 * drawer instead of running under it.
 */
const RIGHT_PANEL_SPACE_VAR = '--crm-right-panel-space';

function emit() {
    snapshot = panels.size ? Math.max(...panels.values()) : 0;
    if (typeof document !== 'undefined') {
        const root = document.documentElement.style;
        if (snapshot) root.setProperty(RIGHT_PANEL_SPACE_VAR, `${snapshot + FLOAT_INSET}px`);
        else root.removeProperty(RIGHT_PANEL_SPACE_VAR);
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Width (px) of the widest docked right panel, or 0 when none is open. */
export function useRightPanelWidth(): number {
    return useSyncExternalStore(subscribe, () => snapshot, () => 0);
}

/** Registers a docked right panel of `width` px while `active` is true. */
export function useRegisterRightPanel(active: boolean, width: number) {
    const id = useId();
    useEffect(() => {
        if (!active) return;
        panels.set(id, width);
        emit();
        return () => {
            panels.delete(id);
            emit();
        };
    }, [active, width, id]);
}
