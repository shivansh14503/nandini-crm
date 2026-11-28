import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendPaginated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { idParamSchema } from '../../validators/common.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { MAX_EXPORT_ROWS } from '../shared/listQuery/listQuery.js';
import { documentListQueries } from './document.listQuery.js';
import { documentService } from './document.service.js';

const filesBodySchema = z.object({ ids: z.array(z.string().min(1).max(64)).max(MAX_EXPORT_ROWS) });

/**
 * /api/documents   (read-only: documents are written by the opportunity form's Documentation section)
 *   GET    /       ?page&limit&search&sortBy&sortOrder&opportunityId&organizationId&contactId&assignedTo&mine&createdWithinDays
 *   POST   /query  { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary { criteria, pill, groupBy, sumBy } → pill counts (document.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export { …query body, ids? } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids    query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   POST   /files  { ids } → [{ id, documentFile }] of the visible ones, for "Download Selected Files" (View permission)
 *   GET    /:id
 * The list endpoints run over the document joined to its opportunity (live flag, owner, access) and file.
 */
const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
    sendPaginated(res, await documentService.list(req.query, requireUser(req)));
});

// Server-side list (performance point 1, CRM-152): POST because the Filter dialog criteria are a JSON object.
registerListQueryRoutes(router, 'documents', documentListQueries);

router.post('/files', requirePermission('documents', 'view'), validateRequest({ body: filesBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await documentService.filesByIds((req.body as z.infer<typeof filesBodySchema>).ids, requireUser(req)));
});

router.get('/:id', validateRequest({ params: idParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await documentService.getById(String(req.params.id), requireUser(req)));
});

export default router;
