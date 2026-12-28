import { Router, type Request, type Response } from 'express';
import { authenticate, forbidWhileImpersonating } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { requireUser } from '../../utils/requestContext.js';
import type { AuthSession } from '../../types/user.types.js';
import { followDaysOf } from '../employee-360/employee360.giveBack.js';
import { preferencesService } from '../preferences/preferences.service.js';
import { preferencesPatchSchema, type PreferencesPatch } from '../preferences/preferences.validator.js';
import { userMailboxService } from '../user-mailbox/userMailbox.service.js';
import { mailboxSaveSchema, type MailboxSaveInput } from '../user-mailbox/userMailbox.validator.js';
import { profileService } from './profile.service.js';
import { photoUploadSchema, profileUpdateSchema, sessionIdParamSchema, signatureUploadSchema, type PhotoUploadInput, type ProfileUpdateInput, type SignatureUploadInput } from './profile.validator.js';

/**
 * /api/me (My Profile: the signed-in user's own profile, photo, sessions and notification preferences; every route acts
 * on the caller only)
 *   GET    /profile          → ProfileDto { id, username, firstName, lastName, fullName, email, role, department, jobTitle,
 *                              reportsTo: { id, name } | null, mobile, officePhone, photoUrl,
 *                              lastLoginAt, passwordChangedAt, createdAt }   (jobTitle / reportsTo are set in Admin › Users)
 *   PATCH  /profile          { firstName?, lastName?, mobile?, officePhone? } (other keys refused) → ProfileDto
 *                              firstName required when sent; '' / null clears lastName / mobile / officePhone;
 *                              phones are E.164 (national Indian numbers are normalized). fullName is recomputed.
 *   PUT    /photo            { mimeType: image/png|image/jpeg|image/webp, data: base64 or data: URI, fileName? }
 *                              ≤ 512 KB decoded → { photoUrl }   400 INVALID_IMAGE · 400 IMAGE_TOO_LARGE
 *   DELETE /photo            → { photoUrl: null }
 *   GET    /sessions         → { tracked, sessions: [{ id, current, ip, userAgent, device, createdAt, expiresAt, lastSeenAt,
 *                              impersonatedBy }] }
 *                              current first, then newest; { tracked: false, sessions: [] } while Redis is down
 *   DELETE /sessions/:id     signs out one other session → { id }   400 CURRENT_SESSION · 404 · 503 SESSIONS_UNAVAILABLE
 *   DELETE /sessions         signs out all other sessions → { signedOutSessions }
 *   (the two DELETE /sessions routes: 30 requests / 10 min per user)
 *   GET    /preferences      → PreferencesDto { inApp: { activity_reminder, activity_assigned, activity_invited,
 *                              contract_renewal }, morningSummaryEmail, defaultReminder, outOfOffice: { from, to, message,
 *                              active } | null, onLeave, email, mail: { summaryEnabled, mailEnabled }, updatedAt }
 *   PATCH  /preferences      { inApp?: { <kind>?: boolean }, morningSummaryEmail?, defaultReminder?: <reminder> | 'none' |
 *                              null, outOfOffice?: { from, to, message? } | null } (other keys refused) → PreferencesDto
 *                              400 VALIDATION_ERROR (path ['outOfOffice', 'from' | 'to' | 'message'] for the date rules)
 *   GET    /mailbox          → UserMailboxDto { email | null, lastTestAt, lastTestOk, lastTestMessage, needsPassword,
 *                              available }   (Gmail sending, CRM-615; email null = not set up or skipped)
 *   PUT    /mailbox          { email, appPassword? } → { mailbox, message }: signs in to smtp.gmail.com first, saves only
 *                              when Gmail accepts. appPassword (16 letters, spaces ignored) may be left out to re-check the
 *                              saved one for the same address. 400 GMAIL_SIGN_IN_FAILED · 503 MAILBOX_UNAVAILABLE (no
 *                              INTEGRATIONS_ENCRYPTION_KEY)
 *   POST   /mailbox/test     → { ok, message, mailbox }   signs in again with the saved one · 404 when none
 *   DELETE /mailbox          → UserMailboxDto (removed; emails go out from the company sender again)
 *   (PUT and POST /mailbox…: 10 requests / 10 min per user, each signs in to Gmail)
 *
 * Changing the password is POST /api/auth/change-password; photos are served by GET /api/user-photos/:id.
 * While an admin is signed in as the user (Admin › Users › Sign in as, SEC-11c) every write here is refused with 403
 * IMPERSONATION_FORBIDDEN (profile, photo, preferences, signing sessions out); the GETs work. Sessions list
 * `impersonatedBy` (the admin's username) on a "Sign in as" session, null on the user's own.
 */
