import { Router, type Request, type Response } from 'express';
import { authenticate, forbidWhileImpersonating, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { PULSE_AREA } from './pulse.access.js';
import { acceptPulseNotice, noticeStatus, pulseMe } from './pulse.me.js';
import { beatSchema, recordBeat } from './pulse.record.js';

/**
 * /api/pulse (epic CRM-685): who is using what in the CRM. The settings are the company setting `monitoring.pulse`
 * (/api/admin/settings, Monitoring area).
 *   GET  /me             → PulseMeDto: whether my activity is recorded, the notice I have to accept, whose activity I may see
 *   POST /beat           { page, record?, idleSeconds } → { recording }: what I have open now; each minute from the web app
 *   POST /notice/accept  → PulseMeDto: I accept the notice as it stands now
 *   GET  /notice/people  → who accepted the notice and who hasn't yet (Monitoring area)
 *
 * An admin signed in as somebody else records nothing: a beat from such a session is ignored, and accepting the notice
 * for the person is refused (403 IMPERSONATION_FORBIDDEN).
 */
export const pulseRouter = Router();
pulseRouter.use(authenticate);
pulseRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

pulseRouter.get('/me', async (req: Request, res: Response) => {
    sendSuccess(res, await pulseMe(requireUser(req), { impersonated: Boolean(req.auth?.impersonator) }));
});

pulseRouter.post('/beat', async (req: Request, res: Response) => {
    const body = beatSchema.parse(req.body ?? {});
    sendSuccess(res, req.auth?.impersonator ? { recording: false } : await recordBeat(requireUser(req).id, body));
});

pulseRouter.post('/notice/accept', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendSuccess(res, await acceptPulseNotice(requireUser(req)));
});

pulseRouter.get('/notice/people', requireAdminArea(PULSE_AREA), async (_req: Request, res: Response) => {
    sendSuccess(res, await noticeStatus());
});
