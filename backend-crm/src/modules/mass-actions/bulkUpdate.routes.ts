import { Router, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { massActionService } from './massAction.service.js';

/**
 * /api/mass-actions (any signed-in user; the module's Edit and Bulk action rights, CRM-490, are checked in the service) — a list's Bulk action ›
 * Bulk update (Jira CRM-467), on the Mass Update engine (DAT-03): same runner, queue, resume, audit and per-record
 * results, started from the list's selection instead of a filter.
 *   GET  /bulk-update/fields?module= → { module, enabled, fields: BulkFieldDto[] } in form order; BulkFieldDto =
 *                              MassFieldDto + { sectionKey, sectionLabel, hidden } (fieldType 'user' = the owner field).
 *                              Needs Edit on the module or the Customization admin area (Form Builder › Bulk Actions).
 *   POST /bulk-update          { module, ids: string[] (1..10000), values: { [fieldKey]: value | null } } → 202 MassActionDto
 *                              (source 'list'). 403 no Edit or Bulk action right / Bulk update switched off for the form; 400
 *                              VALIDATION_ERROR on `values.<key>` (not offered, bad value, required cleared), ASSIGNEE_NOT_ALLOWED;
 *                              409 MASS_ACTION_RUNNING (the user's previous bulk update is still going).
 *   GET  /:id                  → MassActionDto with `details` (each failed record's reason, and a duplicate rule's
 *                              `matches`); the requester's own runs (a Data admin: any), else 404
 *   POST /:id/cancel           → MassActionDto; 409 MASS_ACTION_FINISHED
 *   POST /:id/undo             → 202 MassActionDto of the undo run (CRM-469: action 'undo', undoOfId = :id): puts back
 *                              every record the run changed (fields changed again since are left alone); 400
 *                              MASS_ACTION_NOT_UNDOABLE / MASS_ACTION_NOTHING, 409 MASS_ACTION_UNDONE / MASS_ACTION_RUNNING
 */
const router = Router();

router.use(authenticate);

router.get('/bulk-update/fields', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.bulkFields(req.query, requireUser(req)));
});

router.post('/bulk-update', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.startBulkUpdate(req.body, requireUser(req)), 'Bulk update started', StatusCodes.ACCEPTED);
});

router.get('/:id', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.getOwn(req.params, requireUser(req)));
});

router.post('/:id/cancel', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.cancelOwn(req.params, requireUser(req)), 'Bulk update cancelled');
});

router.post('/:id/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.startUndo(req.params, requireUser(req)), 'Undo started', StatusCodes.ACCEPTED);
});

export default router;
