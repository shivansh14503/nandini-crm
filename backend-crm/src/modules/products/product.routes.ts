import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { productController } from './product.controller.js';
import { productListQueries } from './product.listQuery.js';

/**
 * /api/products
 *   GET    /             ?page&limit&search&sortBy&sortOrder&productCategory&type&status&usage&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page (rows carry `usage`)
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + card counts (product.listQuery.ts on
 *                         shared/listQuery/listEngine.ts; pills: status:<v> / type:<v> per active option, recently_added)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /manufacturers ?search&limit → { name, products }[] (manufacturers of live products, A to Z)
 *   GET    /:id
 *   POST   /
 *   PUT    /:id          (partial; PATCH is an alias). Changing `status` is Admin only (403); Inactive needs
 *                         `inactivityReason` (400); inactiveSince / inactivatedBy are set by the server
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Before the CRUD routes, so /:id doesn't capture them.
registerListQueryRoutes(router, 'products', productListQueries);
router.get('/manufacturers', productController.manufacturers);
registerCrudRoutes(router, productController, 'products');

export default router;
