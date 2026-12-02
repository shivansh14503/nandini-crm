import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authService } from './auth.service.js';
import { readToken, tryVerifyToken } from '../../middlewares/authMiddleware.js';
import { setAuthCookie, clearAuthCookie } from './cookie.util.js';
import { decoyResetHint, inviteService } from './invite.service.js';
import type { AcceptInviteInput, ChangePasswordInput, ForgotPasswordInput, LoginInput, VerifyInviteInput } from './auth.validator.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { requireUser } from '../../utils/requestContext.js';
import { logger } from '../../config/logger.js';
import { accessDtoOf, type AuthMeDto } from '../profile/profile.dto.js';

// Responses keep the existing `AuthResponse` / `LogoutResponse` shapes the frontend's AuthContext reads.

/** POST /api/auth/login — body already validated by `validateRequest({ body: loginSchema })`. */
export async function login(req: Request, res: Response): Promise<void> {
    const result = await authService.loginUser(req.body as LoginInput, {
        ip: req.ip,
        userAgent: req.get('user-agent'),
    });
    if ('passwordExpired' in result) {
        // No cookie: the user chooses a new password on /set-password with this short-lived token (SEC-01).
        res.setHeader('Cache-Control', 'no-store');
        res.status(StatusCodes.OK).json({ status: 'ok', message: 'Your password has expired. Choose a new one.', passwordExpired: true, setPasswordToken: result.setPasswordToken });
        return;
    }

    setAuthCookie(res, result.token, result.maxAgeMs);
    res.status(StatusCodes.OK).json({ status: 'ok', message: 'Login successful', user: result.user });
}

/** GET /api/auth/password-policy — public: the password rules the sign-in pages check live (no lockout numbers). */
export async function getPasswordPolicy(_req: Request, res: Response): Promise<void> {
    const { loadPasswordPolicy, publicPasswordPolicy } = await import('./passwordPolicy.js');
    res.status(StatusCodes.OK).json({ status: 'ok', policy: publicPasswordPolicy(await loadPasswordPolicy()) });
}

/** POST /api/auth/logout — always clears the cookie; revokes the session too when the token is still valid. */
export async function logout(req: Request, res: Response): Promise<void> {
    const verified = tryVerifyToken(readToken(req));
    if (verified) await authService.logout(verified, verified);

    clearAuthCookie(res);
    res.status(StatusCodes.OK).json({ status: 'ok', message: 'Logged out successfully' });
}

/**
 * GET /api/auth/me — requires `authenticate`. Read from the database (not the JWT) so a name or photo change shows at
 * once: `{ id, username, role, fullName, firstName, lastName, photoUrl, access: { adminPanel, adminAreas, fullAdmin,
 * superAdmin, permissions } }`. 401 when the account no longer exists.
 * When the database can't answer (an outage, SQL Server restarting), it falls back to the verified JWT's claims
 * with no name or photo, so a database blip never signs the user out.
 */
export async function getMe(req: Request, res: Response): Promise<void> {
    const authUser = requireUser(req);
    let user: AuthMeDto;
    try {
        user = await authService.me(authUser.id);
    } catch (err) {
        if (err instanceof HttpError) throw err;
        logger.warn({ err: (err as Error).message, userId: authUser.id }, 'GET /api/auth/me: database unavailable; answering from the token');
        user = {
            id: authUser.id,
            username: authUser.username,
            role: authUser.role,
            fullName: '',
            firstName: null,
            lastName: null,
            photoUrl: null,
            access: accessDtoOf(authUser.role, authUser.username),
        };
    }
    res.status(StatusCodes.OK).json({ status: 'ok', user });
}

/** POST /api/auth/change-password — requires `authenticate`; body validated by `changePasswordSchema`. */
export async function changePassword(req: Request, res: Response): Promise<void> {
    if (!req.auth) throw HttpError.unauthorized();
    const result = await authService.changePassword(requireUser(req), req.auth, req.body as ChangePasswordInput);
    sendSuccess(res, result, 'Password changed');
}

/** POST /api/auth/invite/verify — public; who an emailed set-password link is for (400 INVALID_INVITE otherwise). */
export async function verifyInvite(req: Request, res: Response): Promise<void> {
    sendSuccess(res, await inviteService.verify((req.body as VerifyInviteInput).token));
}

/**
 * POST /api/auth/invite/accept — public; sets the password from an emailed link and signs the user in (the same
 * cookie and answer as POST /login), so the app opens on the dashboard.
 */
export async function acceptInvite(req: Request, res: Response): Promise<void> {
    const body = req.body as AcceptInviteInput;
    const { user, token, maxAgeMs } = await inviteService.accept(body.token, body.newPassword, { ip: req.ip, userAgent: req.get('user-agent') });
    setAuthCookie(res, token, maxAgeMs);
    res.status(StatusCodes.OK).json({ status: 'ok', message: 'Password set', user });
}

/** The answer of POST /api/auth/forgot-password: the same words whether or not the account exists. */
export const forgotPasswordMessage = (sentTo: string) =>
    `If this account exists, we’ve emailed a reset link to ${sentTo}. The link works once, within 72 hours.`;

/**
 * POST /api/auth/forgot-password — public ("Forgot password?" on the sign-in page, with the username already typed).
 * Always 200 with `{ message, sentTo }`: `sentTo` is the account's work email masked (`a***@company.com`), or a stand-in
 * built the same way when nothing matches, so the answer never says whether the account exists. The answer goes out
 * after one indexed lookup in every case; the reset link itself is created and emailed afterwards.
 */
export async function forgotPassword(req: Request, res: Response): Promise<void> {
    const { identifier } = req.body as ForgotPasswordInput;
    const ip = req.ip;
    const sentTo = await inviteService.resetRecipientHint(identifier).catch((err: Error) => {
        logger.warn({ err: err.message }, 'Forgot password: the recipient could not be looked up');
        return decoyResetHint(identifier);
    });
    const message = forgotPasswordMessage(sentTo);
    sendSuccess(res, { message, sentTo }, message);
    void inviteService.requestPasswordReset(identifier, { ip }).catch((err: Error) => {
        logger.error({ err: err.message }, 'Forgot password: the request could not be handled');
    });
}
