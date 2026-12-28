import { randomUUID } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { HttpError } from '../../utils/httpError.js';
import { planSessionLimit, sessionLimitMessage, type SessionRules } from './core/sessionRules.js';
import { sessionLengthSeconds } from './sessionPolicy.js';
import { countsTowardSessionLimit } from './sessionRecord.js';
import { sessionService, type SessionMetadata } from './session.service.js';

/**
 * Opening a session under the session rules (admin plan SEC-02): sign-in and a password set from a link both come
 * here. The limit needs Redis: while it is down sessions are untracked and not counted (the token still ends at the
 * longest session). An admin's "Sign in as" session (SEC-11c) is opened elsewhere (impersonation.service.ts) and is
 * left out of the count, so it never blocks the person's own sign-in and is never signed out to make room.
 */

/** 409 SESSION_LIMIT: the person is at the limit and their role refuses new sign-ins there. */
export const sessionLimitReached = (maxSessions: number) =>
    new HttpError(sessionLimitMessage(maxSessions), StatusCodes.CONFLICT, { code: 'SESSION_LIMIT' });

/**
 * Throws 409 SESSION_LIMIT when `rules` refuse a new sign-in and the user already has the most sessions allowed. Call
 * it after the password checks and before anything is written.
 */
export async function assertSessionAllowed(userId: number, rules: SessionRules): Promise<void> {
    if (rules.maxSessions <= 0 || rules.atLimit !== 'refuse') return;
    const live = await sessionService.list(userId);
    if (live && planSessionLimit(live.filter(countsTowardSessionLimit), '', rules).refuse) throw sessionLimitReached(rules.maxSessions);
}

/** For the token of a sign-in: whether it is the person's first. `user` as read before `lastLoginAt` is written. */
export const firstSignInOf = ({ lastLoginAt }: { lastLoginAt: Date | null }): { firstSignIn?: true } => (lastLoginAt === null ? { firstSignIn: true } : {});

export interface OpenedSession {
    jti: string;
    tracked: boolean;
    /** The token's (and cookie's) life: the longest session. */
    ttlSeconds: number;
    /** Older sessions signed out to make room (newest sign-in wins); 0 when none, null when that failed. */
    signedOut: number | null;
}

/** Records a new session with the rules' longest session and idle timeout, then signs out the oldest beyond the limit. */
export async function openSession(userId: number, context: SessionMetadata, rules: SessionRules): Promise<OpenedSession> {
    const jti = randomUUID();
    const ttlSeconds = sessionLengthSeconds(rules);
    const tracked = await sessionService.create(userId, jti, context, { ttlSeconds, idleMinutes: rules.idleMinutes });
    let signedOut: number | null = 0;
    if (tracked && rules.maxSessions > 0 && rules.atLimit === 'signOutOldest') {
        // Counted after the new one is recorded, so two sign-ins at the same moment still end at the limit.
        const live = await sessionService.list(userId);
        signedOut = live ? await sessionService.revokeMany(userId, planSessionLimit(live.filter(countsTowardSessionLimit), jti, rules).signOut) : null;
    }
    return { jti, tracked, ttlSeconds, signedOut };
}
