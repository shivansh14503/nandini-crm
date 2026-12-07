import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { webFormService } from './webForm.service.js';
import { idParamSchema, submissionListQuerySchema } from './webForm.validator.js';

/**
 * /api/admin/web-forms (Channels admin area) — Admin › Web Forms (SAL-05, Jira CRM-287). Nothing cached.
 *   GET    /meta                    → { fields: [{ key, label, type, custom }], defaultSuccessMessage }
 *   GET    /                        → the forms (name order), each with recentSubmissions (30 days) and lastSubmittedAt
 *   POST   /                        { name, title, intro?, fields: [{ key, required }], submitLabel, successMessage?,
 *                                     leadSource, owner, consentText?, sendThankYou, isActive } → 201 the form
 *   PUT    /:id                     the same body → the form
 *   DELETE /:id                     → its page stops answering; its submissions stay in the log
 *   GET    /submissions?formId=&outcome=&page=&pageSize= → { items, total, page, pageSize }, newest first
 *   POST   /submissions/:id/retry   → the submission (only a failed one: 409 otherwise)
 */
const router = Router();
router.use(authenticate, requireAdminArea('channels'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/meta', async (_req: Request, res: Response) => {
    sendSuccess(res, await webFormService.editorMeta());
});

router.get('/submissions', async (req: Request, res: Response) => {
    sendSuccess(res, await webFormService.submissions(submissionListQuerySchema.parse(req.query)));
});

router.post('/submissions/:id/retry', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    sendSuccess(res, await webFormService.retry(id, requireUser(req)));
});

router.get('/', async (_req: Request, res: Response) => {
    sendSuccess(res, await webFormService.list());
});

router.post('/', async (req: Request, res: Response) => {
    sendSuccess(res, await webFormService.create(req.body, requireUser(req)), 'Form created', 201);
});

router.put('/:id', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    sendSuccess(res, await webFormService.update(id, req.body, requireUser(req)), 'Form saved');
});

router.delete('/:id', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    await webFormService.remove(id, requireUser(req));
    sendSuccess(res, null, 'Form deleted');
});

export default router;
