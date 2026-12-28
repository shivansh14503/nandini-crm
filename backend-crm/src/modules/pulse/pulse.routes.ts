import { Router, type NextFunction, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authenticate, forbidWhileImpersonating, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { createRateLimiter, localHit } from '../../middlewares/rateLimiter.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { requireUser } from '../../utils/requestContext.js';
import { PULSE_AREA } from './pulse.access.js';
import { personDay } from './pulse.day.js';
import { dailyGoals, saveDailyGoals } from './pulse.goals.js';
import { acceptPulseNotice, noticeStatus, pulseMe } from './pulse.me.js';
import { neglectedRecords } from './pulse.neglected.js';
import { pulseNow } from './pulse.now.js';
import { beatSchema, recordBeat } from './pulse.record.js';
import { remind } from './pulse.remind.js';
import { exportTeamWork, teamWork } from './pulse.team.js';
import { crmUsage } from './pulse.usage.js';
import { pulseViews } from './pulse.views.js';

/**
 * /api/pulse (epic CRM-685): who is using what in the CRM. The settings are the company setting `monitoring.pulse`
 * (/api/admin/settings, admin area Pulse). Whose activity somebody sees and whether they may export it is up to their role
 * (roles/pulseRights.ts), and every view of it is written to the audit log (pulse.views.ts).
 *   GET  /me             → PulseMeDto: whether my activity is recorded, the notice I have to accept, whose activity I may see
 *   POST /beat           { page, record?, idleSeconds } → { recording }: what I have open now; each minute from the web app
 *   POST /notice/accept  → PulseMeDto: I accept the notice as it stands now
 *   GET  /notice/people  → who accepted the notice and who hasn't yet (admin area Pulse)
 *   GET  /views?viewer=&person=&cursor=&limit=  → { items: PulseViewDto[], nextCursor }: who looked at whose activity, the
 *                          newest first (admin area Pulse)
 *   GET  /now?team=      → PulseNow: everybody I see with what they have open, their day so far, what is due and who needs
 *                          attention; `team` = a manager, for them and the people below them
 *   GET  /team?team=&period=&from=&to=  → PulseTeamWork: what they got done over some days (the last 7 by default, at most
 *                          92) beside the days before, person by person; `from` and `to` with `period=custom`
 *   GET  /team/export?…&rows=people|days  → the same as an Excel file: a row a person, or a person and day (403 without the
 *                          right to export)
 *   GET  /usage?team=&period=&from=&to=  → PulseUsage: how often everybody I see uses the CRM (the last 30 days by default,
 *                          at most 92), and which modules nobody opens
 *   GET  /neglected?team=&days=&kind=&owner=&offset=  → PulseNeglected: their open leads and opportunities nothing has
 *                          happened on for `days` (14 by default), the longest first, 50 at a time
 *   GET  /people/:username/day?date=  → PulsePersonDay: one person's day (today by default); also my own, while the setting
 *                          `access.ownDay` allows it
 *   GET  /goals          → PulseDailyGoals: the people whose daily goals I set, with the goals they have (403 for who sets
 *                          nobody's)
 *   PUT  /goals          { goals: [{ username, metric, target }] } → the same: goals from today on; null ends one
 *   POST /people/:username/remind  { record? } → { remindedAt }: a notification asking them to look at their work, or at one
 *                          open record of theirs; at most one in two hours, then `remindedAt` is that of the last
 *
 * An admin signed in as somebody else records nothing: a beat from such a session is ignored, and accepting the notice
 * for the person is refused (403 IMPERSONATION_FORBIDDEN). Each person may ask only so often (429 RATE_LIMITED, LIMITS).
 */
/** How often one person may ask, in how many seconds: well above what the web app does with a dozen tabs open. */
export const LIMITS = {
    beat: { max: 120, windowSeconds: 60, message: 'Too many requests. Please wait a minute.' },
    read: { max: 120, windowSeconds: 60, message: 'You are opening Pulse screens too fast. Please wait a minute.' },
    export: { max: 10, windowSeconds: 600, message: 'Too many exports. Please wait a few minutes.' },
    goals: { max: 60, windowSeconds: 600, message: 'Too many changes of goals. Please wait a few minutes.' },
    remind: { max: 60, windowSeconds: 600, message: 'Too many reminders. Please wait a few minutes.' },
} as const;

/** Counted in Redis, or in this process while Redis can't. */
function limit(kind: keyof typeof LIMITS) {
    const { max, windowSeconds, message } = LIMITS[kind];
    const keyPrefix = `ratelimit:pulse-${kind}`;
    const keyGenerator = (req: Request) => String(requireUser(req).id);
    return createRateLimiter({
        keyPrefix,
        max,
        windowSeconds,
        message,
        keyGenerator,
        fallback: (req: Request, res: Response, next: NextFunction) => {
            const { allowed, retryAfterSeconds } = localHit(`${keyPrefix}:${keyGenerator(req)}`, max, windowSeconds);
            if (allowed) return next();
            res.setHeader('Retry-After', String(retryAfterSeconds));
            next(new HttpError(message, StatusCodes.TOO_MANY_REQUESTS, { code: 'RATE_LIMITED' }));
        },
    });
}
const reading = limit('read');

export const pulseRouter = Router();
pulseRouter.use(authenticate);
pulseRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

pulseRouter.get('/me', async (req: Request, res: Response) => {
    sendSuccess(res, await pulseMe(requireUser(req), { impersonated: Boolean(req.auth?.impersonator), firstSignIn: req.auth?.firstSignIn }));
});

pulseRouter.post('/beat', limit('beat'), async (req: Request, res: Response) => {
    const body = beatSchema.parse(req.body ?? {});
    sendSuccess(res, req.auth?.impersonator ? { recording: false } : await recordBeat(requireUser(req).id, body));
});

pulseRouter.post('/notice/accept', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendSuccess(res, await acceptPulseNotice(requireUser(req)));
});

pulseRouter.get('/notice/people', requireAdminArea(PULSE_AREA), async (_req: Request, res: Response) => {
    sendSuccess(res, await noticeStatus());
});

pulseRouter.get('/views', reading, requireAdminArea(PULSE_AREA), async (req: Request, res: Response) => {
    sendSuccess(res, await pulseViews(req.query));
});

pulseRouter.get('/now', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await pulseNow(req.query, requireUser(req)));
});

pulseRouter.get('/team', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await teamWork(req.query, requireUser(req)));
});

pulseRouter.get('/team/export', limit('export'), async (req: Request, res: Response) => {
    await exportTeamWork(res, req.query, requireUser(req));
});

pulseRouter.get('/usage', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await crmUsage(req.query, requireUser(req)));
});

pulseRouter.get('/neglected', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await neglectedRecords(req.query, requireUser(req)));
});

pulseRouter.get('/goals', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await dailyGoals(requireUser(req)));
});

pulseRouter.put('/goals', limit('goals'), async (req: Request, res: Response) => {
    sendSuccess(res, await saveDailyGoals(req.body, requireUser(req)));
});

pulseRouter.get('/people/:username/day', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await personDay(String(req.params.username), req.query, requireUser(req)));
});

pulseRouter.post('/people/:username/remind', limit('remind'), async (req: Request, res: Response) => {
    sendSuccess(res, await remind(String(req.params.username), req.body, requireUser(req)));
});
