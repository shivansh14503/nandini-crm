import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { sendPaginated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { productOpportunities } from './related.productOpportunities.js';
import { relatedService } from './related.service.js';

/**
 * /api/related (a record drawer's Related tab, CRM-153; related.service.ts)
 *   GET /:entityType/:id          ?modules (csv)&rows (0–100, default 20) → { entityType, id, modules: { [module]:
 *                                   { allowed, count, rows } } } — every related module of the record the drawer lists
 *   GET /:entityType/:id/:module  ?page&limit&search&sortBy&sortOrder → one page of that module's related records
 *   GET /organization/:id/product-opportunities  ?productId&productName&page&limit (default 25) → RecordsDto: the
 *                                   organization's opportunities, at any stage, with a line of that product, newest first,
 *                                   as the dashboard's records panel lists them (CRM-764)
 * entityType: organization | contact | lead | opportunity | sub-opportunity | product | quotation | ticket | contract | referral
 * module: contacts | opportunities | sub_opportunities | quotations | leads | organizations | member_organizations |
 * customers | products | tickets | contracts (member_organizations: an organization's members, the organizations whose
 * Member Of is that one; customers: the organizations its converted leads named it Partner Company (an organization) or
 * Referred By (a referral) for, CRM-659;
 * sub_opportunities: an opportunity's sub-opportunities, CRM-621; a sub-opportunity lists its own organization, contact
 * and products, and its parent opportunity's quotations, contracts and leads, CRM-660)
 * The record must exist and be visible to the caller (its module's View scope), else 404. Each related module counts
 * only the records the caller may view there; a module the role can't view is `allowed: false` with count 0.
 */
const router = Router();
router.use(authenticate);

router.get('/:entityType/:id', async (req: Request, res: Response) => {
    sendSuccess(res, await relatedService.summary(req.params, req.query, requireUser(req)));
});
router.get('/organization/:id/product-opportunities', async (req: Request, res: Response) => {
    sendSuccess(res, await productOpportunities(req.params.id, req.query, requireUser(req)));
});
router.get('/:entityType/:id/:module', async (req: Request, res: Response) => {
    sendPaginated(res, await relatedService.page(req.params, req.query, requireUser(req)));
});

export default router;
