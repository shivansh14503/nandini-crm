import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { reapplySlaPolicies } from './sla.engine.js';
import { slaPoliciesService, slaPolicyOptions } from './sla.policies.js';
import { slaReport } from './sla.report.js';
import { slaIdParamSchema, slaPolicyActiveSchema, slaPolicyCreateSchema, slaPolicyOrderSchema, slaPolicyUpdateSchema } from './sla.validator.js';

/**
 * /api/admin/sla-policies (Service setup admin area) — Admin › Service setup › SLA Policies (AUT-04, Jira CRM-437).
 * Nothing cached. Every change re-matches the open tickets in the background.
 *   GET    /             → the policies, in order
 *   GET    /options      → condition fields, the statuses that may pause the clock, priorities
 *   POST   /             { name, description?, isActive?, conditions, firstResponseMinutes?, resolutionMinutes?,
 *                          pauseStatuses?, escalateTo?, escalatePriority? }   400 · 409 SLA_POLICY_LIMIT
 *   PUT    /order        { ids }                                              409 STALE_WRITE
 *   PUT    /:id          { …the policy, updatedAt }                           400 · 404 · 409 STALE_WRITE
 *   PATCH  /:id/active   { isActive, updatedAt }
 *   DELETE /:id
 *   GET    /report?days=7|30|90|365 → { days, from, total, byPolicy[], byTeam[] }: tickets whose clock started in the
 *                                    period, each clock met / breached / open, and the share met
 */
export const slaPolicyAdminRouter = Router();
slaPolicyAdminRouter.use(authenticate, requireAdminArea('service'));
slaPolicyAdminRouter.use((_req: Request, res: Response, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

/** The open tickets follow a change in the background (the answer doesn't wait for them). */
const reapply = () => void reapplySlaPolicies();

slaPolicyAdminRouter.get('/', async (_req: Request, res: Response) => {
    sendSuccess(res, await slaPoliciesService.list());
});

slaPolicyAdminRouter.get('/report', async (req: Request, res: Response) => {
    sendSuccess(res, await slaReport(req.query));
});

slaPolicyAdminRouter.get('/options', async (_req: Request, res: Response) => {
    sendSuccess(res, await slaPolicyOptions());
});

slaPolicyAdminRouter.post('/', async (req: Request, res: Response) => {
    const created = await slaPoliciesService.create(slaPolicyCreateSchema.parse(req.body), requireUser(req));
    reapply();
    sendSuccess(res, created, 'Policy added', 201);
});

slaPolicyAdminRouter.put('/order', async (req: Request, res: Response) => {
    const { ids } = slaPolicyOrderSchema.parse(req.body);
    const list = await slaPoliciesService.reorder(ids, requireUser(req));
    reapply();
    sendSuccess(res, list, 'Order saved');
});

slaPolicyAdminRouter.put('/:id', async (req: Request, res: Response) => {
    const { id } = slaIdParamSchema.parse(req.params);
    const saved = await slaPoliciesService.update(id, slaPolicyUpdateSchema.parse(req.body), requireUser(req));
    reapply();
    sendSuccess(res, saved, 'Policy saved');
});

slaPolicyAdminRouter.patch('/:id/active', async (req: Request, res: Response) => {
    const { id } = slaIdParamSchema.parse(req.params);
    const { isActive, updatedAt } = slaPolicyActiveSchema.parse(req.body);
    const saved = await slaPoliciesService.setActive(id, isActive, updatedAt, requireUser(req));
    reapply();
    sendSuccess(res, saved, isActive ? 'Policy turned on' : 'Policy turned off');
});

slaPolicyAdminRouter.delete('/:id', async (req: Request, res: Response) => {
    const { id } = slaIdParamSchema.parse(req.params);
    await slaPoliciesService.remove(id, requireUser(req));
    reapply();
    res.status(204).end();
});
