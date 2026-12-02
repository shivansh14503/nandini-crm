import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { HttpError } from '../../utils/httpError.js';
import { sessionsAdminService } from './sessionsAdmin.service.js';
import { sessionParamSchema, sessionUserParamSchema } from './sessionsAdmin.validator.js';

/**
 * Admin › Sessions › Who's signed in (admin plan SEC-02). Users and security admin area only.
 *
 *   GET    /api/admin/sessions                           → { available, more, sessions: AdminSessionDto[] }
 *   DELETE /api/admin/sessions/:userId/:sessionId        → signs out one session (400 CURRENT_SESSION for your own)
 *   POST   /api/admin/sessions/:userId/sign-out-all      → { signedOutSessions } (your own: every other one)
 *
 * 503 SESSIONS_UNAVAILABLE when Redis can't be asked; 403 SUPER_ADMIN_ONLY when someone other than a Super Admin signs
 * out a Super Admin. A person whose user row is gone can still be signed out. Each sign-out is audited SESSION_REVOKE.
 */
const router = Router();
router.use(authenticate, requireAdminArea('users'));

const sessionOf = (req: Request) => {
    if (!req.auth) throw HttpError.unauthorized();
    return req.auth;
};

router.get('/', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await sessionsAdminService.list({ userId: requireUser(req).id, jti: sessionOf(req).jti }));
});

router.delete('/:userId/:sessionId', validateRequest({ params: sessionParamSchema }), async (req: Request, res: Response) => {
    const { userId, sessionId } = sessionParamSchema.parse(req.params);
    await sessionsAdminService.revokeOne(requireUser(req), sessionOf(req), userId, sessionId);
    sendSuccess(res, { signedOut: true }, 'Session signed out');
});

router.post('/:userId/sign-out-all', validateRequest({ params: sessionUserParamSchema }), async (req: Request, res: Response) => {
    const { userId } = sessionUserParamSchema.parse(req.params);
    sendSuccess(res, await sessionsAdminService.revokeAll(requireUser(req), sessionOf(req), userId), 'Sessions signed out');
});

export default router;
