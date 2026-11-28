import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { referralController } from './referral.controller.js';
import { referralListQueries } from './referral.listQuery.js';

/**
 * /api/referrals (the Referrals module; active ones are offered as Referred By on leads and opportunities)
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status&assignedTo&mine&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page
 *                         (pill: all | active | inactive | my_referrals; referral.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + scorecard card counts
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
registerListQueryRoutes(router, 'referrals', referralListQueries);
registerCrudRoutes(router, referralController, 'referrals');

export default router;
