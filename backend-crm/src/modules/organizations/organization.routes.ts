import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { organizationController } from './organization.controller.js';
import { organizationListQueries } from './organization.listQuery.js';
import { bulkStatusSchema } from './organization.validator.js';

/**
 * /api/organizations
 *   GET    /             ?page&limit&search&sortBy&sortOrder&accountStatus&customerType&natureOfBusiness
 *                         &assignedTo&parentOrganizationId&mine&recent&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, card } → one page
 *                         (pill: recent | my | distributor | enduser; organization.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + scorecard card counts
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /check-unique ?organizationName&gstNumber&excludeId  → { exists, field?, accountCode?, message? }
 *   GET    /:id          (also records a "recently viewed" entry for the caller)
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Organization template;
 *                         30 renders/min/user; CRM-442)
 *   POST   /
 *   PUT    /:id          (partial; PATCH is an alias)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 *   PATCH  /bulk-status  { ids, status: 'Active' | 'Inactive', inactivityReason? }  (Edit and Bulk action, CRM-490)
 */
const router = Router();
router.use(authenticate);

// Registered before the CRUD routes so `/check-unique` isn't captured by `GET /:id` and `/bulk-status` by `PATCH /:id`.
router.get('/check-unique', organizationController.checkUnique);
router.patch('/bulk-status', requirePermission('organizations', 'edit'), requirePermission('organizations', 'bulk'), validateRequest({ body: bulkStatusSchema }), organizationController.updateStatusBulk);
// Server-side list (performance point 1, CRM-152): POST because the Filter dialog criteria are a JSON object.
registerListQueryRoutes(router, 'organizations', organizationListQueries);
registerRecordPdfRoute(router, 'ORGANIZATION');
registerCrudRoutes(router, organizationController, 'organizations');

export default router;
