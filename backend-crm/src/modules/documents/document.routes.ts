import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { createCrudController, registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { MAX_EXPORT_ROWS } from '../shared/listQuery/listQuery.js';
import { documentListQueries } from './document.listQuery.js';
import { documentService } from './document.service.js';

const filesBodySchema = z.object({ ids: z.array(z.string().min(1).max(64)).max(MAX_EXPORT_ROWS) });

/**
 * /api/documents   (also written by the opportunity form's Documentation section)
 *   GET    /       ?page&limit&search&sortBy&sortOrder&opportunityId&organizationId&contactId&assignedTo&mine&createdWithinDays
 *   POST   /query  { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary { criteria, pill, groupBy, sumBy } → pill counts (document.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export { …query body, ids? } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids    query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   POST   /files  { ids } → [{ id, documentFile }] of the visible ones, for "Download Selected Files" (View permission)
 *   GET    /:id
 *   POST   /       { opportunityId, documentNo?, documentDate?, documentFile } → 201 (CRM-693). 409 DUPLICATE_RECORD with the
 *                  document the opportunity already has · 400 by the opportunity form's rules · 409 APPROVAL_PENDING
 *   PUT    /:id    { documentNo?, documentDate?, documentFile? } (PATCH alias)
 *   DELETE /:id    Add Document turns No on its opportunity (400 while a Field Rule keeps it Yes, e.g. at Sales Stage PO)
 *   POST   /bulk-delete { ids } → { deleted, ids, notFound, skipped: [{ id, reason }] } (Delete and Bulk action)
 * documentFile: a file uploaded with POST /api/record-files for the "opportunities" module.
 * The list endpoints run over the document joined to its opportunity (live flag, owner, access) and file.
 */
const router = Router();
router.use(authenticate);

// Server-side list (performance point 1, CRM-152): POST because the Filter dialog criteria are a JSON object.
registerListQueryRoutes(router, 'documents', documentListQueries);

router.post('/files', requirePermission('documents', 'view'), validateRequest({ body: filesBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await documentService.filesByIds((req.body as z.infer<typeof filesBodySchema>).ids, requireUser(req)));
});

registerCrudRoutes(router, createCrudController(documentService, { singular: 'Document', plural: 'documents' }), 'documents');

export default router;
