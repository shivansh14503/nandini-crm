import { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { contactController } from './contact.controller.js';
import { contactListQueries } from './contact.listQuery.js';

/**
 * /api/contacts
 *   GET    /             ?page&limit&search&sortBy&sortOrder&organizationId&assignedTo&isPrimaryContact&mine&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page; rows carry `location`
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + card counts (contact.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Contact template;
 *                         30 renders/min/user; CRM-442)
 *   POST   /
 *   PUT    /:id          (partial; PATCH is an alias)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Before the CRUD routes, so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'contacts', contactListQueries);
registerRecordPdfRoute(router, 'CONTACT');
registerCrudRoutes(router, contactController, 'contacts');

export default router;
