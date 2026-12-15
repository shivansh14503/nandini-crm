import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';

/**
 * Whether a user's account may still use a session, from the Users row, for the requests whose session Redis can't
 * vouch for (code review S11): Redis is unreachable, or the session was opened while it was (an untracked token).
 * Sign-outs live in Redis, so without it a signed, unexpired token used to be trusted as is, and a deactivated
 * employee who kept a copy of their cookie got back in during a Redis outage. Now the account must still exist, be
 * active and not be waiting on its invite.
 *
 * Kept in memory for 30 seconds per user, so an outage doesn't turn every request into a database read. A deactivation
 * made in this process clears its entry at once (`forgetAccountStatus`); other processes see it within 30 seconds. If the
 * database can't be read either, the token is trusted, as before: the request itself will fail on the database anyway.
 */

const CACHE_MS = 30_000;
const MAX_ENTRIES = 5_000;
const cache = new Map<number, { at: number; active: boolean }>();

export async function accountStillActive(userId: number, now: number = Date.now()): Promise<boolean> {
    const cached = cache.get(userId);
    if (cached && now - cached.at < CACHE_MS) return cached.active;
    try {
        const row = await prisma.user.findUnique({ where: { id: userId }, select: { isActive: true, invitePending: true } });
        const active = !!row && row.isActive && !row.invitePending;
        if (cache.size >= MAX_ENTRIES) cache.clear();
        cache.set(userId, { at: now, active });
        return active;
    } catch (err) {
        logger.warn({ err: (err as Error).message, userId }, 'Account status lookup failed; trusting token');
        return true;
    }
}

/** Drops a user's cached status (after a deactivation, so this process refuses their token at once). */
export function forgetAccountStatus(userId?: number): void {
    if (userId === undefined) cache.clear();
    else cache.delete(userId);
}
