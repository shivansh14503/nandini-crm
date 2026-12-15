import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { ENV } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { loginRateLimit, resetLocalLimits } from './rateLimiter.js';

/** Code review S12: with Redis down (never connected in tests) failed sign-ins are still limited per address. */
afterEach(() => resetLocalLimits());

async function guard(ip: string): Promise<unknown> {
    let passed: unknown = 'not called';
    const res = { setHeader: () => undefined } as unknown as Response;
    await loginRateLimit.guard({ ip } as Request, res, (err?: unknown) => {
        passed = err;
    });
    return passed;
}

describe('sign-in limit without Redis', () => {
    it('refuses an address after its failed attempts, and only that address', async () => {
        for (let i = 0; i < ENV.RATE_LIMIT.LOGIN_MAX; i++) {
            assert.equal(await guard('10.0.0.7'), undefined);
            await loginRateLimit.recordFailure('10.0.0.7');
        }
        const refused = await guard('10.0.0.7');
        assert.ok(refused instanceof HttpError && refused.statusCode === 429);
        assert.equal(await guard('10.0.0.8'), undefined);
    });

    it('starts again after a successful sign-in', async () => {
        for (let i = 0; i < ENV.RATE_LIMIT.LOGIN_MAX; i++) await loginRateLimit.recordFailure('10.0.0.9');
        await loginRateLimit.reset('10.0.0.9');
        assert.equal(await guard('10.0.0.9'), undefined);
    });
});
