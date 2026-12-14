import { Router, type Request, type Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { importHistoryService } from './importHistory.service.js';
import { getImportUndoPlan } from './importUndo.plan.js';
import { importUndoService } from './importUndo.runner.js';

/**
 * /api/import/runs (any signed-in user; mounted by import.routes.ts after `authenticate`) — the importer's own imports
 * and "Undo this import" for them (Jira CRM-475), without the Data admin area. The same plan, runner, refusals and
 * per-record checks as Admin › Data › Import history (/api/admin/imports, importHistory.routes.ts); only the user who
 * ran an import sees it here (anyone else, and user imports: 404 IMPORT_NOT_FOUND). Nothing is cached (`no-store`).
 *   GET  /                 ?entity=&cursor=&limit= (≤ 50, default 20) → { items: ImportRunDto[], nextCursor } newest first
 *   GET  /:id              → ImportRunDetailsDto
 *   GET  /:id/undo         → ImportUndoPlanDto
 *   POST /:id/undo         { deleteChanged? } → 202 { undoStatus: 'queued' }
 *   POST /:id/undo/cancel  → { undoStatus, cancelRequested? }
 * Besides being the importer, an undo needs module Delete when the import created records and Edit on every module
 * whose records it updated (403), and each record is deleted / put back only when the importer may do that to it.
 */
const router = Router();
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await importHistoryService.listOwn(req.query, requireUser(req)));
});

router.get('/:id', async (req: Request, res: Response) => {
    sendSuccess(res, await importHistoryService.getOwn(req.params, requireUser(req)));
});

router.get('/:id/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await getImportUndoPlan(req.params, requireUser(req), undefined, undefined, { own: true }));
});

router.post('/:id/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await importUndoService.start(req.params, req.body, requireUser(req), { own: true }), undefined, 202);
});

router.post('/:id/undo/cancel', async (req: Request, res: Response) => {
    sendSuccess(res, await importUndoService.cancel(req.params, requireUser(req), { own: true }));
});

export default router;
