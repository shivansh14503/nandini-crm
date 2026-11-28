import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { ticketController } from './ticket.controller.js';
import { ticketListQueries } from './ticket.listQuery.js';

/**
 * /api/tickets
 *   GET    /             ?page&limit&search&sortBy&sortOrder&ticketStatus&excludeStatus&ticketPriority&supportType
 *                         &supportMode&organizationId&contactId&assignedTo&mine&overdue&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → tab counts + card counts (ticket.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /:id
 *   POST   /             (Nature of Call must exist in the master)
 *   PUT    /:id          (partial; PATCH is an alias)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Before the CRUD routes, so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'tickets', ticketListQueries);
registerCrudRoutes(router, ticketController, 'tickets');

export default router;
