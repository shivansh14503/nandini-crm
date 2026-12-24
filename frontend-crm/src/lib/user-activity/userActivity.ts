/**
 * Whether the person is using the app right now, for the session idle timeout (admin plan SEC-02). The API counts a
 * request as activity, so requests the app makes on its own (the bell's poll, refetch on focus, a list's refresh)
 * would keep an unattended tab signed in for ever. Requests sent while nobody has touched the page for a minute carry
 * `X-CRM-Idle: 1` (apiClient `setAuditHeaders`) and don't move the session's idle expiry. Pulse (CRM-686) reads the same
 * clock for its active and idle time.
 */

/** No input for this long = the person isn't using the page (the API refreshes a session at most once a minute). */
export const USER_IDLE_AFTER_MS = 60_000;

export const USER_IDLE_HEADER = 'X-CRM-Idle';

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
/** Pointer moves come by the hundred; those who listen hear of them once a second. */
const TELL_EVERY_MS = 1_000;

let lastInputAt = Date.now();
let lastToldAt = 0;
let tracking = false;
const listeners = new Set<(at: number) => void>();

const markActive = () => {
    lastInputAt = Date.now();
    if (listeners.size === 0 || lastInputAt - lastToldAt < TELL_EVERY_MS) return;
    lastToldAt = lastInputAt;
    listeners.forEach((listener) => listener(lastInputAt));
};

function startTracking(): void {
    if (tracking || typeof window === 'undefined') return;
    tracking = true;
    for (const type of INPUT_EVENTS) window.addEventListener(type, markActive, { capture: true, passive: true });
}

/** When the person last used this page. Starts listening on first use (counted from page load). */
export function lastUserInput(now = Date.now()): number {
    startTracking();
    // Input inside an iframe (the PDF viewer and previews) never reaches this window: while one has focus in a
    // focused page, count the person as active.
    if (typeof document !== 'undefined' && document.hasFocus() && document.activeElement?.tagName === 'IFRAME') lastInputAt = now;
    return lastInputAt;
}

/** True when nobody has used the page for a minute. */
export function isUserIdle(now = Date.now()): boolean {
    return now - lastUserInput(now) >= USER_IDLE_AFTER_MS;
}

/** Calls `listener` while the person uses the page, at most once a second; returns the unsubscribe function. */
export function subscribeUserInput(listener: (at: number) => void): () => void {
    startTracking();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** For tests. */
export function markUserActive(at = Date.now()): void {
    lastInputAt = at;
}
