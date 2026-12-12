import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { opportunityController } from './opportunity.controller.js';
import { opportunityListQueries } from './opportunity.listQuery.js';
import { loadQuoteReadiness } from './opportunity.quoteReadiness.js';
import { requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { idParamSchema } from '../../validators/common.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';

/**
 * /api/opportunities
 *   GET    /             ?page&limit&search&sortBy&sortOrder&salesStage&excludeSalesStage&organizationId&contactId
 *                         &productId&assignedTo&mine&minGrandTotal&nextFollowupDate&createdWithinDays&withLineItems
 *                         (lean rows without lineItems unless withLineItems=true; lineItemProducts instead)
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page of the list
 *                         (rows carry quoteCreated / quoteSent; sortBy `subtotal` = Actual (Before Tax))
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + card counts (sumBy: a form field or a
 *                         `builtin.*` total; opportunity.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export       list body + optional { ids } → { data, total, truncated }   (Export permission)
 *   POST   /ids          list body → { ids, total, truncated }   ("Select all matching")
 *                         Pills: open | followup_today | high_value | my_deals.
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Opportunity template;
 *                         30 renders/min/user; CRM-442)
 *   GET    /:id/quote-readiness  { ready, missing[] }: what the opportunity still needs before Create Quote (address,
 *                         a line item, required fields; opportunity.quoteReadiness.ts, CRM-279)
 *   POST   /             (line-item totals are computed server-side)
 *   PUT    /:id          (partial; PATCH is an alias; line items replaced only when sent)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 * Save side effect (Calendar Phase 2 P2-4, switch `followUpActivities`): every write keeps the opportunity's follow-up
 * activity in line in the same transaction (create / re-align / complete with the recorded response / cancel at
 * Closed Won / Lost or on delete). See activities/activity.followUp.ts.
 */
const router = Router();
router.use(authenticate);
// Before the CRUD routes, so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'opportunities', opportunityListQueries);
router.get('/:id/quote-readiness', requirePermission('opportunities', 'view'), validateRequest({ params: idParamSchema }), async (req, res) => {
    sendSuccess(res, await loadQuoteReadiness(String(req.params.id), requireUser(req)));
});
registerRecordPdfRoute(router, 'OPPORTUNITY');
registerCrudRoutes(router, opportunityController, 'opportunities');

export default router;
