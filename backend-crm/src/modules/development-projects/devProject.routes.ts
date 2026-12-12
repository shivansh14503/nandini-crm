import { Router, type Request, type Response } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { devProjectController } from './devProject.controller.js';
import { devProjectListQueries } from './devProject.listQuery.js';
import { devProjectLoopService } from './devProject.loop.service.js';
import { devProjectService } from './devProject.service.js';

/**
 * /api/development-projects   (Support › Development Projects, Jira CRM-306)
 *   GET    /developers   → { developers: [{ username, fullName }], everyone }   (the Developer picker)
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status&excludeStatus&organizationId&contactId&assignedTo
 *                         &mine&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + status counts
 *   POST   /export, /ids, /count, /rows   (shared/listQuery/listEngine.ts)
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Development Project template;
 *                         30 renders/min/user; CRM-442)
 *   POST   /             project with requirements [{ text }] and file ids per file field
 *   PUT    /:id          (partial; PATCH is an alias). Requirements [{ id?, text }] replace the list; files likewise.
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 *
 * The version loop (CRM-309; rights in devProject.loop.service.ts), each answering the updated project:
 *   GET    /:id/versions                     → versions, newest first
 *   GET    /:id/comments                     → Discussion tab, oldest first
 *   GET    /:id/timeline                     → Timeline tab, newest first (CRM-311)
 *   POST   /:id/comments                     { body, isQuestion?, replyToId? } → the new message
 *   POST   /:id/start-development
 *   POST   /:id/versions                     { comment, isFinal?, requirementIds?, tcpFiles, screenshotFiles?, documentFiles? }
 *   POST   /:id/versions/:versionId/test     { result: Passed | Issues found, notes?, files? }
 *   POST   /:id/deploy                       { deployedOn?, notes? }
 *   POST   /:id/hold | /:id/cancel           { reason }
 *   POST   /:id/resume
 * Closing (CRM-311; the creator or an admin):
 *   POST   /:id/close                        { closureDate, finalCustomizationList, finalRemarks, userManualFiles, finalTcpFiles, finalSampleDataFiles }
 *   POST   /:id/reopen                       { reason } → Rework In Progress
 */
const router = Router();
router.use(authenticate);

router.get('/developers', requirePermission('development-projects', 'view'), async (_req: Request, res: Response) => {
    sendSuccess(res, await devProjectService.developers());
});

const id = (req: Request) => String(req.params.id);
const view = requirePermission('development-projects', 'view');

router.get('/:id/versions', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.versions(id(req), req.user!)));
router.get('/:id/timeline', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.timeline(id(req), req.user!)));
router.get('/:id/comments', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.comments(id(req), req.user!)));
router.post('/:id/comments', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.addComment(id(req), req.body, req.user!), undefined, 201));
router.post('/:id/start-development', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.startDevelopment(id(req), req.user!)));
router.post('/:id/versions', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.sendVersion(id(req), req.body, req.user!), undefined, 201));
router.post('/:id/versions/:versionId/test', view, async (req: Request, res: Response) =>
    sendSuccess(res, await devProjectLoopService.testVersion(id(req), String(req.params.versionId), req.body, req.user!)),
);
router.post('/:id/deploy', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.deploy(id(req), req.body, req.user!)));
router.post('/:id/hold', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.hold(id(req), req.body, req.user!)));
router.post('/:id/resume', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.resume(id(req), req.user!)));
router.post('/:id/cancel', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.cancel(id(req), req.body, req.user!)));
router.post('/:id/close', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.close(id(req), req.body, req.user!)));
router.post('/:id/reopen', view, async (req: Request, res: Response) => sendSuccess(res, await devProjectLoopService.reopen(id(req), req.body, req.user!)));

// Server-side list, before the CRUD routes so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'development-projects', devProjectListQueries);
registerRecordPdfRoute(router, 'DEVELOPMENT_PROJECT');
registerCrudRoutes(router, devProjectController, 'development-projects');

export default router;
