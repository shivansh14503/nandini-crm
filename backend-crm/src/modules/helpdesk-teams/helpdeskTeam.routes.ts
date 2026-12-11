import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { helpdeskTeamService } from './helpdeskTeam.service.js';
import { helpdeskTeamIdParamSchema, helpdeskTeamSaveSchema } from './helpdeskTeam.validator.js';

/**
 * /api/admin/helpdesk-teams (Service setup admin area; SVC-01, Jira CRM-435). A team is a Security Group marked as one;
 * its members are set on Admin › Security Groups.
 *   GET    /     → { teams[], groups[], people[] }
 *   PUT    /:id  { leadId | null, email | null } → the same; makes group `id` a team   400 · 404 · 409 DUPLICATE_RECORD (email)
 *   DELETE /:id  → the same; the group stops being a team   400 TEAM_QUEUE_NOT_EMPTY · 404
 *
 * /api/helpdesk-teams (signed in):
 *   GET / → { teams: [{ id, name }], mine: number[] }: the ticket form's picker and the reader's own teams
 */
export const helpdeskTeamAdminRouter = Router();
helpdeskTeamAdminRouter.use(authenticate, requireAdminArea('service'));

helpdeskTeamAdminRouter.get('/', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await helpdeskTeamService.adminList());
});

helpdeskTeamAdminRouter.put('/:id', async (req: Request, res: Response) => {
    const { id } = helpdeskTeamIdParamSchema.parse(req.params);
    sendSuccess(res, await helpdeskTeamService.save(requireUser(req), id, helpdeskTeamSaveSchema.parse(req.body)), 'Team saved');
});

helpdeskTeamAdminRouter.delete('/:id', async (req: Request, res: Response) => {
    const { id } = helpdeskTeamIdParamSchema.parse(req.params);
    sendSuccess(res, await helpdeskTeamService.remove(requireUser(req), id), 'Team removed');
});

export const helpdeskTeamRouter = Router();
helpdeskTeamRouter.use(authenticate);

helpdeskTeamRouter.get('/', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await helpdeskTeamService.options(requireUser(req)));
});
