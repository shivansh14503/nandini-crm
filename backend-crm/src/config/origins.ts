import { ENV } from './env.js';

/**
 * Which browser origins are the CRM itself (code review S3). Used by CORS (app.ts) and the cross-site request guard
 * (middlewares/requestOrigin.ts).
 *
 * Only CLIENT_ORIGIN, the origins listed in CORS_ALLOWED_ORIGINS, and a page on this machine (`localhost` /
 * `127.0.0.1`, any port: developer machines) count. Other office-network addresses no longer do: any device there could
 * serve a page that reads the API as the signed-in user. The browser normally calls `/api` on the app's own address
 * (the Next.js proxy), which needs no CORS at all.
 */
export const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const trimSlash = (origin: string) => origin.trim().replace(/\/+$/, '');

/** True when `origin` is CLIENT_ORIGIN, listed in `allowed` (CORS_ALLOWED_ORIGINS) or a loopback page. Pure. */
export function isAppOrigin(
    origin: string | null | undefined,
    clientOrigin: string = ENV.CLIENT_ORIGIN,
    allowed: readonly string[] = ENV.CORS_ALLOWED_ORIGINS,
): boolean {
    if (!origin || typeof origin !== 'string') return false;
    if (origin === trimSlash(clientOrigin) || LOOPBACK_ORIGIN.test(origin)) return true;
    return allowed.some((entry) => trimSlash(entry) === origin);
}
