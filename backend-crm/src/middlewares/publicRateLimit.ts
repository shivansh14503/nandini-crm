import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { HttpError } from '../utils/httpError.js';
import { createRateLimiter, rateLimitHit } from './rateLimiter.js';

/**
 * Rate limits of the public pages (booking pages, web forms): counted in Redis (fixed windows); whenever Redis can't
 * count (down, or a command failing), an in-process counter takes over instead of letting the request through, since
 * these routes are open to the internet and write CRM records. Per process, so with N API instances the fallback allows
 * up to N times the limit.
 *
 * `publicLimiter` is route middleware (counts every request, per IP). `chargePublicLimit` is charged by a service once a
 * request is a real attempt (per link or form), so junk requests only use up their own IP's quota.
 */

export const PUBLIC_RATE_LIMIT_MESSAGE = 'Too many requests. Please wait a little and try again.';

export interface PublicLimit {
    max: number;
    windowSeconds: number;
}

const windows = new Map<string, { count: number; resetAt: number }>();
const MAX_KEYS = 20_000;

/** One hit on the in-process counter `key`. */
export function localHit(key: string, max: number, windowSeconds: number, now: number = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
        if (windows.size >= MAX_KEYS) {
            for (const [k, e] of windows) if (e.resetAt <= now) windows.delete(k);
            if (windows.size >= MAX_KEYS) windows.clear();
        }
        windows.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
        return { allowed: true, retryAfterSeconds: 0 };
    }
    entry.count += 1;
    return { allowed: entry.count <= max, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

/** Tests: forget the in-process counts. */
export function resetLocalPublicLimits(): void {
    windows.clear();
}

export const byIp = (req: Request): string => `ip:${req.ip ?? 'unknown'}`;

/** Route middleware: `limit` per `keyGenerator` (default the IP) under `keyPrefix`; 429 RATE_LIMITED past it. */
export function publicLimiter(keyPrefix: string, limit: PublicLimit, keyGenerator: (req: Request) => string = byIp) {
    const fallback = (req: Request, res: Response, next: NextFunction) => {
        const { allowed, retryAfterSeconds } = localHit(`${keyPrefix}:${keyGenerator(req)}`, limit.max, limit.windowSeconds);
        if (allowed) return next();
        res.setHeader('Retry-After', String(retryAfterSeconds));
        next(new HttpError(PUBLIC_RATE_LIMIT_MESSAGE, StatusCodes.TOO_MANY_REQUESTS, { code: 'RATE_LIMITED' }));
    };
    return createRateLimiter({ keyPrefix, max: limit.max, windowSeconds: limit.windowSeconds, keyGenerator, message: PUBLIC_RATE_LIMIT_MESSAGE, fallback });
}

/** A limit charged by a service was reached (429 RATE_LIMITED; the router adds `Retry-After`). */
export class PublicRateLimitError extends HttpError {
    readonly retryAfterSeconds: number;
    constructor(retryAfterSeconds: number) {
        super(PUBLIC_RATE_LIMIT_MESSAGE, StatusCodes.TOO_MANY_REQUESTS, { code: 'RATE_LIMITED' });
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

/** One hit on the counter `key`; throws PublicRateLimitError past `limit`. */
export async function chargePublicLimit(key: string, limit: PublicLimit): Promise<void> {
    const state = await rateLimitHit(key, limit.windowSeconds);
    if (state) {
        if (state.count > limit.max) throw new PublicRateLimitError(state.ttl);
        return;
    }
    const local = localHit(key, limit.max, limit.windowSeconds);
    if (!local.allowed) throw new PublicRateLimitError(local.retryAfterSeconds);
}

/** Router error step: a service-charged limit tells the client when to retry, then the app's error handler answers. */
export function retryAfterHeader(err: unknown, _req: Request, res: Response, next: NextFunction): void {
    if (err instanceof PublicRateLimitError) res.setHeader('Retry-After', String(err.retryAfterSeconds));
    next(err);
}
