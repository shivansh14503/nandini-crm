import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { importHistoryService } from './importHistory.service.js';

/**
 * /api/admin/imports (Data admin area only) — Admin › Data › Import history (DAT-04 PR A, Jira CRM-261;
 * docs/api-plan.md "Import history"). Every bulk import of the import wizard (one `ImportRun` each, id = import id =
 * the audit requestId of its entries), plus Admin › Users › Bulk add imports (`entity: 'users'`, SEC-11b), which are
 * listed and opened only for admins who also hold the Users area. Read-only. Nothing is cached (`no-store`).
 *   GET /     ?entity=&requestedBy=&status=&cursor=&limit= (≤ 50, default 20) → { items: ImportRunDto[], nextCursor }
 *             newest first. 403 for `entity=users` without the Users area; 400 VALIDATION_ERROR for an unknown
 *             entity / status or a bad cursor
 *   GET /:id  → ImportRunDetailsDto (options, mapping snapshot, the first 500 failed / skipped rows, undo state);
 *             404 IMPORT_NOT_FOUND
 * Planned (PR D, "Undo this import"): GET /:id/undo (plan), POST /:id/undo, POST /:id/undo/cancel, with the refusal
 * codes IMPORT_STILL_RUNNING, IMPORT_UNDO_RUNNING, IMPORT_ALREADY_UNDONE, IMPORT_UNDO_EXPIRED, IMPORT_UNDO_NOTHING,
 * IMPORT_UNDO_NOT_SUPPORTED.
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

export default router;
