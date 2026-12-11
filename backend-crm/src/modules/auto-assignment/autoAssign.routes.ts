import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { conditionFieldsFor } from '../conditions/conditionFields.js';
import { autoAssignModuleSchema, ruleCreateSchema, ruleIdParamSchema, ruleModuleQuerySchema, ruleOrderSchema, ruleUpdateSchema } from './autoAssign.rules.js';
import { assignmentRulesService, autoAssignService, testBodySchema } from './autoAssign.service.js';
import { ruleRunsService, runListQuerySchema } from './ruleRuns.service.js';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';

/**
 * /api/admin/auto-assignment (Automation admin area) — Admin › Automation › Auto-assignment (AUT-02 + F-05, Jira
 * CRM-265). Nothing cached.
 *   GET    /rules?module=            → the module's rules, in order
 *   POST   /rules                    { module, name, isActive?, conditions, onlyDuringBusinessHours?, method, assignee?, pool?, teamId? }
 *   PATCH  /rules/:id                { …, updatedAt } (409 STALE_WRITE)
 *   DELETE /rules/:id
 *   PUT    /rules/order              { module, ids }
 *   GET    /fields?module=           → the condition fields of the module (Form Builder fields, record fields)
 *   GET    /groups                   → the security groups a rule can take turns between: { id, name, isActive, parentId, members }
 *   GET    /teams                    → the helpdesk teams a ticket rule can send to: { id, name }
 *   POST   /test                     { module, record (id or number), rule? } → what would happen (nothing is written)
 *   GET    /runs?module=&ruleId=&outcome=&cursor=&limit= → the run log (F-05), newest first
 * On / off and the fallback owner: the `automation.autoAssignment` company setting (/api/admin/settings).
 */
export const autoAssignAdminRouter = Router();
autoAssignAdminRouter.use(authenticate);
autoAssignAdminRouter.use(requireAdminArea('automation'));
autoAssignAdminRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

autoAssignAdminRouter.get('/rules', async (req: Request, res: Response) => {
    const { module } = ruleModuleQuerySchema.parse(req.query);
    sendSuccess(res, await assignmentRulesService.list(module));
});

autoAssignAdminRouter.post('/rules', async (req: Request, res: Response) => {
    const rule = await assignmentRulesService.create(ruleCreateSchema.parse(req.body), requireUser(req));
    sendSuccess(res, rule, 'Rule added', 201);
});

autoAssignAdminRouter.put('/rules/order', async (req: Request, res: Response) => {
    sendSuccess(res, await assignmentRulesService.reorder(ruleOrderSchema.parse(req.body), requireUser(req)), 'Order saved');
});

autoAssignAdminRouter.patch('/rules/:id', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    sendSuccess(res, await assignmentRulesService.update(id, ruleUpdateSchema.parse(req.body), requireUser(req)), 'Rule saved');
});

autoAssignAdminRouter.delete('/rules/:id', async (req: Request, res: Response) => {
    const { id } = ruleIdParamSchema.parse(req.params);
    await assignmentRulesService.remove(id, requireUser(req));
    res.status(204).end();
});

autoAssignAdminRouter.get('/fields', async (req: Request, res: Response) => {
    const { module } = ruleModuleQuerySchema.parse(req.query);
    sendSuccess(res, await conditionFieldsFor(module));
});

autoAssignAdminRouter.get('/groups', async (_req: Request, res: Response) => {
    // Its own list: an Automation admin may not have the Users area that Admin › Security Groups needs.
    const groups = await prisma.securityGroup.findMany({ select: { id: true, name: true, isActive: true, parentId: true, _count: { select: { members: true } } }, orderBy: { name: 'asc' } });
    sendSuccess(res, groups.map((g) => ({ id: g.id, name: g.name, isActive: g.isActive, parentId: g.parentId, members: g._count.members })));
});

autoAssignAdminRouter.get('/teams', async (_req: Request, res: Response) => {
    // Its own list: an Automation admin may not have the Service setup area that Admin › Helpdesk Teams needs.
    sendSuccess(res, await prisma.securityGroup.findMany({ where: { isHelpdeskTeam: true, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }));
});

autoAssignAdminRouter.post('/test', async (req: Request, res: Response) => {
    sendSuccess(res, await autoAssignService.test(testBodySchema.parse(req.body), requireUser(req)));
});

autoAssignAdminRouter.get('/runs', async (req: Request, res: Response) => {
    sendSuccess(res, await ruleRunsService.list(runListQuerySchema.parse(req.query)));
});

/**
 * /api/auto-assignment (any signed-in user)
 *   GET /status                 → { leads: { enabled }, tickets: { enabled } }: whether a new record's Assigned To may be left blank
 *   GET /why/:module/:id        → the record's latest assignment run, or null (needs view access to the record)
 */
export const autoAssignRouter = Router();
autoAssignRouter.use(authenticate);
autoAssignRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

autoAssignRouter.get('/status', async (_req: Request, res: Response) => {
    sendSuccess(res, await autoAssignService.status());
});

const whyParams = z.object({ module: autoAssignModuleSchema, id: z.string().trim().min(1).max(50) });
autoAssignRouter.get('/why/:module/:id', async (req: Request, res: Response) => {
    const { module, id } = whyParams.parse(req.params);
    sendSuccess(res, await autoAssignService.why(module, id, requireUser(req)));
});
