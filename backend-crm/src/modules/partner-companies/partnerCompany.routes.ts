import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { partnerCompanyController } from './partnerCompany.controller.js';
import { partnerCompanyListQueries } from './partnerCompany.listQuery.js';

/**
 * /api/partner-companies
 *   GET    /             ?page&limit&search&sortBy&sortOrder&natureOfPartner&assignedTo&mine&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page
 *                         (pill: all | mine | recently_added; partnerCompany.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → tab counts + scorecard card counts
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /:id
 *   POST   /
 *   PUT    /:id          (partial; PATCH is an alias)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Before the CRUD routes, so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'partnerCompanies', partnerCompanyListQueries);
registerCrudRoutes(router, partnerCompanyController, 'partnerCompanies');

export default router;