const router = Router();
router.use(authenticate);

const sessionRevokeLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:session-revoke',
    max: 30,
    windowSeconds: 10 * 60,
    keyGenerator: (req: Request) => (req.user ? `user:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`),
    message: 'Too many sign-out requests. Please wait a few minutes.',
});

const mailboxCheckLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:mailbox-check',
    max: 10,
    windowSeconds: 10 * 60,
    keyGenerator: (req: Request) => (req.user ? `user:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`),
    message: 'Too many Gmail checks. Please wait a few minutes.',
});

function requireSession(req: Request): AuthSession {
    if (!req.auth) throw HttpError.unauthorized();
    return req.auth;
}

router.get('/profile', async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.get(requireUser(req)));
});

router.patch('/profile', forbidWhileImpersonating, validateRequest({ body: profileUpdateSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.update(requireUser(req), req.body as ProfileUpdateInput), 'Profile updated');
});

router.put('/photo', forbidWhileImpersonating, validateRequest({ body: photoUploadSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.setPhoto(requireUser(req), req.body as PhotoUploadInput), 'Photo updated');
});

router.delete('/photo', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.removePhoto(requireUser(req)), 'Photo removed');
});

router.put('/signature', forbidWhileImpersonating, validateRequest({ body: signatureUploadSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.setSignature(requireUser(req), req.body as SignatureUploadInput), 'Signature updated');
});

router.delete('/signature', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.removeSignature(requireUser(req)), 'Signature removed');
});

router.get('/preferences', async (req: Request, res: Response) => {
    sendSuccess(res, await preferencesService.get(requireUser(req)));
});

router.patch('/preferences', forbidWhileImpersonating, validateRequest({ body: preferencesPatchSchema }), async (req: Request, res: Response) => {
    const user = requireUser(req);
    const patch = req.body as PreferencesPatch;
    const saved = await preferencesService.update(user, patch);
    // What others do for them while they are away goes by these days.
    if (patch.outOfOffice !== undefined) await followDaysOf(user.username);
    sendSuccess(res, saved, 'Preferences saved');
});

router.get('/mailbox', async (req: Request, res: Response) => {
    sendSuccess(res, await userMailboxService.get(requireUser(req)));
});

router.put('/mailbox', forbidWhileImpersonating, mailboxCheckLimiter, validateRequest({ body: mailboxSaveSchema }), async (req: Request, res: Response) => {
    const result = await userMailboxService.save(requireUser(req), req.body as MailboxSaveInput);
    sendSuccess(res, result, result.message);
});

router.post('/mailbox/test', forbidWhileImpersonating, mailboxCheckLimiter, async (req: Request, res: Response) => {
    const result = await userMailboxService.test(requireUser(req));
    sendSuccess(res, result, result.message);
});

router.delete('/mailbox', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendSuccess(res, await userMailboxService.remove(requireUser(req)), 'Gmail sending removed');
});

router.get('/sessions', async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.sessions(requireUser(req), requireSession(req)));
});

router.delete('/sessions/:id', forbidWhileImpersonating, sessionRevokeLimiter, validateRequest({ params: sessionIdParamSchema }), async (req: Request, res: Response) => {
    const id = String(req.params.id);
    await profileService.revokeSession(requireUser(req), requireSession(req), id);
    sendSuccess(res, { id }, 'Session signed out');
});

router.delete('/sessions', forbidWhileImpersonating, sessionRevokeLimiter, async (req: Request, res: Response) => {
    sendSuccess(res, await profileService.revokeOtherSessions(requireUser(req), requireSession(req)), 'Other sessions signed out');
});

export default router;
