import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { recordMergeService } from './recordMerge.service.js';

/**
 * /api/record-merge (DAT-02, Jira CRM-260; docs/api-plan.md §2.10). Admin › Data › Duplicates only (owner decision
 * 2026-12-04): every route needs the Data admin area; a merge and an undo also need module Edit and edit access to the
 * records (the service checks). Nothing is cached (`no-store`).
 *   POST /preview            { module, survivorId, loserId } → MergePreviewDto
 *   POST /                   MergeRequestDto (+ X-Duplicate-Ack) → 200 { mergeId, status: 'done', survivor } | 202 { mergeId, status: 'running' }
 *   GET  /                   ?module=&recordId=&cursor=&limit= → { items, nextCursor }
 *   GET  /:mergeId           ?moves=1&cursor= → RecordMergeDto (+ moves page)
 *   POST /:mergeId/retry     → RecordMergeDto (a failed job carries on)
 *   GET  /:mergeId/undo      → MergeUndoPlanDto (409 MERGE_UNDO_* / ALREADY_REVERSED)
 *   POST /:mergeId/undo      { fields, acceptConflicts? } → 200 { status: 'undone' } | 202 { status: 'undoing' }
 */
const router = Router();
router.use(authenticate);
router.use(requireAdminArea('data'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.post('/preview', async (req: Request, res: Response) => {
    sendSuccess(res, await recordMergeService.preview(req.body, requireUser(req)));
});

router.post('/', async (req: Request, res: Response) => {
    const { statusCode, data } = await recordMergeService.merge(req.body, requireUser(req));
    sendSuccess(res, data, undefined, statusCode);
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await recordMergeService.history(req.query));
});

router.get('/:mergeId', async (req: Request, res: Response) => {
    sendSuccess(res, await recordMergeService.get(String(req.params.mergeId), req.query));
});

router.post('/:mergeId/retry', async (req: Request, res: Response) => {
    sendSuccess(res, await recordMergeService.retry(String(req.params.mergeId)));
});

router.get('/:mergeId/undo', async (req: Request, res: Response) => {
    sendSuccess(res, await recordMergeService.undoPlan(String(req.params.mergeId), requireUser(req)));
});

router.post('/:mergeId/undo', async (req: Request, res: Response) => {
    const { statusCode, data } = await recordMergeService.undo(String(req.params.mergeId), req.body, requireUser(req));
    sendSuccess(res, data, undefined, statusCode);
});

export default router;
