import { useEffect, useSyncExternalStore } from 'react';

/**
 * What TV mode asks of the screen it runs on (CRM-609): staying awake, filling the display, and how much larger than a
 * desk screen everything is drawn. Each goes without where the browser doesn't offer it.
 */

/** The width the dashboard is laid out for; a wider screen draws it that much larger. */
const DESIGN_WIDTH = 1440;
const MAX_SCALE = 2;

const onResize = (notify: () => void) => {
    window.addEventListener('resize', notify);
    return () => window.removeEventListener('resize', notify);
};
const scaleNow = () => Math.round(Math.min(MAX_SCALE, Math.max(1, window.innerWidth / DESIGN_WIDTH)) * 20) / 20;

/** How much larger than on a desk screen TV mode draws the dashboard: 1 up to 1440 px wide, then with the screen, in steps. */
export const useTvScale = (): number => useSyncExternalStore(onResize, scaleNow, () => 1);

const onFullscreen = (notify: () => void) => {
    document.addEventListener('fullscreenchange', notify);
    return () => document.removeEventListener('fullscreenchange', notify);
};

/** Whether the page fills the display. */
export const useFullscreen = (): boolean =>
    useSyncExternalStore(
        onFullscreen,
        () => document.fullscreenElement !== null,
        () => false,
    );

/** Fills the display with the page. Needs a click or a key press to be let through; a browser that refuses leaves the page as it is. */
export function enterFullscreen(): void {
    if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement.requestFullscreen().catch(() => undefined);
}

export function leaveFullscreen(): void {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
}

/**
 * Keeps the screen from dimming or sleeping while the component is shown. The browser lets go of the lock whenever the
 * tab is hidden, so it is asked again each time the tab comes back.
 */
export function useScreenAwake(): void {
    useEffect(() => {
        if (!('wakeLock' in navigator)) return;
        let lock: WakeLockSentinel | null = null;
        let over = false;
        const hold = async () => {
            if (document.visibilityState !== 'visible') return;
            try {
                const next = await navigator.wakeLock.request('screen');
                if (over) void next.release();
                else lock = next;
            } catch {
                // The browser said no (battery saver, an embedded page): the display's own sleep setting decides.
            }
        };
        void hold();
        document.addEventListener('visibilitychange', hold);
        return () => {
            over = true;
            document.removeEventListener('visibilitychange', hold);
            void lock?.release();
        };
    }, []);
}
