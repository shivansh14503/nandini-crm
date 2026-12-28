import type { LocationSignal } from '@/types/pulseLocation.types';

/** What this browser says about its location (CRM-728), and the location itself. */

/** High accuracy: GPS on a phone. A computer goes by the Wi-Fi around it either way. */
const OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 };

/** What the last try in this tab ended with: some browsers go on saying `prompt` after a yes that is only for now. */
let lastTry: 'granted' | 'unavailable' | null = null;

/** Asks the browser for the place, which asks the person the first time; null when it gives none. */
export function locate(): Promise<GeolocationCoordinates | null> {
    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                lastTry = 'granted';
                resolve(coords);
            },
            ({ code, PERMISSION_DENIED }) => {
                lastTry = code === PERMISSION_DENIED ? null : 'unavailable';
                resolve(null);
            },
            OPTIONS,
        );
    });
}

async function permission(): Promise<PermissionStatus | null> {
    try {
        return await navigator.permissions.query({ name: 'geolocation' });
    } catch {
        // An older browser that can't say: it is found out by asking.
        return null;
    }
}

export async function currentSignal(): Promise<LocationSignal> {
    // Browsers give a location over https:// and on localhost only.
    if (!window.isSecureContext) return 'insecure';
    if (!('geolocation' in navigator)) return 'unavailable';
    const state = (await permission())?.state ?? 'prompt';
    return state === 'denied' ? 'denied' : (lastTry ?? state);
}

/** Calls `listener` when the person changes their answer in the browser; returns the function that stops it. */
export function onAnswerChange(listener: () => void): () => void {
    let status: PermissionStatus | null = null;
    let stopped = false;
    const changed = () => {
        lastTry = null;
        listener();
    };
    if (window.isSecureContext)
        void permission().then((found) => {
            if (stopped) return;
            status = found;
            status?.addEventListener('change', changed);
        });
    return () => {
        stopped = true;
        status?.removeEventListener('change', changed);
    };
}
