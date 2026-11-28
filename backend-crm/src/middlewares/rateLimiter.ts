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
// locked out by their colleagues' successful logins. Each account's own failures from the address are also counted
// (`ratelimit:login:{ip}:{username}`) so that signing in takes back only that account's failures: a user who mistyped
// their own password starts clean, but signing into one account never clears guesses made against other usernames
// (password spraying from an address that holds one valid account).

const loginKey = (ip: string | undefined) => `ratelimit:login:${ip ?? 'unknown'}`;
const loginAccountKey = (ip: string | undefined, username: string) => `${loginKey(ip)}:${username.trim().toLowerCase()}`;
const LOGIN_LIMIT_MESSAGE = 'Too many failed login attempts. Please try again later.';

/**
 * Takes the account's own failures (KEYS[2]) off the address's count (KEYS[1]) and deletes the account's key. The
 * address key keeps its expiry; it is deleted when nothing is left. Returns how many failures were taken back.
 */
const TAKE_BACK_OWN_FAILURES = `
local own = tonumber(redis.call('GET', KEYS[2]) or '0') or 0
redis.call('DEL', KEYS[2])
if own > 0 then
    local left = (tonumber(redis.call('GET', KEYS[1]) or '0') or 0) - own
    if left <= 0 then redis.call('DEL', KEYS[1]) else redis.call('DECRBY', KEYS[1], own) end
end
return own
`;

export const loginRateLimit = {
    /** Middleware: rejects with 429 once the IP has used up its failed attempts for the window. */
    async guard(req: Request, res: Response, next: NextFunction): Promise<void> {
        const state = await peek(loginKey(req.ip));
        if (state && state.count >= ENV.RATE_LIMIT.LOGIN_MAX) {
            return next(tooManyRequests(res, state.ttl || ENV.RATE_LIMIT.LOGIN_WINDOW_SECONDS, LOGIN_LIMIT_MESSAGE));
        }
        next();
    },

    /**
     * Counts a failed sign-in against the address and, when the username is a real account (`username`), against that
     * account's share of it, which a later successful sign-in to the account takes back (`reset`).
     */
    async recordFailure(ip: string | undefined, username?: string): Promise<void> {
        await rateLimitHit(loginKey(ip), ENV.RATE_LIMIT.LOGIN_WINDOW_SECONDS);
        if (username) await rateLimitHit(loginAccountKey(ip, username), ENV.RATE_LIMIT.LOGIN_WINDOW_SECONDS);
    },

    /** After a successful sign-in: takes this account's own failures off the address's count (never anyone else's). */
    async reset(ip: string | undefined, username: string): Promise<void> {
        if (!isRedisReady()) return;
        await redis.eval(TAKE_BACK_OWN_FAILURES, 2, loginKey(ip), loginAccountKey(ip, username)).catch((err: Error) => {
            logger.warn({ err: err.message }, 'Failed to reset login rate limit');
        });
    },
};
