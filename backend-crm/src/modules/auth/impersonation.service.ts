import { randomUUID } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthSession, AuthUser, Impersonator } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { impersonationForbidden } from '../../middlewares/authMiddleware.js';
import { AUTH_ME_SELECT, toAuthMeDto, type AuthMeDto, type ImpersonatorDto } from '../profile/profile.dto.js';
import { assertMayManageUser } from '../user-admin/manageGuard.js';
import { loadSessionRules } from './sessionPolicy.js';
import { sessionService, type SessionRecord } from './session.service.js';
import { tokenService } from './token.service.js';

/**
 * "Sign in as" for admins (Admin › Users, SEC-11c, Jira CRM-222). An admin holding the Users admin area opens a session
 * as another user to see the CRM as they do: a new tracked session of that user (`session:{userId}:{jti}` with the
 * admin's id, username and own session in the row) and a token with the `imp` claim. It lasts at most an hour and never
 * past the admin's own session, takes no part in the user's session limit, and doesn't touch the user's last sign-in or
 * wrong-password count. Every request checks the admin's own session is still signed in (authMiddleware.ts); everything
 * done is recorded as the user with the admin in AuditLog.impersonatorId / impersonatedBy. "Return to your account" (or
 * Sign out) ends it and signs the admin's own session back in with the same session id.
 */

/** Longest "Sign in as" session (also never past the admin's own session's end). */
export const IMPERSONATION_MAX_SECONDS = 60 * 60;

/** Shortest life left on the admin's session that still opens one: less would end before anything can be looked at. */
const MIN_SECONDS = 60;

const SESSION_ENDED = 'Your session has ended. Please sign in again.';

