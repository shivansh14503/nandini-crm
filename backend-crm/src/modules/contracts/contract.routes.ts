import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { contractController } from './contract.controller.js';
import { contractListQueries } from './contract.listQuery.js';

/**
 * /api/contracts
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status&excludeStatus&organizationId&contactId
 *                         &opportunityId&assignedTo&mine&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + card counts (contract.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Contract template;
 *                         30 renders/min/user; Content-Disposition carries `<number>_<organization>.pdf`; CRM-433)
 *   POST   /
 *   PUT    /:id          (partial; PATCH is an alias)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Server-side list (performance point 1, CRM-152), before the CRUD routes so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'contracts', contractListQueries);
registerRecordPdfRoute(router, 'CONTRACT');
registerCrudRoutes(router, contractController, 'contracts');

export default router;
