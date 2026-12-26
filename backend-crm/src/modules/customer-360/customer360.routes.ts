import { Router, type Request, type Response } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { remindOwner } from './customer360.remind.js';
import { customer360, customerTimeline } from './customer360.service.js';

/**
 * /api/customer-360 (epic CRM-716): the 360 tab of an organization. Everybody who may open the organization may open it (404 when
 * it is gone, 403 else); each part holds the records their role opens, and is null for a module it doesn't open.
 *   GET  /:organizationId           → Customer360Dto: the numbers, what is pending on both sides, contracts, serials, people
 *   GET  /:organizationId/timeline?kind=talk|email|ticket|deal|project&offset=&limit=  → Timeline360Dto: what happened, the
 *                          latest first (12 at a time by default, at most 100), with how many there are of each kind
 *   POST /:organizationId/remind    { module, id } → { remindedAt }: a notification to whoever has to do one of the things we
 *                          owe; at most one in two hours, then `remindedAt` is that of the last (60 / 10 min per person)
 */
export const customer360Router = Router();
customer360Router.use(authenticate, requirePermission('organizations', 'view'));
customer360Router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

const remindLimit = createRateLimiter({ keyPrefix: 'ratelimit:customer-360-remind', max: 60, windowSeconds: 600, message: 'Too many reminders. Please wait a few minutes.', keyGenerator: (req) => String(requireUser(req).id) });

customer360Router.get('/:organizationId', async (req: Request, res: Response) => {
    sendSuccess(res, await customer360(String(req.params.organizationId), requireUser(req)));
});

customer360Router.get('/:organizationId/timeline', async (req: Request, res: Response) => {
    sendSuccess(res, await customerTimeline(String(req.params.organizationId), req.query, requireUser(req)));
});

customer360Router.post('/:organizationId/remind', remindLimit, async (req: Request, res: Response) => {
    sendSuccess(res, await remindOwner(String(req.params.organizationId), req.body, requireUser(req)));
});
