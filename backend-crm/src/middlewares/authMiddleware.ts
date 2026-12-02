import type { NextFunction, Request, Response } from 'express';
import { ENV } from '../config/env.js';
import { sessionService } from '../modules/auth/session.service.js';
import { tokenService, type VerifiedToken } from '../modules/auth/token.service.js';
import { HttpError } from '../utils/httpError.js';
import { canDo, hasAdminArea, isAdminUser, permissionDeniedMessage } from '../modules/shared/accessControl.js';
import { ADMIN_AREA_DENIED_MESSAGE, type AdminAreaKey } from '../modules/roles/adminAreas.js';
import type { PermissionAction, PermissionModule } from '../modules/roles/permissions.js';
import { currentRoleOf, ensureFresh } from '../modules/roles/roleRegistry.js';

/** Set by the web app on requests sent while nobody is using the page (frontend lib/user-activity). */
export const USER_IDLE_HEADER = 'X-CRM-Idle';

/** Reads the session token from the auth cookie, falling back to an `Authorization: Bearer` header. */
export function readToken(req: Request): string | undefined {
    const fromCookie: unknown = req.cookies?.[ENV.COOKIE.NAME];
    if (typeof fromCookie === 'string' && fromCookie) return fromCookie;
    return req.headers.authorization?.replace(/^Bearer\s+/i, '') || undefined;
}

/** Verifies a token without throwing; returns undefined if it is missing, invalid or expired. */
export function tryVerifyToken(token: string | undefined): VerifiedToken | undefined {
    if (!token) return undefined;
    try {
        return tokenService.verifyToken(token);
    } catch {
        return undefined;
    }
}

/**
 * Requires a valid session: verifies the JWT, then (for tracked sessions) checks Redis that it hasn't been
 * revoked. If Redis is unreachable the signed, unexpired JWT is trusted so an outage doesn't log everyone out.
 * Deactivating a user (Admin › Users) revokes their tracked sessions, so those end here at once.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
    const token = readToken(req);
    if (!token) return next(HttpError.unauthorized());

    const verified = tryVerifyToken(token);
    if (!verified) return next(HttpError.unauthorized('Invalid or expired session token'));

    // A request the web app sent on its own while nobody used the page (X-CRM-Idle, SEC-02) doesn't hold off the idle
    // timeout. Trusting the header is safe: it can only shorten the sender's own session.
    const touch = req.get(USER_IDLE_HEADER) !== '1';
    if (verified.tracked && (await sessionService.isActive(verified.id, verified.jti, { touch })) === false) {
        return next(HttpError.unauthorized('Your session has ended. Please sign in again.'));
    }

    // The role as Admin › Users holds it now (a renamed role, or a role changed since sign-in), not the token's copy.
    await ensureFresh();
    req.user = { id: verified.id, username: verified.username, role: currentRoleOf(verified.id, verified.role) };
    req.auth = { jti: verified.jti, tracked: verified.tracked };
    next();
}

/**
 * Restricts a route to roles that open the admin panel: any admin area (Admin › Roles › Admin access). Only for routes
 * every area shares; an admin page's routes use `requireAdminArea`. Use after `authenticate`.
 */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
    if (!req.user) return next(HttpError.unauthorized());
    if (!isAdminUser(req.user)) return next(HttpError.forbidden());
    next();
}

/**
 * Restricts a route to roles that hold any of `areas` (SEC-10; a full admin holds every area). 403 otherwise. Use after
 * `authenticate`.
 */
export function requireAdminArea(...areas: AdminAreaKey[]) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        if (!req.user) return next(HttpError.unauthorized());
        const user = req.user;
        if (!areas.some((area) => hasAdminArea(user, area))) return next(HttpError.forbidden(ADMIN_AREA_DENIED_MESSAGE));
        next();
    };
}

/**
 * 403 unless the user's role allows `action` on `module` at some level (Admin › Roles). Record-level limits (`own`)
 * are applied by the service. Use after `authenticate`.
 */
export function requirePermission(module: PermissionModule, action: PermissionAction) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        if (!req.user) return next(HttpError.unauthorized());
        if (!canDo(req.user, module, action)) return next(HttpError.forbidden(permissionDeniedMessage(module, action)));
        next();
    };
}
