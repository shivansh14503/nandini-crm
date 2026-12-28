import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { createRateLimiter, localHit } from '../../middlewares/rateLimiter.js';
import { HttpError } from '../../utils/httpError.js';
import { requireUser } from '../../utils/requestContext.js';

/** How often one person may ask, in how many seconds: well above what the web app does with a dozen tabs open. */
export const LIMITS = {
    beat: { max: 120, windowSeconds: 60, message: 'Too many requests. Please wait a minute.' },
    read: { max: 120, windowSeconds: 60, message: 'You are opening Pulse screens too fast. Please wait a minute.' },
    print: { max: 30, windowSeconds: 60, message: 'Too many requests. Please wait a minute.' },
    export: { max: 10, windowSeconds: 600, message: 'Too many exports. Please wait a few minutes.' },
    goals: { max: 60, windowSeconds: 600, message: 'Too many changes of goals. Please wait a few minutes.' },
    /** Browsers in front ask four times a minute, and once more when somebody comes back to them. */
    locationCheck: { max: 120, windowSeconds: 60, message: 'Too many requests. Please wait a minute.' },
    place: { max: 30, windowSeconds: 60, message: 'Too many requests. Please wait a minute.' },
    ping: { max: 60, windowSeconds: 600, message: 'Too many pings. Please wait a few minutes.' },
    remind: { max: 60, windowSeconds: 600, message: 'Too many reminders. Please wait a few minutes.' },
} as const;

/** Counted in Redis, or in this process while Redis can't. */
export function limit(kind: keyof typeof LIMITS) {
    const { max, windowSeconds, message } = LIMITS[kind];
    const keyPrefix = `ratelimit:pulse-${kind}`;
    const keyGenerator = (req: Request) => String(requireUser(req).id);
    return createRateLimiter({
        keyPrefix,
        max,
        windowSeconds,
        message,
        keyGenerator,
        fallback: (req: Request, res: Response, next: NextFunction) => {
            const { allowed, retryAfterSeconds } = localHit(`${keyPrefix}:${keyGenerator(req)}`, max, windowSeconds);
            if (allowed) return next();
            res.setHeader('Retry-After', String(retryAfterSeconds));
            next(new HttpError(message, StatusCodes.TOO_MANY_REQUESTS, { code: 'RATE_LIMITED' }));
        },
    });
}
