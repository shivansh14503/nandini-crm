import { Router, type Request, type Response } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { devProjectController } from './devProject.controller.js';
import { devProjectListQueries } from './devProject.listQuery.js';
import { devProjectService } from './devProject.service.js';

/**
 * /api/development-projects   (Support › Development Projects, Jira CRM-306)
 *   GET    /developers   → { developers: [{ username, fullName }], everyone }   (the Developer picker)
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status&excludeStatus&organizationId&contactId&assignedTo
 *                         &mine&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + status counts
 *   POST   /export, /ids, /count, /rows   (shared/listQuery/listEngine.ts)
 *   GET    /:id
 *   POST   /             project with requirements [{ text }] and file ids per file field
 *   PUT    /:id          (partial; PATCH is an alias). Requirements [{ id?, text }] replace the list; files likewise.
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);

router.get('/developers', requirePermission('development-projects', 'view'), async (_req: Request, res: Response) => {
    sendSuccess(res, await devProjectService.developers());
});

// Server-side list, before the CRUD routes so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'development-projects', devProjectListQueries);
registerCrudRoutes(router, devProjectController, 'development-projects');

export default router;
