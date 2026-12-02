import { StatusCodes } from 'http-status-codes';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthSession, AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { sessionService } from '../auth/session.service.js';
import { assertMayManageUser } from '../user-admin/manageGuard.js';
import { toAdminSessionDtos, type AdminSessionsResponse, type SessionOwner } from './sessionsAdmin.dto.js';

/**
 * Admin › Sessions › Who's signed in (admin plan SEC-02): everyone's tracked sessions (Redis `session:{userId}:{jti}`)
 * with device, IP and last activity, and signing one person's sessions out. Sessions opened while Redis was down are
 * untracked and can't be listed or signed out (they end with their token).
 */

const unavailable = () =>
    new HttpError('Signed-in sessions can’t be read right now. Try again in a minute.', StatusCodes.SERVICE_UNAVAILABLE, { code: 'SESSIONS_UNAVAILABLE' });

const currentSession = () => new HttpError('This is your own session. Use Sign out in the menu to end it.', StatusCodes.BAD_REQUEST, { code: 'CURRENT_SESSION' });

/**
 * The person whose sessions are signed out: null when their user row is gone (removed outside the app; their sessions
 * still work until they end, so they can still be signed out). 403 SUPER_ADMIN_ONLY when a non-Super Admin acts on a
 * Super Admin, and 403 ADMIN_AREA_NOT_HELD when an admin who isn't a full admin acts on someone holding admin areas
 * they don't, as in Admin › Users.
 */
async function ownerOf(admin: AuthUser, userId: number): Promise<SessionOwner | null> {
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, fullName: true, role: true } });
    // As in Admin › Users: 403 SUPER_ADMIN_ONLY, and ADMIN_AREA_NOT_HELD for a person holding admin areas the admin lacks.
    if (owner) await assertMayManageUser(prisma, admin, owner.role, null);
    return owner;
}

export const sessionsAdminService = {
    /** GET /api/admin/sessions */
    async list(session: { userId: number; jti: string }): Promise<AdminSessionsResponse> {
        const all = await sessionService.listAll();
        if (!all) return { available: false, more: false, sessions: [] };
        const ids = [...new Set(all.sessions.map((s) => s.userId))];
        const owners = ids.length
            ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, fullName: true, role: true, photo: { select: { id: true } } } })
            : [];
        return { available: true, more: all.more, sessions: toAdminSessionDtos(all.sessions, new Map(owners.map((o) => [o.id, o])), session) };
    },

    /** DELETE /api/admin/sessions/:userId/:sessionId: signs out one session (not the admin's own). */
    async revokeOne(admin: AuthUser, adminSession: AuthSession, userId: number, sessionId: string): Promise<void> {
        if (userId === admin.id && sessionId === adminSession.jti) throw currentSession();
        const owner = await ownerOf(admin, userId);
        const revoked = await sessionService.revokeOne(userId, sessionId);
        if (revoked === null) throw unavailable();
        if (!revoked) throw HttpError.notFound('This session has already ended.');
        void auditService.enqueue({
            entityType: 'User',
            entityId: String(userId),
            action: 'SESSION_REVOKE',
            changedBy: admin.username,
            actor: { id: admin.id, role: admin.role },
            changes: { scope: 'admin_one', sessionId, username: owner?.username ?? null },
        });
    },

    /**
     * POST /api/admin/sessions/:userId/sign-out-all: signs out every session of a person (for the admin themselves,
     * every other one). 503 when Redis can't be asked or fails partway: the admin must not be told it worked.
     */
    async revokeAll(admin: AuthUser, adminSession: AuthSession, userId: number): Promise<{ signedOutSessions: number }> {
        const owner = await ownerOf(admin, userId);
        const signedOutSessions = userId === admin.id ? await sessionService.revokeAllExcept(userId, adminSession.jti) : await sessionService.revokeAll(userId);
        if (signedOutSessions === null) throw unavailable();
        if (!owner && signedOutSessions === 0) throw HttpError.notFound('There is no such user.');
        void auditService.enqueue({
            entityType: 'User',
            entityId: String(userId),
            action: 'SESSION_REVOKE',
            changedBy: admin.username,
            actor: { id: admin.id, role: admin.role },
            changes: { scope: 'admin_all', signedOutSessions, username: owner?.username ?? null },
        });
        return { signedOutSessions };
    },
};
