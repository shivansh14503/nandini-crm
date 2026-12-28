import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { whileAwayCard } from './employee360.away.js';
import { employees, exportEmployees } from './employee360.list.js';
import { handOverWork, undoHandOver } from './employee360.handOver.js';
import { remindEmployee } from './employee360.remind.js';
import { employee360 } from './employee360.service.js';

/**
 * /api/employee-360 (epic CRM-744): one page per employee. Everybody opens their own; a manager those of the people who report to
 * them at any depth; who manages users everybody's; nobody that of somebody above them (403).
 *   GET  /?team=                    → EmployeesDto: everybody whose page the viewer may open (403 without any), who needs help
 *                          first; `team` = a manager's username: them and the people below them
 *   GET  /export?team=              → the same as an Excel file, for who may export from Pulse (403 else; 10 / 10 min per person)
 *   GET  /me                        → Employee360Dto of the viewer: what is on it to do, their customers, goals and what they did
 *   GET  /people/:username          → the same of somebody else (404 for who no longer signs in), with how long they were active
 *                          for who may see that in Pulse. Everybody's work is read at most every 30 to 60 seconds
 *   POST /people/:username/remind   { module, id } → { remindedAt }: a notification to them about one of their late things; at
 *                          most one in two hours, then `remindedAt` is that of the last (60 / 10 min per person)
 *   GET  /people/:username/away?from&to   → WhileAwayDto: what falls due on the days they are away (their days out of office, or
 *                          `from` to `to`; 400 for a day that is over or a year ahead), who best takes each over, and what others have of theirs now
 *   POST /people/:username/hand-over      { from, to, items: { module, id, to }[] } → HandOverResult: each becomes the deputy's (its Assigned To)
 *                          with the viewer's own rights, up to 50 at once; one that is refused says why. It goes back by itself on the first
 *                          working day after `to` (60 / 10 min per person)
 *   POST /people/:username/hand-over/undo { ids } → UndoResult: gives it back now
 *   GET  /me/away, POST /me/hand-over, POST /me/hand-over/undo → the same of the viewer's own work
 */
export const employee360Router = Router();
employee360Router.use(authenticate);
employee360Router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

const remindLimit = createRateLimiter({ keyPrefix: 'ratelimit:employee-360-remind', max: 60, windowSeconds: 600, message: 'Too many reminders. Please wait a few minutes.', keyGenerator: (req) => String(requireUser(req).id) });

const handOverLimit = createRateLimiter({ keyPrefix: 'ratelimit:employee-360-hand-over', max: 60, windowSeconds: 600, message: 'Too many changes at once. Please wait a few minutes.', keyGenerator: (req) => String(requireUser(req).id) });

const exportLimit = createRateLimiter({ keyPrefix: 'ratelimit:employees-export', max: 10, windowSeconds: 600, message: 'Too many exports. Please wait a few minutes.', keyGenerator: (req) => String(requireUser(req).id) });

employee360Router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await employees(req.query, requireUser(req)));
});

employee360Router.get('/export', exportLimit, async (req: Request, res: Response) => {
    await exportEmployees(res, req.query, requireUser(req));
});

employee360Router.get('/me', async (req: Request, res: Response) => {
    const viewer = requireUser(req);
    sendSuccess(res, await employee360(viewer.username, viewer));
});

employee360Router.get('/people/:username', async (req: Request, res: Response) => {
    sendSuccess(res, await employee360(String(req.params.username), requireUser(req)));
});

employee360Router.post('/people/:username/remind', remindLimit, async (req: Request, res: Response) => {
    sendSuccess(res, await remindEmployee(String(req.params.username), req.body, requireUser(req)));
});

/** Whose work it is: the viewer's own under /me, else that of who is named. */
const whose = (req: Request): string => (req.params.username ? String(req.params.username) : requireUser(req).username);

for (const base of ['/me', '/people/:username']) {
    employee360Router.get(`${base}/away`, async (req: Request, res: Response) => {
        sendSuccess(res, await whileAwayCard(whose(req), req.query, requireUser(req)));
    });
    employee360Router.post(`${base}/hand-over`, handOverLimit, async (req: Request, res: Response) => {
        sendSuccess(res, await handOverWork(whose(req), req.body, requireUser(req)));
    });
    employee360Router.post(`${base}/hand-over/undo`, handOverLimit, async (req: Request, res: Response) => {
        sendSuccess(res, await undoHandOver(whose(req), req.body, requireUser(req)));
    });
}
