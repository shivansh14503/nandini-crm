import { Router, type Request, type Response } from 'express';
import { authenticate, forbidWhileImpersonating } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { customerEmailService } from './customerEmail.service.js';
import { customerEmailTemplateService } from './customerEmailTemplate.service.js';

/**
 * Customer emails (admin plan COM-01, Jira CRM-339; docs/api-plan.md §2.24). Any signed-in user.
 *
 * /api/email-templates   (the Email Templates page and the compose dialog's picker)
 *   GET    /?module=                    → EmailTemplateDto[]: own + shared (module: that module's and the general ones)
 *   GET    /merge-fields/:module        → MergeCatalog (module: general | leads | opportunities | quotations | contacts | tickets)
 *   GET    /:id                         → EmailTemplateDto (404 when it isn't the caller's and isn't shared)
 *   POST   /                            { name, module, folder?, subject, body, shared? } → 201 EmailTemplateDto
 *   PUT    /:id                         same body → EmailTemplateDto (403 when the caller may not change it)
 *   DELETE /:id
 *
 * /api/record-emails/:module/:recordId   (module: leads | opportunities | quotations | contacts | tickets; 404 / 403 like
 *                                         opening the record)
 *   GET    /                            → RecordEmailDto[] newest first
 *   POST   /draft                       { templateId? } → EmailDraftDto
 *   POST   /send                        { to[], cc[], subject, body, templateId?, attachPdf?, files[] } → 201 RecordEmailDto
 *                                       (503 MAIL_DISABLED while outgoing email is off; 30 sends / 10 min per user)
 */

export const emailTemplatesRouter = Router();
emailTemplatesRouter.use(authenticate);

emailTemplatesRouter.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await customerEmailTemplateService.list(req.query, requireUser(req)));
});

emailTemplatesRouter.get('/merge-fields/:module', async (req: Request, res: Response) => {
    sendSuccess(res, await customerEmailTemplateService.mergeFields(req.params));
});

emailTemplatesRouter.get('/:id', async (req: Request, res: Response) => {
    sendSuccess(res, await customerEmailTemplateService.get(String(req.params.id), requireUser(req)));
});

emailTemplatesRouter.post('/', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendCreated(res, await customerEmailTemplateService.create(req.body, requireUser(req)), 'Template saved');
});

emailTemplatesRouter.put('/:id', forbidWhileImpersonating, async (req: Request, res: Response) => {
    sendSuccess(res, await customerEmailTemplateService.update(String(req.params.id), req.body, requireUser(req)), 'Template saved');
});

emailTemplatesRouter.delete('/:id', forbidWhileImpersonating, async (req: Request, res: Response) => {
    await customerEmailTemplateService.remove(String(req.params.id), requireUser(req));
    sendSuccess(res, null, 'Template deleted');
});

export const recordEmailsRouter = Router();
recordEmailsRouter.use(authenticate);

const sendLimit = createRateLimiter({ windowSeconds: 600, max: 30, keyPrefix: 'ratelimit:record-email', keyGenerator: (req) => req.user?.username ?? req.ip ?? 'unknown' });

recordEmailsRouter.get('/:module/:recordId', async (req: Request, res: Response) => {
    sendSuccess(res, await customerEmailService.list(req.params, requireUser(req)));
});

recordEmailsRouter.post('/:module/:recordId/draft', async (req: Request, res: Response) => {
    sendSuccess(res, await customerEmailService.draft(req.params, req.body, requireUser(req)));
});

recordEmailsRouter.post('/:module/:recordId/send', forbidWhileImpersonating, sendLimit, async (req: Request, res: Response) => {
    const { email, message } = await customerEmailService.send(req.params, req.body, requireUser(req));
    sendCreated(res, email, message);
});
