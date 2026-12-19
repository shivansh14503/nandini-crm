import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { workflowRulesService } from './workflow.rules.js';
import { workflowService } from './workflow.service.js';
import {
    builtInRuleUpdateSchema,
    ruleActiveSchema,
    ruleCreateSchema,
    ruleIdParamSchema,
    ruleModuleQuerySchema,
    ruleOrderSchema,
    ruleStampSchema,
    ruleUpdateSchema,
    runBodySchema,
    signingSecretQuerySchema,
    runListQuerySchema,
    testBodySchema,
} from './workflow.validator.js';

/**
 * /api/admin/workflows (Automation admin area) — Admin › Automation › Workflows (AUT-01, Jira CRM-341). Nothing cached.
 *   GET    /rules?module=          → the module's rules, in order
 *   POST   /rules                  { module, name, description?, isActive?, trigger, conditions, actions, runOnce?, dailyCap? }
 *   PUT    /rules/order            { module, ids }
 *   PUT    /rules/:id              { …the rule, updatedAt } (409 STALE_WRITE)
 *   PATCH  /rules/:id/active       { isActive, updatedAt }
 *   PUT    /rules/:id/built-in     { isActive, conditions, settings, updatedAt } → a built-in rule (CRM-642; 404 for a rule of the admin's own)
 *   POST   /rules/:id/reset        { updatedAt } → the built-in rule as shipped (on, no conditions, built-in settings)
 *   DELETE /rules/:id
 *   GET    /options?module=        → fields, settable fields, owner label, activity types, email templates, roles
 *   POST   /test                   { module, record (id or number), rule } → what the rule would do (nothing is written)
 *   GET    /runs?module=&ruleId=&outcome=&cursor=&limit= → the run log, newest first
 *   GET    /rules/:id/signing-secret?branch=&action=  → { secret } of a saved signed webhook action (CRM-635)
 *   POST   /rules/:id/copy         → the new rule (turned off, "Copy of …"; CRM-637)
 *   GET    /templates?module=      → ready-made rules to start from (drafts, not saved)
 *   POST   /run                    { module, ruleId, ids } → one record: what the run did; more: { queued } (409 WORKFLOW_RULE_OFF, WORKFLOW_QUEUE_FULL)
 *   GET    /rules/:id/matching     → { count, more } records that meet its conditions now (409 WORKFLOW_CONDITIONS_NOT_LISTABLE)
 *   POST   /rules/:id/run-existing → { queued, alreadyQueued }: the rule queued on those records
 */
export const workflowAdminRouter = Router();
workflowAdminRouter.use(authenticate);
workflowAdminRouter.use(requireAdminArea('automation'));
workflowAdminRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

workflowAdminRouter.get('/rules', async (req: Request, res: Response) => {
    const { module } = ruleModuleQuerySchema.parse(req.query);
    sendSuccess(res, await workflowRulesService.list(module));
});

workflowAdminRouter.post('/rules', async (req: Request, res: Response) => {
    sendSuccess(res, await workflowRulesService.create(ruleCreateSchema.parse(req.body), requireUser(req)), 'Rule added', 201);
});

workflowAdminRouter.put('/rules/order', async (req: Request, res: Response) => {
    const { module, ids } = ruleOrderSchema.parse(req.body);
    sendSuccess(res, await workflowRulesService.reorder(module, ids, requireUser(req)), 'Order saved');
});

workflowAdminRouter.put('/rules/:id', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    sendSuccess(res, await workflowRulesService.update(id, ruleUpdateSchema.parse(req.body), requireUser(req)), 'Rule saved');
});

workflowAdminRouter.put('/rules/:id/built-in', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    sendSuccess(res, await workflowRulesService.updateBuiltIn(id, builtInRuleUpdateSchema.parse(req.body), requireUser(req)), 'Rule saved');
});

workflowAdminRouter.post('/rules/:id/reset', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    const { updatedAt } = ruleStampSchema.parse(req.body);
    sendSuccess(res, await workflowRulesService.resetBuiltIn(id, updatedAt, requireUser(req)), 'Rule reset to built-in');
});

workflowAdminRouter.get('/rules/:id/signing-secret', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    const { branch, action } = signingSecretQuerySchema.parse(req.query);
    sendSuccess(res, await workflowService.signingSecret(id, branch, action));
});

workflowAdminRouter.patch('/rules/:id/active', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    const { isActive, updatedAt } = ruleActiveSchema.parse(req.body);
    sendSuccess(res, await workflowRulesService.setActive(id, isActive, updatedAt, requireUser(req)), isActive ? 'Rule turned on' : 'Rule turned off');
});

workflowAdminRouter.delete('/rules/:id', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    await workflowRulesService.remove(id, requireUser(req));
    res.status(204).end();
});

workflowAdminRouter.get('/options', async (req: Request, res: Response) => {
    const { module } = ruleModuleQuerySchema.parse(req.query);
    sendSuccess(res, await workflowService.options(module));
});

workflowAdminRouter.post('/test', async (req: Request, res: Response) => {
    sendSuccess(res, await workflowService.test(testBodySchema.parse(req.body), requireUser(req)));
});

workflowAdminRouter.get('/runs', async (req: Request, res: Response) => {
    sendSuccess(res, await workflowService.runs(runListQuerySchema.parse(req.query)));
});

workflowAdminRouter.post('/rules/:id/copy', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    sendSuccess(res, await workflowRulesService.copy(id, requireUser(req)), 'Rule copied', 201);
});

workflowAdminRouter.get('/templates', async (req: Request, res: Response) => {
    const { module } = ruleModuleQuerySchema.parse(req.query);
    sendSuccess(res, await workflowService.templates(module));
});

workflowAdminRouter.post('/run', async (req: Request, res: Response) => {
    sendSuccess(res, await workflowService.run(runBodySchema.parse(req.body), requireUser(req)));
});

workflowAdminRouter.get('/rules/:id/matching', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    sendSuccess(res, await workflowService.matching(id));
});

workflowAdminRouter.post('/rules/:id/run-existing', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    sendSuccess(res, await workflowService.runExisting(id, requireUser(req)));
});
