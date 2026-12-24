import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { discountPolicyService } from './discountPolicy.service.js';

/**
 * /api/discount-policy (any signed-in user; Jira CRM-696). The policy itself is the company setting
 * `sales.discountPolicy` (/api/admin/settings, Sales setup area).
 *   GET / → { enabled, defaultPercent, checkProducts, checkCombined, countCommission, countLumpSum }: the policy as it
 *           works now (`enabled` is false while approvals are off or no process asks for it), for the limit and benefit
 *           on the opportunity form
 *
 * /api/admin/discount-policy (Sales setup admin area):
 *   GET /status → { approvalsEnabled, asked }: whether approvals are on and an active process asks for the policy
 */
export const discountPolicyRouter = Router();
discountPolicyRouter.use(authenticate);

discountPolicyRouter.get('/', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await discountPolicyService.current());
});

export const discountPolicyAdminRouter = Router();
discountPolicyAdminRouter.use(authenticate);
discountPolicyAdminRouter.use(requireAdminArea('sales'));

discountPolicyAdminRouter.get('/status', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await discountPolicyService.status());
});
