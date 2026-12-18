import { useSyncExternalStore } from 'react';

/**
 * Whether the dashboard and the Reports page charts move (CRM-594, CRM-610). It follows the device's "reduce motion"
 * setting until the user picks for themselves with the dashboard's Reduce motion switch; that pick stays on this
 * device, like the light / dark mode, and stills the report charts too.
 */

const STORAGE_KEY = 'crm:dashboard:motion';
const QUERY = '(prefers-reduced-motion: reduce)';
type Choice = 'reduced' | 'full';

const listeners = new Set<() => void>();

function readChoice(): Choice | null {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        return raw === 'reduced' || raw === 'full' ? raw : null;
    } catch {
        return null;
    }
}

const reducedNow = (): boolean => {
    const choice = readChoice();
    return choice ? choice === 'reduced' : window.matchMedia(QUERY).matches;
};

function subscribe(listener: () => void): () => void {
    const media = window.matchMedia(QUERY);
    listeners.add(listener);
    media.addEventListener('change', listener);
    // Another tab changed the switch.
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        media.removeEventListener('change', listener);
        window.removeEventListener('storage', listener);
    };
}

/** True when the page should stay still. The server render, and the first paint, never move. */
export function useReducedMotion(): boolean {
    return useSyncExternalStore(subscribe, reducedNow, () => true);
}

/** The user's own pick; storage that can't be written leaves the device setting in charge. */
export function setReducedMotion(reduced: boolean): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, reduced ? 'reduced' : 'full');
    } catch {
        return;
    }
    listeners.forEach((listener) => listener());
}
