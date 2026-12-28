import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../../utils/apiResponse.js';
import { requireUser } from '../../../utils/requestContext.js';
import { limit } from '../pulse.limits.js';
import { acceptNotice, checkLocation, checkSchema, NOT_RECORDED, ping, placeSchema, recordPlace } from './location.record.js';
import { locationDay, locationScreen } from './location.screens.js';

/**
 * /api/pulse/location (CRM-728): where people are, while the CRM is open, in business hours, once they said yes in their
 * browser. How often and for how long is part of the setting `monitoring.pulse`. Who sees whom: location.access.ts. Every
 * view and every ping is written to the audit log (pulse.views.ts).
 *   POST /check          { signal, inFront } → LocationCheck: what my browser says; whether my place is wanted now
 *   POST /noticed        → { noticed }: I read that my location is recorded, and went on
 *   POST /place          { latitude, longitude, accuracy } → { recorded }: where I am
 *   GET  /?team=         → LocationScreen: the last known place of everybody I may locate; `team` = a manager, for them and
 *                          the people below them (403 without the right)
 *   GET  /people/:username?date=  → LocationDay: one person's places on a day (today by default)
 *   POST /people/:username/ping   → LocationRow: asks their open CRM for the place now; 400 outside business hours
 *
 * An admin signed in as somebody else records nothing: it would be the admin's place.
 */
export const locationRouter = Router();
locationRouter.use(authenticate);
locationRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

const isSomebodyElse = (req: Request) => Boolean(req.auth?.impersonator);

locationRouter.post('/check', limit('locationCheck'), async (req: Request, res: Response) => {
    const body = checkSchema.parse(req.body ?? {});
    sendSuccess(res, isSomebodyElse(req) ? NOT_RECORDED : await checkLocation(requireUser(req).id, body));
});

locationRouter.post('/noticed', limit('place'), async (req: Request, res: Response) => {
    sendSuccess(res, isSomebodyElse(req) ? { noticed: false } : await acceptNotice(requireUser(req).id));
});

locationRouter.post('/place', limit('place'), async (req: Request, res: Response) => {
    const body = placeSchema.parse(req.body ?? {});
    sendSuccess(res, isSomebodyElse(req) ? { recorded: false } : await recordPlace(requireUser(req).id, body));
});

locationRouter.get('/', limit('read'), async (req: Request, res: Response) => {
    sendSuccess(res, await locationScreen(req.query, requireUser(req)));
});

locationRouter.get('/people/:username', limit('read'), async (req: Request, res: Response) => {
    sendSuccess(res, await locationDay(String(req.params.username), req.query, requireUser(req)));
});

locationRouter.post('/people/:username/ping', limit('ping'), async (req: Request, res: Response) => {
    sendSuccess(res, await ping(String(req.params.username), requireUser(req)));
});
