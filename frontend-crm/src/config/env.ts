const API_PORT = process.env.NEXT_PUBLIC_API_PORT || '8008';

/**
 * Where the browser sends API calls (CRM-154):
 * - `NEXT_PUBLIC_API_URL` set: that address (a separate API host; cross-origin, CORS preflights apply).
 * - otherwise, by default: the page's own origin (''), so `/api/...` goes to the Next.js server, which forwards it to
 *   the backend (`rewrites()` in next.config.ts, target `BACKEND_URL`). Same-origin: no CORS preflight per request.
 * - `NEXT_PUBLIC_API_MODE=direct`: the old behaviour, `<page protocol>//<page hostname>:NEXT_PUBLIC_API_PORT`.
 * On the server (no window) there is no page origin, so it is the backend address itself.
 */
function resolveApiUrl(): string {
    if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '');
    if (typeof window !== 'undefined') {
        if (process.env.NEXT_PUBLIC_API_MODE === 'direct') {
            return `${window.location.protocol}//${window.location.hostname}:${API_PORT}`;
        }
        return '';
    }
    return `http://localhost:${API_PORT}`;
}

export const ENV = {
    get API_URL() {
        return resolveApiUrl();
    },
} as const;
