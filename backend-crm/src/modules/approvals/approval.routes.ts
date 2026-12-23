import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { decideRequest, recallRequest } from './approval.engine.js';
import { approvalProcessesService } from './approval.processes.js';
import { approvalService } from './approval.service.js';
import {
    adminRequestListSchema,
    approveBodySchema,
    idParamSchema,
    myRequestListSchema,
    processActiveSchema,
    processCreateSchema,
    processModuleQuerySchema,
    processOrderSchema,
    processUpdateSchema,
    recordParamSchema,
    rejectBodySchema,
} from './approval.validator.js';

const noStore = (_req: Request, res: Response, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
};

/**
 * /api/admin/approvals (Automation admin area) — Admin › Automation › Approvals (AUT-03, Jira CRM-419). Nothing cached.
 * The on / off switch is the company setting `automation.approvals` (/api/admin/settings).
 *   GET    /processes?module=      → the module's processes, in order
 *   POST   /processes              { module, name, description?, isActive?, conditions, steps, reminderHours?,
 *                                    escalateHours?, escalateTo?, fallbackApprover? }
 *   PUT    /processes/order        { module, ids }
 *   PUT    /processes/:id          { …the process, updatedAt } (409 STALE_WRITE)
 *   PATCH  /processes/:id/active   { isActive, updatedAt } (turning one off cancels its waiting requests)
 *   DELETE /processes/:id          (cancels its waiting requests)
 *   GET    /options?module=        → condition fields, roles, security groups
 *   GET    /requests?module=&status=&processId=&cursor=&limit= → every request, newest first
 */
export const approvalAdminRouter = Router();
approvalAdminRouter.use(authenticate);
approvalAdminRouter.use(requireAdminArea('automation'));
approvalAdminRouter.use(noStore);

approvalAdminRouter.get('/processes', async (req: Request, res: Response) => {
    const { module } = processModuleQuerySchema.parse(req.query);
    sendSuccess(res, await approvalProcessesService.list(module));
});

approvalAdminRouter.post('/processes', async (req: Request, res: Response) => {
    sendSuccess(res, await approvalProcessesService.create(processCreateSchema.parse(req.body), requireUser(req)), 'Process added', 201);
});

approvalAdminRouter.put('/processes/order', async (req: Request, res: Response) => {
    const { module, ids } = processOrderSchema.parse(req.body);
    sendSuccess(res, await approvalProcessesService.reorder(module, ids, requireUser(req)), 'Order saved');
});

approvalAdminRouter.put('/processes/:id', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    sendSuccess(res, await approvalProcessesService.update(id, processUpdateSchema.parse(req.body), requireUser(req)), 'Process saved');
});

approvalAdminRouter.patch('/processes/:id/active', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    const { isActive, updatedAt } = processActiveSchema.parse(req.body);
    sendSuccess(res, await approvalProcessesService.setActive(id, isActive, updatedAt, requireUser(req)), isActive ? 'Process turned on' : 'Process turned off');
});

approvalAdminRouter.delete('/processes/:id', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    await approvalProcessesService.remove(id, requireUser(req));
    res.status(204).end();
});

approvalAdminRouter.get('/options', async (req: Request, res: Response) => {
    const { module } = processModuleQuerySchema.parse(req.query);
    sendSuccess(res, await approvalService.options(module));
});

approvalAdminRouter.get('/requests', async (req: Request, res: Response) => {
    sendSuccess(res, await approvalService.adminList(adminRequestListSchema.parse(req.query), requireUser(req)));
});

/**
 * /api/approvals — a person's approvals (any signed-in user). Nothing cached.
 *   GET  /summary                      → { enabled, waiting }: approvals are on; requests waiting for the reader's decision
 *   GET  /mine?tab=waiting|sent|decided&cursor=&limit=
 *   GET  /requests/:id                 → one request (its requester, the people asked, Automation admins, or anyone
 *                                        who may open the record)
 *   POST /requests/:id/approve         { comment? } (403 unless asked on the current step; 409 APPROVAL_CLOSED)
 *   POST /requests/:id/reject          { comment }
 *   POST /requests/:id/recall          { comment? } (the requester or an Automation admin)
 *   GET  /records/:module/:id          → the record's standing: state, request, history (View access to the record)
 *   POST /records/:module/:id/submit   → "Send for approval" for the record as it is now (409 for an opportunity: only closing it as won sends it)
 */
export const approvalRouter = Router();
approvalRouter.use(authenticate);
approvalRouter.use(noStore);

approvalRouter.get('/summary', async (req: Request, res: Response) => {
    sendSuccess(res, await approvalService.summary(requireUser(req)));
});

approvalRouter.get('/mine', async (req: Request, res: Response) => {
    sendSuccess(res, await approvalService.mine(myRequestListSchema.parse(req.query), requireUser(req)));
});

approvalRouter.get('/requests/:id', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    sendSuccess(res, await approvalService.get(id, requireUser(req)));
});

approvalRouter.post('/requests/:id/approve', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    const user = requireUser(req);
    await decideRequest(id, user, true, approveBodySchema.parse(req.body ?? {}).comment);
    sendSuccess(res, await approvalService.get(id, user), 'Approved');
});

approvalRouter.post('/requests/:id/reject', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    const user = requireUser(req);
    await decideRequest(id, user, false, rejectBodySchema.parse(req.body ?? {}).comment);
    sendSuccess(res, await approvalService.get(id, user), 'Rejected');
});

approvalRouter.post('/requests/:id/recall', async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    const user = requireUser(req);
    await recallRequest(id, user, approveBodySchema.parse(req.body ?? {}).comment);
    sendSuccess(res, await approvalService.get(id, user), 'Request recalled');
});

approvalRouter.get('/records/:module/:id', async (req: Request, res: Response) => {
    const { module, id } = recordParamSchema.parse(req.params);
    sendSuccess(res, await approvalService.record(module, id, requireUser(req)));
});

approvalRouter.post('/records/:module/:id/submit', async (req: Request, res: Response) => {
    const { module, id } = recordParamSchema.parse(req.params);
    sendSuccess(res, await approvalService.submit(module, id, requireUser(req)), 'Sent for approval');
});
