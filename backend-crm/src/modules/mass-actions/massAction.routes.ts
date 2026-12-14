import { Router, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { massActionService } from './massAction.service.js';

/**
 * /api/admin/mass-actions (Data admin area only) — Admin › Data › Mass Update (DAT-03, Jira CRM-221)
 *   GET  /fields?module=     → { module, ownerLabel: string | null (null = no owner, e.g. products), fields: MassFieldDto[] }
 *                              MassFieldDto = { key, label, fieldType, isCustom, isRequired, dropdownCategoryKey }
 *   POST /preview            { module, criteria } → { total, max: 10000, sample: { id, label, code, owner }[] } (first 10 by id)
 *   POST /                   { module, criteria, action: transfer|update|delete, assignTo?, fieldKey?, value?, confirmCount? }
 *                            → 202 MassActionDto (queued). Also needs the module's Edit (transfer / update) or Delete
 *                            permission. 400 VALIDATION_ERROR (criteria / assignTo / fieldKey / value), ASSIGNEE_NOT_ALLOWED,
 *                            MASS_ACTION_NOTHING, MASS_ACTION_TOO_MANY, MASS_ACTION_CONFIRM; 409 MASS_ACTION_RUNNING
 *   GET  /                   ?limit (≤ 50, default 20) → { data: MassActionDto[] } newest first, `details` = []
 *   GET  /:id                → MassActionDto with `details` (poll while queued / running)
 *   POST /:id/cancel         → MassActionDto (queued → cancelled; running → cancelRequested, stops after its chunk);
 *                              409 MASS_ACTION_FINISHED when it has ended
 *   POST /:id/undo           → 202 MassActionDto of the undo run (CRM-469), any run (Data area): see bulkUpdate.routes.ts
 *   The history and GET / cancel also cover leaver record transfers started from Admin › Users (SEC-11; module
 *   'leaver', subjectUserId = the leaver, details with their `module`): leaver.service.ts.
 */
const router = Router();

router.use(authenticate, requireAdminArea('data'));

router.get('/fields', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.fields(req.query));
});

router.post('/preview', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.preview(req.body, requireUser(req)));
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.list(req.query));
});

router.post('/', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.start(req.body, requireUser(req)), 'Mass update started', StatusCodes.ACCEPTED);
});

router.get('/:id', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.get(req.params, requireUser(req)));
});

router.post('/:id/cancel', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.cancel(req.params, requireUser(req)), 'Mass update cancelled');
});

router.post('/:id/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await massActionService.startUndo(req.params, requireUser(req), { admin: true }), 'Undo started', StatusCodes.ACCEPTED);
});

export default router;
