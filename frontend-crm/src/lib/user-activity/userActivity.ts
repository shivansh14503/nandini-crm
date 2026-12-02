/**
 * Whether the person is using the app right now, for the session idle timeout (admin plan SEC-02). The API counts a
 * request as activity, so requests the app makes on its own (the bell's poll, refetch on focus, a list's refresh)
 * would keep an unattended tab signed in for ever. Requests sent while nobody has touched the page for a minute carry
 * `X-CRM-Idle: 1` (apiClient `setAuditHeaders`) and don't move the session's idle expiry.
 */

/** No input for this long = the person isn't using the page (the API refreshes a session at most once a minute). */
export const USER_IDLE_AFTER_MS = 60_000;

export const USER_IDLE_HEADER = 'X-CRM-Idle';

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

let lastInputAt = Date.now();
let tracking = false;

const markActive = () => {
    lastInputAt = Date.now();
};

function startTracking(): void {
    if (tracking || typeof window === 'undefined') return;
    tracking = true;
    for (const type of INPUT_EVENTS) window.addEventListener(type, markActive, { capture: true, passive: true });
}

/** True when nobody has used the page for a minute. Starts listening on first use (counted from page load). */
export function isUserIdle(now = Date.now()): boolean {
    startTracking();
    // Input inside an iframe (the PDF viewer and previews) never reaches this window: while one has focus in a
    // focused page, count the person as active.
    if (typeof document !== 'undefined' && document.hasFocus() && document.activeElement?.tagName === 'IFRAME') lastInputAt = now;
    return now - lastInputAt >= USER_IDLE_AFTER_MS;
}

/** For tests. */
export function markUserActive(at = Date.now()): void {
    lastInputAt = at;
}
