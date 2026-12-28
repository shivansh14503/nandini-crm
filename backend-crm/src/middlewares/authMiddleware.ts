import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ENV } from '../config/env.js';
import { accountStillActive } from '../modules/auth/accountStatus.js';
import { sessionService } from '../modules/auth/session.service.js';
import { tokenService, type VerifiedToken } from '../modules/auth/token.service.js';
import { HttpError } from '../utils/httpError.js';
import { canDo, hasAdminArea, isAdminUser, permissionDeniedMessage, type AccessAction } from '../modules/shared/accessControl.js';
import { ADMIN_AREA_DENIED_MESSAGE, type AdminAreaKey } from '../modules/roles/adminAreas.js';
import type { PermissionModule } from '../modules/roles/permissions.js';
import { adminGrantOf } from '../modules/roles/roleDefaults.js';
import { currentRoleOf, ensureFresh, isLoaded, resolveRole } from '../modules/roles/roleRegistry.js';
import { adminAreasNotHeldIssue, superAdminOnly } from '../modules/user-admin/userAdmin.rules.js';
import type { Impersonator } from '../types/user.types.js';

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

const SESSION_ENDED = 'Your session has ended. Please sign in again.';

/**
 * Whether the admin behind a "Sign in as" session (SEC-11c) may still be signed in as the user: their own session is
 * still signed in (checked in Redis, and kept from idling out while they work as the other user), their role (as
 * Admin › Users holds it now) still holds the Users admin area, and the manage rule that let them start it still holds
 * for both roles as they are now (assertMayManageUser: only a Super Admin over a Super Admin, and the user's admin areas
 * all held by the admin). Editing a role in Admin › Roles revokes no session, so without this last check the session
 * could gain admin areas the admin doesn't hold. A deactivated admin's sessions are revoked, so the session check covers
 * that too. While Redis can't be asked the token is trusted, as for any session (it lasts ≤ 1 h).
 */
async function impersonatorStillAllowed(verified: VerifiedToken, imp: Impersonator, touch: boolean): Promise<boolean> {
    if ((await sessionService.isActive(imp.id, imp.jti, { touch })) === false) return false;
    await ensureFresh();
    // Before the role snapshot has ever loaded (a database outage at start-up) there is nothing to check against.
    if (!isLoaded()) return true;
    const actorRole = currentRoleOf(imp.id, '');
    if (!hasAdminArea({ role: actorRole }, 'users')) return false;
    const targetRole = currentRoleOf(verified.id, verified.role);
    if (superAdminOnly(actorRole, targetRole, null)) return false;
    return adminAreasNotHeldIssue(adminGrantOf(resolveRole(actorRole)), adminGrantOf(resolveRole(targetRole)), null) === null;
}

/**
 * Requires a valid session: verifies the JWT, then (for tracked sessions) checks Redis that it hasn't been
 * revoked. If Redis can't answer, or the session is untracked (opened while Redis was down), the account itself must
 * still be active (accountStatus.ts, read from the database and kept 30 s; code review S11), so an outage doesn't log
 * everyone out but a deactivated user stays out. Deactivating a user (Admin › Users) revokes their tracked sessions, so
 * those end here at once.
 * A "Sign in as" session (the token's `imp` claim, SEC-11c) also needs the admin behind it to still be signed in and
 * allowed (impersonatorStillAllowed); otherwise it is signed out and the request gets the same 401 as an ended session.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
    const token = readToken(req);
    if (!token) return next(HttpError.unauthorized());

    const verified = tryVerifyToken(token);
    if (!verified) return next(HttpError.unauthorized('Invalid or expired session token'));

    // A request the web app sent on its own while nobody used the page (X-CRM-Idle, SEC-02) doesn't hold off the idle
    // timeout. Trusting the header is safe: it can only shorten the sender's own session.
    const touch = req.get(USER_IDLE_HEADER) !== '1';
    const sessionActive = verified.tracked ? await sessionService.isActive(verified.id, verified.jti, { touch }) : null;
    if (sessionActive === false) return next(HttpError.unauthorized(SESSION_ENDED));
    if (sessionActive === null && !(await accountStillActive(verified.id))) return next(HttpError.unauthorized(SESSION_ENDED));
    if (verified.impersonator && !(await impersonatorStillAllowed(verified, verified.impersonator, touch))) {
        await sessionService.revoke(verified.id, verified.jti);
        return next(HttpError.unauthorized(SESSION_ENDED));
    }

    // The role as Admin › Users holds it now (a renamed role, or a role changed since sign-in), not the token's copy.
    await ensureFresh();
    req.user = { id: verified.id, username: verified.username, role: currentRoleOf(verified.id, verified.role) };
    req.auth = { jti: verified.jti, tracked: verified.tracked, ...(verified.firstSignIn ? { firstSignIn: true } : {}), ...(verified.impersonator ? { impersonator: verified.impersonator } : {}) };
    next();
}

/**
 * For a large body parser mounted in app.ts ahead of its router's `authenticate` (code review S5): a request without a
 * valid, unexpired session token gets 401 before its body is read, so nobody signed out can make the API parse
 * megabytes of JSON. Only the token's signature is checked here; the router's `authenticate` still does the full check.
 */
export function requireSessionToken(req: Request, _res: Response, next: NextFunction): void {
    if (!tryVerifyToken(readToken(req))) return next(HttpError.unauthorized());
    next();
}

export const IMPERSONATION_FORBIDDEN_MESSAGE = 'Not available while you’re signed in as someone else.';

/** 403 IMPERSONATION_FORBIDDEN: what a "Sign in as" session may not do (password, profile, sessions, private mail…). */
export const impersonationForbidden = () => new HttpError(IMPERSONATION_FORBIDDEN_MESSAGE, StatusCodes.FORBIDDEN, { code: 'IMPERSONATION_FORBIDDEN' });

/**
 * Refuses a route to a "Sign in as" session (SEC-11c) with 403 IMPERSONATION_FORBIDDEN: the user's password, profile,
 * photo, preferences and sessions, their booking links, their private logged email, and signing in as someone else
 * again. Use after `authenticate`.
 */
export function forbidWhileImpersonating(req: Request, _res: Response, next: NextFunction): void {
    if (req.auth?.impersonator) return next(impersonationForbidden());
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
 * are applied by the service. `list` is the module's list (View alone); `view` opens a record (View, Edit or Delete). Use after `authenticate`.
 */
export function requirePermission(module: PermissionModule, action: AccessAction) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        if (!req.user) return next(HttpError.unauthorized());
        if (!canDo(req.user, module, action)) return next(HttpError.forbidden(permissionDeniedMessage(module, action)));
        next();
    };
}
