import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { searchService } from './search.service.js';
import { globalSearchCatalog } from './search.settings.js';

/**
 * /api/search?q=…[&limit=5][&category=leads&page=2][&totals=true][&ids=true] → `GlobalSearchResponse` (every module
 * switched on in Admin › Global Search), the shape of frontend-crm/src/services/globalSearch.service.ts. Without `limit`
 * each module returns its own number of suggestions. Every signed-in user searches every record (no row-level access
 * filter), except modules their role can't view (Admin › Roles), which come back empty and are left out of `modules`.
 */
const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await searchService.search(req.query, requireUser(req)));
});

/** GET /api/search/settings → `GlobalSearchSummary`: the modules and fields the search box searches for the user. */
router.get('/settings', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await searchService.summary(requireUser(req)));
});

/** POST /api/search/records { module, ids } → the list rows of matched records (the results page's tables). */
router.post('/records', async (req: Request, res: Response) => {
    sendSuccess(res, await searchService.records(req.body, requireUser(req)));
});

export default router;

/**
 * /api/admin/global-search (Customization admin area; Jira CRM-574). The settings themselves are the company setting
 * `customization.globalSearch` (/api/admin/settings).
 *   GET /catalog → `GlobalSearchCatalog`: each module's searchable built-in fields (Form Builder labels), its custom
 *   fields search can match, its built-in title / subtitle, and the limits
 */
export const globalSearchAdminRouter = Router();
globalSearchAdminRouter.use(authenticate);
globalSearchAdminRouter.use(requireAdminArea('customization'));

globalSearchAdminRouter.get('/catalog', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await globalSearchCatalog());
});