const validation = (message: string) => new HttpError(message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR' });

const storeUnavailable = () =>
    new HttpError('Sign in as needs the session store, which isn’t available right now. Try again in a minute.', StatusCodes.SERVICE_UNAVAILABLE, {
        code: 'SERVICE_UNAVAILABLE',
    });

/**
 * Seconds left of a session: until it ends however active (`endsAt`; for rows from before it was kept, the key's
 * expiry). null when the session has no end at all; 0 or less when it is over.
 */
export function secondsLeft(record: Pick<SessionRecord, 'endsAt' | 'expiresAt'>, now: number = Date.now()): number | null {
    const end = record.endsAt ?? record.expiresAt;
    if (!end) return null;
    return Math.floor((Date.parse(end) - now) / 1000);
}

/** How long a "Sign in as" session lasts: an hour, or what is left of the admin's own session when that is less. */
export const impersonationTtlSeconds = (adminSecondsLeft: number | null): number =>
    Math.min(IMPERSONATION_MAX_SECONDS, adminSecondsLeft ?? IMPERSONATION_MAX_SECONDS);

const nameOf = (row: { fullName: string | null; username: string }) => row.fullName?.trim() || row.username;

export interface ImpersonationStarted {
    /** The user signed in as, as GET /api/auth/me answers (with `impersonator`). */
    user: AuthMeDto;
    token: string;
    maxAgeMs: number;
}

/** After "Return to your account": the admin's own session back (a new token for it), or nothing when it has ended. */
export type ImpersonationEnded = { returned: true; user: AuthMeDto; token: string; maxAgeMs: number } | { returned: false };

export const impersonationService = {
    /**
     * POST /api/admin/users/:id/impersonate. 400 VALIDATION_ERROR: own account, a deactivated user, a user who hasn't
     * set up their account yet (invite pending), or the admin's own session ends within a minute. 403
     * IMPERSONATION_FORBIDDEN when already signed in as someone; 403 SUPER_ADMIN_ONLY / ADMIN_AREA_NOT_HELD as for every
     * Admin › Users action; 404; 503 SERVICE_UNAVAILABLE without Redis (the admin's session can't be checked then).
     */
    async start(actor: AuthUser, actorSession: AuthSession, targetId: number, context: { ip?: string; userAgent?: string } = {}): Promise<ImpersonationStarted> {
        if (actorSession.impersonator) throw impersonationForbidden();
        if (targetId === actor.id) throw validation('You’re already signed in as yourself.');

        const target = await prisma.user.findUnique({ where: { id: targetId }, select: { ...AUTH_ME_SELECT, isActive: true, invitePending: true } });
        if (!target) throw HttpError.notFound('User not found.');
        await assertMayManageUser(prisma, actor, target.role, null);
        const name = nameOf(target);
        if (!target.isActive) throw validation(`${name} is deactivated. Activate the account first to sign in as them.`);
        if (target.invitePending) throw validation(`${name} hasn’t set up their account yet, so there is nothing to sign in to.`);

        // The admin's own session must be tracked: every request of the new session checks it is still signed in.
        if (!actorSession.tracked) throw storeUnavailable();
        const adminActive = await sessionService.isActive(actor.id, actorSession.jti, { touch: false });
        if (adminActive === null) throw storeUnavailable();
        const adminRecord = adminActive ? await sessionService.get(actor.id, actorSession.jti) : null;
        if (!adminRecord) throw HttpError.unauthorized(SESSION_ENDED);
        const ttlSeconds = impersonationTtlSeconds(secondsLeft(adminRecord));
        if (ttlSeconds < MIN_SECONDS) throw validation('Your own session is about to end. Sign out, sign in again, then try once more.');
        // Idle timeout: the admin's own (their session's rules), else the user's role's.
        const idleMinutes = adminRecord.idleMinutes > 0 ? adminRecord.idleMinutes : (await loadSessionRules(target.role)).idleMinutes;

        const jti = randomUUID();
        const impersonator: Impersonator = { id: actor.id, username: actor.username, jti: actorSession.jti };
        const created = await sessionService.create(
            target.id,
            jti,
            { ...context, impersonatorId: impersonator.id, impersonatorUsername: impersonator.username, impersonatorJti: impersonator.jti },
            { ttlSeconds, idleMinutes },
        );
        if (!created) throw storeUnavailable();

        // Read again after the session exists (as at sign-in): a deactivation that committed meanwhile ran its revokeAll
        // before this session was recorded.
        const [fresh, admin] = await Promise.all([
            prisma.user.findUnique({ where: { id: target.id }, select: { isActive: true, invitePending: true } }),
            prisma.user.findUnique({ where: { id: actor.id }, select: { fullName: true, username: true } }),
        ]);
        if (!fresh || !fresh.isActive || fresh.invitePending) {
            await sessionService.revoke(target.id, jti);
            throw validation(`${name} can’t be signed in as right now: the account was changed meanwhile.`);
        }

        const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
        void auditService.enqueue({
            entityType: 'User',
            entityId: String(target.id),
            action: 'IMPERSONATE_START',
            changedBy: actor.username,
            changes: { asUsername: target.username, asUserId: target.id, sessionId: jti, expiresAt },
        });

        const by: ImpersonatorDto = { id: actor.id, username: actor.username, name: admin ? nameOf(admin) : actor.username };
        return {
            user: toAuthMeDto(target, by),
            token: tokenService.generateToken({ id: target.id, username: target.username, role: target.role }, { jti, tracked: true, impersonator }, ttlSeconds),
            maxAgeMs: ttlSeconds * 1000,
        };
    },

    /**
     * Ends a "Sign in as" session (POST /api/auth/impersonation/return, or POST /api/auth/logout while signed in as):
     * signs it out, audits IMPERSONATE_END, and when the admin's own session is still signed in (and they are still an
     * active user) issues a new token for it: the same session id, their current role, and what is left of it. A "Sign
     * in as" session that has already ended (or can't be checked without Redis) returns nothing and audits nothing.
     * 400 VALIDATION_ERROR when `session` isn't a "Sign in as" session.
     */
    async stop(user: AuthUser, session: AuthSession): Promise<ImpersonationEnded> {
        const imp = session.impersonator;
        if (!imp) throw validation('You aren’t signed in as someone else.');

        // POST /api/auth/logout reaches here with only the token's signature checked: a session that has already ended
        // (signed out from My Profile or Who's signed in, returned from before, or the admin's own session gone) must
        // never be swapped for the admin's session. Nothing is audited for it: it ended already. Without Redis
        // (`null`) the admin's session can't be checked either, so it isn't returned to then.
        const live = await sessionService.isActive(user.id, session.jti, { touch: false });
        if (live !== true) {
            await sessionService.revoke(user.id, session.jti);
            return { returned: false };
        }

        const own = await sessionService.get(user.id, session.jti);
        await sessionService.revoke(user.id, session.jti);
        const started = own?.createdAt ? Date.parse(own.createdAt) : NaN;
        const durationSeconds = Number.isNaN(started) ? null : Math.max(0, Math.round((Date.now() - started) / 1000));

        const adminActive = await sessionService.isActive(imp.id, imp.jti, { touch: true });
        const record = adminActive ? await sessionService.get(imp.id, imp.jti) : null;
        // Read even when their session has ended: the IMPERSONATE_END entry is the admin's, with their role (not the user's).
        const admin = await prisma.user.findUnique({ where: { id: imp.id }, select: { ...AUTH_ME_SELECT, isActive: true } });
        const left = record ? (secondsLeft(record) ?? ENV.SESSION_TTL_SECONDS) : 0;

        void auditService.enqueue({
            entityType: 'User',
            entityId: String(user.id),
            action: 'IMPERSONATE_END',
            changedBy: imp.username,
            // The admin's own entry, though the request still came in on the "Sign in as" session.
            actor: { id: imp.id, role: admin?.role, sessionId: imp.jti, impersonator: null },
            changes: { asUsername: user.username, asUserId: user.id, sessionId: session.jti, durationSeconds },
        });

        if (!record || !admin || !admin.isActive || left <= 0) return { returned: false };
        return {
            returned: true,
            user: toAuthMeDto(admin),
            token: tokenService.generateToken({ id: admin.id, username: admin.username, role: admin.role }, { jti: imp.jti, tracked: true }, left),
            maxAgeMs: left * 1000,
        };
    },
};
