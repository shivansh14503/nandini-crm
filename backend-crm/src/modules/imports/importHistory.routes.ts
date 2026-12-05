import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { importHistoryService } from './importHistory.service.js';
import { getImportUndoPlan } from './importUndo.plan.js';
import { importUndoService } from './importUndo.runner.js';

/**
 * /api/admin/imports (Data admin area only) — Admin › Data › Import history (DAT-04 PR A, Jira CRM-261;
 * docs/api-plan.md "Import history"). Every bulk import of the import wizard (one `ImportRun` each, id = import id =
 * the audit requestId of its entries), plus Admin › Users › Bulk add imports (`entity: 'users'`, SEC-11b), which are
 * listed and opened only for admins who also hold the Users area (read-only: never undone). Nothing is cached (`no-store`).
 *   GET /     ?entity=&requestedBy=&status=&cursor=&limit= (≤ 50, default 20) → { items: ImportRunDto[], nextCursor }
 *             newest first. 403 for `entity=users` without the Users area; 400 VALIDATION_ERROR for an unknown
 *             entity / status or a bad cursor
 *   GET /:id  → ImportRunDetailsDto (options, mapping snapshot, the first 500 failed / skipped rows, undo state);
 *             404 IMPORT_NOT_FOUND
 * "Undo this import" (PR D; importUndo.plan.ts / importUndo.runner.ts). Besides the Data area, an undo needs module
 * Delete when the import created records and Edit on every module whose records it updated (403 otherwise):
 *   GET  /:id/undo         → ImportUndoPlanDto (counts, samples, what is never undone)
 *   POST /:id/undo         { deleteChanged? } → 202 { undoStatus: 'queued' } (a stale undo: resumed, its status)
 *   POST /:id/undo/cancel  → { undoStatus: 'partly_undone' } (not started) | { undoStatus: 'running', cancelRequested }
 * Refusals (409 unless noted): IMPORT_NOT_FOUND (404), IMPORT_STILL_RUNNING, IMPORT_UNDO_RUNNING, IMPORT_ALREADY_UNDONE,
 * IMPORT_UNDO_EXPIRED (30 days after the import finished), IMPORT_UNDO_NOTHING, IMPORT_UNDO_NOT_SUPPORTED (user
 * imports), IMPORT_UNDO_NOT_RUNNING (cancel of no undo); 400 VALIDATION_ERROR for an unknown body field.
 */
const router = Router();
router.use(authenticate);
router.use(requireAdminArea('data'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await importHistoryService.list(req.query, requireUser(req)));
});

router.get('/:id', async (req: Request, res: Response) => {
    sendSuccess(res, await importHistoryService.get(req.params, requireUser(req)));
});

router.get('/:id/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await getImportUndoPlan(req.params, requireUser(req)));
});

router.post('/:id/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await importUndoService.start(req.params, req.body, requireUser(req)), undefined, 202);
});

router.post('/:id/undo/cancel', async (req: Request, res: Response) => {
    sendSuccess(res, await importUndoService.cancel(req.params, requireUser(req)));
});

export default router;
