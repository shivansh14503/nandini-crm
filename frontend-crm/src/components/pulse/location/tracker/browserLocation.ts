import type { LocationSignal } from '@/types/pulseLocation.types';
import { mayRead } from './asking';

/** What this browser says about its location (CRM-728), and the location itself. */

/** High accuracy: GPS on a phone. A computer goes by the Wi-Fi around it either way. */
const OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 };

/** When the browser last allowed it and still gave no place, in this tab: the device has none, or keeps it from the browser. */
let failedAt: number | null = null;

/** Asks the browser for the place, and so the person unless it is allowed already; null when it gives none. */
export function askForPlace(): Promise<GeolocationCoordinates | null> {
    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                failedAt = null;
                resolve(coords);
            },
            () => {
                // Counts only while it is allowed (currentSignal, readPlace): a no from the person is the browser's to tell.
                failedAt = Date.now();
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
        // An older browser that can't say.
        return null;
    }
}

/** The place, without any question to the person; null when the browser would ask one, or gives none. */
export async function readPlace(): Promise<GeolocationCoordinates | null> {
    const state = (await permission())?.state ?? 'prompt';
    return mayRead({ state, failedAt, now: Date.now() }) ? askForPlace() : null;
}

export async function currentSignal(): Promise<LocationSignal> {
    // Browsers give a location over https:// and on localhost only.
    if (!window.isSecureContext) return 'insecure';
    if (!('geolocation' in navigator)) return 'unavailable';
    const state = (await permission())?.state ?? 'prompt';
    return state === 'granted' && failedAt !== null ? 'unavailable' : state;
}

/** Calls `listener` when the person changes their answer in the browser; returns the function that stops it. */
export function onAnswerChange(listener: () => void): () => void {
    let status: PermissionStatus | null = null;
    let stopped = false;
    const changed = () => {
        failedAt = null;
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
