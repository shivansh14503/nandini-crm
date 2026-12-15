import type { Response, CookieOptions } from 'express';
import { ENV } from '../../config/env.js';

/**
 * The sign-in cookie is `SameSite=Lax` (COOKIE_SAME_SITE) in every environment: the browser leaves it off requests that
 * another website starts, so a page elsewhere can't act as the signed-in user (CSRF, code review S2). The browser calls
 * the API on the app's own address (the Next.js `/api` proxy, CRM-154), so the cookie is never needed cross-site.
 * `None` is only for a frontend on another domain (`NEXT_PUBLIC_API_URL`) and is then always `Secure`.
 */
function sameSiteOptions(): Pick<CookieOptions, 'secure' | 'sameSite'> {
    const sameSite = ENV.COOKIE.SAME_SITE;
    return { secure: ENV.IS_PRODUCTION || sameSite === 'none', sameSite };
}

/** `maxAgeMs`: the token's life (the longest session of the user's session rules); default SESSION_TTL_SECONDS. */
export function getAuthCookieOptions(maxAgeMs: number = ENV.COOKIE.MAX_AGE_MS): CookieOptions {
    return {
        httpOnly: true,
        ...sameSiteOptions(),
        maxAge: maxAgeMs,
        path: '/',
    };
}

export function setAuthCookie(res: Response, token: string, maxAgeMs?: number): void {
    res.cookie(ENV.COOKIE.NAME, token, getAuthCookieOptions(maxAgeMs));
}

export function clearAuthCookie(res: Response): void {
    res.clearCookie(ENV.COOKIE.NAME, {
        httpOnly: true,
        ...sameSiteOptions(),
        path: '/',
    });
}
