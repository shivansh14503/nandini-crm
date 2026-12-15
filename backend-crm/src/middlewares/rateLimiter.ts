import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ENV } from '../config/env.js';
import { logger } from '../config/logger.js';
import { isRedisReady, redis } from '../config/redis.js';
import { HttpError } from '../utils/httpError.js';

export interface WindowState {
    count: number;
    /** Seconds until the window resets. */
    ttl: number;
}

/**
 * Fixed-window counter: the first hit creates the key with its expiry (SET … NX EX), later hits only INCR,
 * so the window never extends. Returns null when Redis is unavailable (callers fail open).
 */
export async function rateLimitHit(key: string, windowSeconds: number): Promise<WindowState | null> {
    if (!isRedisReady()) return null;
    try {
        const results = await redis.multi().set(key, 0, 'EX', windowSeconds, 'NX').incr(key).ttl(key).exec();
        const count = Number(results?.[1]?.[1]);
        const ttl = Number(results?.[2]?.[1]);
        return Number.isFinite(count) ? { count, ttl: ttl > 0 ? ttl : windowSeconds } : null;
    } catch (err) {
        logger.warn({ err: (err as Error).message, key }, 'Rate limiter unavailable; allowing request');
        return null;
    }
}

async function peek(key: string): Promise<WindowState | null> {
    if (!isRedisReady()) return null;
    try {
        const [count, ttl] = await Promise.all([redis.get(key), redis.ttl(key)]);
        return count === null ? { count: 0, ttl: 0 } : { count: Number(count), ttl: Math.max(ttl, 0) };
    } catch (err) {
        logger.warn({ err: (err as Error).message, key }, 'Rate limiter unavailable; allowing request');
        return null;
    }
}

// ── In-process counters ──────────────────────────────────────────────────────
// Used whenever Redis can't count, by limiters that must never go unlimited (public pages, sign-in). Per process, so
// with N API instances they allow up to N times the limit.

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

/** The in-process counter `key` without counting: hits so far and seconds until its window ends. */
function localPeek(key: string, now: number = Date.now()): WindowState {
    const entry = windows.get(key);
    return entry && entry.resetAt > now ? { count: entry.count, ttl: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) } : { count: 0, ttl: 0 };
}

/** Tests: forget the in-process counts. */
export function resetLocalLimits(): void {
    windows.clear();
}

function tooManyRequests(res: Response, retryAfterSeconds: number, message: string): HttpError {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return new HttpError(message, StatusCodes.TOO_MANY_REQUESTS, { code: 'RATE_LIMITED' });
}

export interface RateLimiterOptions {
    /** Redis key namespace, e.g. `ratelimit:api`. */
    keyPrefix: string;
    max: number;
    windowSeconds: number;
    keyGenerator?: (req: Request) => string;
    message?: string;
    /**
     * Runs instead of letting the request through whenever Redis can't count it (not connected, or a command
     * failed while it reports ready), e.g. an in-process limiter for calls that must never go unlimited.
     * Omitted = fail open, as before.
     */
    fallback?: (req: Request, res: Response, next: NextFunction) => void;
}

/** Generic Redis-backed limiter counting every request. Fails open (allows traffic) if Redis is down, unless `fallback` is set. */
export function createRateLimiter(options: RateLimiterOptions) {
    const { keyPrefix, max, windowSeconds, keyGenerator = (req) => req.ip ?? 'unknown', fallback } = options;
    const message = options.message ?? 'Too many requests. Please try again later.';

    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        const state = await rateLimitHit(`${keyPrefix}:${keyGenerator(req)}`, windowSeconds);
        if (!state) return fallback ? fallback(req, res, next) : next();

        res.setHeader('RateLimit-Limit', String(max));
        res.setHeader('RateLimit-Remaining', String(Math.max(max - state.count, 0)));
        res.setHeader('RateLimit-Reset', String(state.ttl));

        if (state.count > max) return next(tooManyRequests(res, state.ttl, message));
        next();
    };
}

// ── Login brute-force protection ─────────────────────────────────────────────
// Only failed attempts count (keyed `ratelimit:login:{ip}`), so users behind one office NAT aren't
// locked out by their colleagues' successful logins. While Redis can't count, the in-process counter does, so
// password guessing is never unlimited (code review S12).

const loginKey = (ip: string | undefined) => `ratelimit:login:${ip ?? 'unknown'}`;
const LOGIN_LIMIT_MESSAGE = 'Too many failed login attempts. Please try again later.';

export const loginRateLimit = {
    /** Middleware: rejects with 429 once the IP has used up its failed attempts for the window. */
    async guard(req: Request, res: Response, next: NextFunction): Promise<void> {
        const state = (await peek(loginKey(req.ip))) ?? localPeek(loginKey(req.ip));
        if (state.count >= ENV.RATE_LIMIT.LOGIN_MAX) {
            return next(tooManyRequests(res, state.ttl || ENV.RATE_LIMIT.LOGIN_WINDOW_SECONDS, LOGIN_LIMIT_MESSAGE));
        }
        next();
    },

    async recordFailure(ip: string | undefined): Promise<void> {
        const counted = await rateLimitHit(loginKey(ip), ENV.RATE_LIMIT.LOGIN_WINDOW_SECONDS);
        if (!counted) localHit(loginKey(ip), ENV.RATE_LIMIT.LOGIN_MAX, ENV.RATE_LIMIT.LOGIN_WINDOW_SECONDS);
    },

    async reset(ip: string | undefined): Promise<void> {
        windows.delete(loginKey(ip));
        if (!isRedisReady()) return;
        await redis.del(loginKey(ip)).catch((err: Error) => {
            logger.warn({ err: err.message }, 'Failed to reset login rate limit');
        });
    },
};
