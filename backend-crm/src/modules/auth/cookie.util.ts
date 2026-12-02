import type { Response, CookieOptions } from 'express';
import { ENV } from '../../config/env.js';

/** `maxAgeMs`: the token's life (the longest session of the user's session rules); default SESSION_TTL_SECONDS. */
export function getAuthCookieOptions(maxAgeMs: number = ENV.COOKIE.MAX_AGE_MS): CookieOptions {
    return {
        httpOnly: true,
        secure: ENV.IS_PRODUCTION,
        sameSite: ENV.IS_PRODUCTION ? 'none' : 'lax',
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
        secure: ENV.IS_PRODUCTION,
        sameSite: ENV.IS_PRODUCTION ? 'none' : 'lax',
        path: '/',
    });
}
