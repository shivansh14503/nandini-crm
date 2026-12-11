import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { discountPolicyService } from './discountPolicy.service.js';

/**
 * /api/discount-policy (any signed-in user; SAL-03, Jira CRM-424). The policy itself is the company setting
 * `sales.discountPolicy` (/api/admin/settings, Sales setup area).
 *   GET /mine → { enabled, action, modules, lineDiscountPercent, lumpSumPercent, belowMsp }: the reader's own limits
 *
 * /api/admin/discount-policy (Sales setup admin area):
 *   GET /options → { roles: [{ id, name }], approvalsEnabled }: what Admin › Sales setup › Discount policy picks from
 */
export const discountPolicyRouter = Router();
discountPolicyRouter.use(authenticate);

discountPolicyRouter.get('/mine', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await discountPolicyService.mine(requireUser(req)));
});

export const discountPolicyAdminRouter = Router();
discountPolicyAdminRouter.use(authenticate);
discountPolicyAdminRouter.use(requireAdminArea('sales'));

discountPolicyAdminRouter.get('/options', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await discountPolicyService.options());
});
