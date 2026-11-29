import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { quotationController } from './quotation.controller.js';
import { quotationListQueries } from './quotation.listQuery.js';

/**
 * /api/quotations
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status&quoteStage&opportunityId&organizationId
 *                         &contactId&productId&assignedTo&mine&createdWithinDays&withLineItems
 *                         (lean rows without lineItems unless withLineItems=true)
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + card counts (quotation.listQuery.ts on
 *                         shared/listQuery/listEngine.ts; sumBy takes a form field or a builtin.* total)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen template;
 *                         30 renders/min/user; Content-Disposition carries `<code>_<customer>.pdf`)
 *   POST   /             (totals verified against line items; advances the linked opportunity's stage)
 *   PUT    /:id          (partial; PATCH is an alias; line items replaced only when sent)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Before registerCrudRoutes so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'quotations', quotationListQueries);
// Before registerCrudRoutes so `/:id` doesn't swallow `/:id/pdf`.
registerRecordPdfRoute(router, 'QUOTATION');
registerCrudRoutes(router, quotationController, 'quotations');

export default router;
