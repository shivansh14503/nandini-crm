import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { PULSE_AREA } from './pulse.access.js';
import { personDay } from './pulse.day.js';
import { pulseExports } from './pulse.exports.js';
import { dailyGoals, saveDailyGoals } from './pulse.goals.js';
import { limit } from './pulse.limits.js';
import { pulseMe } from './pulse.me.js';
import { neglectedRecords } from './pulse.neglected.js';
import { pulseNow } from './pulse.now.js';
import { pulseOverview } from './pulse.overview.js';
import { notePrint, printSchema } from './pulse.prints.js';
import { beatSchema, recordBeat } from './pulse.record.js';
import { remind } from './pulse.remind.js';
import { exportTeamWork, teamWork } from './pulse.team.js';
import { crmUsage } from './pulse.usage.js';
import { pulseSignedInAs } from './pulse.signedInAs.js';
import { pulseViews } from './pulse.views.js';

/**
 * /api/pulse (epic CRM-685): who is using what in the CRM. The settings are the company setting `monitoring.pulse`
 * (/api/admin/settings, admin area Pulse). Whose activity somebody sees and whether they may export it is up to their role
 * (roles/pulseRights.ts), never that of somebody above them (roles/hierarchy.ts), and every view of it is written to the audit log (pulse.views.ts).
 *   GET  /me             → PulseMeDto: whether my activity is recorded, whose activity I may see
 *   POST /beat           { page, record?, idleSeconds } → { recording }: what I have open now; each minute from the web app
 *   POST /print          { page, record? } → { recording }: I opened the browser's Print window on it; from the web app
 *   GET  /overview?team=&period=&from=&to=  → PulseOverview: everybody I see on one page: how many used the CRM and how
 *                          much, their active time by day, what was done and what left the CRM (the last 30 days by
 *                          default, at most 92)
 *   GET  /views?viewer=&person=&cursor=&limit=  → { items: PulseViewDto[], nextCursor }: who looked at whose activity, the
 *                          newest first (admin area Pulse)
 *   GET  /now?team=      → PulseNow: everybody I see with what they have open, their day so far, what is due and who needs
 *                          attention; `team` = a manager, for them and the people below them
 *   GET  /team?team=&period=&from=&to=  → PulseTeamWork: what they got done over some days (the last 7 by default, at most
 *                          92) beside the days before, person by person; `from` and `to` with `period=custom`
 *   GET  /team/export?…&rows=people|days  → the same as an Excel file: a row a person, or a person and day (403 without the
 *                          right to export)
 *   GET  /usage?team=&period=&from=&to=  → PulseUsage: how much everybody I see uses the CRM (the last 30 days by default,
 *                          at most 92), and which modules nobody opens
 *   GET  /exports?team=&period=&from=&to=&kind=&person=&thingKind=&thingModule=&thingName=&offset=  → PulseExports: the
 *                          exports, PDFs and prints of everybody I see (the last 30 days by default, at most 92): who took
 *                          how much, what was taken most, and each of them, 50 at a time
 *   GET  /signed-in-as?team=&period=&from=&to=&by=&as=&offset=  → PulseSignedInAsList: who was signed in as whom ("Sign in as"
 *                          in Admin › Users), from when to when and what they did then (the last 30 days by default, at
 *                          most 92), 20 at a time; only where I see both people
 *   GET  /neglected?team=&days=&kind=&owner=&offset=  → PulseNeglected: their open leads and opportunities nothing has
 *                          happened on for `days` (14 by default), the longest first, 50 at a time
 *   GET  /people/:username/day?date=  → PulsePersonDay: one person's day (today by default), or with `?from=&to=` at most
 *                          92 days of theirs added up and each along its hours; also my own, while the setting
 *                          `access.ownDay` allows it
 *   GET  /goals          → PulseDailyGoals: the people whose daily goals I set, with the goals they have (403 for who sets
 *                          nobody's)
 *   PUT  /goals          { goals: [{ username, metric, target }] } → the same: goals from today on; null ends one
 *   POST /people/:username/remind  { record? } → { remindedAt }: a notification asking them to look at their work, or at one
 *                          open record of theirs; at most one in two hours, then `remindedAt` is that of the last
 *
 * An admin signed in as somebody else records no time: a beat from such a session is ignored. What they print is theirs
 * (the audit log says who it was). Each person may ask only so
 * often (429 RATE_LIMITED, pulse.limits.ts). Where people are: location/location.routes.ts.
 */
const reading = limit('read');

export const pulseRouter = Router();
pulseRouter.use(authenticate);
pulseRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

pulseRouter.get('/me', async (req: Request, res: Response) => {
    sendSuccess(res, await pulseMe(requireUser(req), { impersonated: Boolean(req.auth?.impersonator) }));
});

pulseRouter.post('/beat', limit('beat'), async (req: Request, res: Response) => {
    const body = beatSchema.parse(req.body ?? {});
    sendSuccess(res, req.auth?.impersonator ? { recording: false } : await recordBeat(requireUser(req).id, body));
});

pulseRouter.post('/print', limit('print'), async (req: Request, res: Response) => {
    sendSuccess(res, await notePrint(requireUser(req), printSchema.parse(req.body ?? {})));
});

pulseRouter.get('/views', reading, requireAdminArea(PULSE_AREA), async (req: Request, res: Response) => {
    sendSuccess(res, await pulseViews(req.query, requireUser(req)));
});

pulseRouter.get('/now', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await pulseNow(req.query, requireUser(req)));
});

pulseRouter.get('/overview', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await pulseOverview(req.query, requireUser(req)));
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

pulseRouter.get('/exports', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await pulseExports(req.query, requireUser(req)));
});

pulseRouter.get('/signed-in-as', reading, async (req: Request, res: Response) => {
    sendSuccess(res, await pulseSignedInAs(req.query, requireUser(req)));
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
