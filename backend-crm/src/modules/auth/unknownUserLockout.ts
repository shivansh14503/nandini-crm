import { createHash } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { afterFailedLogin, isLocked, type LockoutPolicy, type LockoutState } from './accountLockout.js';

/**
 * Account lockout for usernames that don't exist (code review S9). A real account answers "locked" (423) after the
 * lockout policy's wrong passwords; if a made-up name kept answering "invalid username or password", that difference
 * would tell an outsider which usernames are real. So wrong passwords for an unknown name are counted the same way, by
 * the same policy and the same rules (afterFailedLogin), in Redis instead of a Users row, and the name "locks" too.
 *
 * Keyed by a hash of the trimmed, lower-cased name (usernames match case-insensitively in the database), so the key
 * holds no typed text. Kept until the window or the lock ends, whichever is later. Without Redis nothing is counted
 * and the answer stays 401: the per-address sign-in limit still applies then (rateLimiter.ts › loginRateLimit).
 */

const keyFor = (username: string): string => `auth:lockout:unknown:${createHash('sha256').update(username.trim().toLowerCase()).digest('hex')}`;

interface StoredState {
    failedLoginCount: number;
    lastFailedLoginAt: string | null;
    lockedUntil: string | null;
}

const toState = (stored: StoredState | null): LockoutState => ({
    failedLoginCount: stored?.failedLoginCount ?? 0,
    lastFailedLoginAt: stored?.lastFailedLoginAt ? new Date(stored.lastFailedLoginAt) : null,
    lockedUntil: stored?.lockedUntil ? new Date(stored.lockedUntil) : null,
});

/**
 * Counts one wrong password for a username that doesn't exist. Returns when the name is locked until, if it is locked
 * now (by this attempt or an earlier one), else null: the caller answers 423 ACCOUNT_LOCKED or 401 exactly as for a
 * real account.
 */
export async function recordUnknownUserFailure(username: string, policy: LockoutPolicy, now: Date = new Date()): Promise<Date | null> {
    if (!isRedisReady()) return null;
    const key = keyFor(username);
    try {
        const raw = await redis.get(key);
        const state = toState(raw ? (JSON.parse(raw) as StoredState) : null);
        // Locked: refused without counting, as a locked real account is.
        if (isLocked(state.lockedUntil, now)) return state.lockedUntil;
        const outcome = afterFailedLogin(state, policy, now);
        const keepSeconds = Math.max(policy.windowMinutes, outcome.locked ? policy.lockMinutes : 0) * 60 + 60;
        const stored: StoredState = {
            failedLoginCount: outcome.next.failedLoginCount,
            lastFailedLoginAt: outcome.next.lastFailedLoginAt?.toISOString() ?? null,
            lockedUntil: outcome.next.lockedUntil?.toISOString() ?? null,
        };
        await redis.set(key, JSON.stringify(stored), 'EX', keepSeconds);
        return outcome.locked ? outcome.next.lockedUntil : null;
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Could not count a wrong password for an unknown username');
        return null;
    }
}
