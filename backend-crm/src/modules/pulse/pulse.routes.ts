import { Router, type Request, type Response } from 'express';
import { authenticate, forbidWhileImpersonating, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { PULSE_AREA } from './pulse.access.js';
import { personDay } from './pulse.day.js';
import { acceptPulseNotice, noticeStatus, pulseMe } from './pulse.me.js';
import { pulseNow } from './pulse.now.js';
import { beatSchema, recordBeat } from './pulse.record.js';
import { remind } from './pulse.remind.js';
import { exportTeamWork, teamWork } from './pulse.team.js';

/**
 * /api/pulse (epic CRM-685): who is using what in the CRM. The settings are the company setting `monitoring.pulse`
 * (/api/admin/settings, Monitoring area).
 *   GET  /me             → PulseMeDto: whether my activity is recorded, the notice I have to accept, whose activity I may see
 *   POST /beat           { page, record?, idleSeconds } → { recording }: what I have open now; each minute from the web app
 *   POST /notice/accept  → PulseMeDto: I accept the notice as it stands now
 *   GET  /notice/people  → who accepted the notice and who hasn't yet (Monitoring area)
 *   GET  /now?team=      → PulseNow: everybody I see with what they have open, their day so far, what is due and who needs
 *                          attention; `team` = a manager, for them and the people below them
 *   GET  /team?team=&period=&from=&to=  → PulseTeamWork: what they got done over some days (the last 7 by default, at most
 *                          92) beside the days before, person by person; `from` and `to` with `period=custom`
 *   GET  /team/export?…&rows=people|days  → the same as an Excel file: a row a person, or a person and day
 *   GET  /people/:username/day?date=  → PulsePersonDay: one person's day (today by default); also my own, while the setting
 *                          `access.ownDay` allows it
 *   POST /people/:username/remind  { record? } → { remindedAt }: a notification asking them to look at their work, or at one
 *                          open record of theirs; at most one in two hours, then `remindedAt` is that of the last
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

pulseRouter.get('/now', async (req: Request, res: Response) => {
    sendSuccess(res, await pulseNow(req.query, requireUser(req)));
});

pulseRouter.get('/team', async (req: Request, res: Response) => {
    sendSuccess(res, await teamWork(req.query, requireUser(req)));
});

pulseRouter.get('/team/export', async (req: Request, res: Response) => {
    await exportTeamWork(res, req.query, requireUser(req));
});

pulseRouter.get('/people/:username/day', async (req: Request, res: Response) => {
    sendSuccess(res, await personDay(String(req.params.username), req.query, requireUser(req)));
});

pulseRouter.post('/people/:username/remind', async (req: Request, res: Response) => {
    sendSuccess(res, await remind(String(req.params.username), req.body, requireUser(req)));
});
