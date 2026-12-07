import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { jobsService } from './jobs.service.js';
import { jobListQuerySchema, jobParamsSchema, queueParamsSchema } from './jobs.validator.js';

/**
 * /api/admin/jobs (Monitoring admin area) — Admin › Jobs Monitor (SYS-02, Jira CRM-288). `:queue` is a queue key of
 * src/jobs/queues.ts (`import`, `mail`, …; 404 QUEUE_NOT_FOUND otherwise). Nothing cached.
 *   GET    /overview                         → { available, checkedAt, workers, downSince, queues: [{ key, label,
 *                                               description, paused, counts, schedules, lastRun, error }] }
 *   GET    /queues/:queue/jobs?state=&page=  → { items, total, page, pageSize } (state failed | waiting | active |
 *                                               delayed | completed, default failed); no job data
 *   POST   /queues/:queue/jobs/:id/retry     → null; only a failed job (409 JOB_NOT_FAILED)
 *   DELETE /queues/:queue/jobs/:id           → removed; not while running (409 JOB_RUNNING)
 *   POST   /queues/:queue/pause | /resume    → the queue
 * Missing job → 404 JOB_NOT_FOUND. Redis unreachable → 503 JOBS_UNAVAILABLE (the overview answers `available: false`).
 */
const router = Router();
router.use(authenticate, requireAdminArea('monitoring'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/overview', async (_req: Request, res: Response) => {
    sendSuccess(res, await jobsService.overview());
});

router.get('/queues/:queue/jobs', async (req: Request, res: Response) => {
    const { queue } = queueParamsSchema.parse(req.params);
    sendSuccess(res, await jobsService.jobs(queue, jobListQuerySchema.parse(req.query)));
});

router.post('/queues/:queue/jobs/:id/retry', async (req: Request, res: Response) => {
    const { queue, id } = jobParamsSchema.parse(req.params);
    await jobsService.retry(queue, id, requireUser(req));
    sendSuccess(res, null, 'Job queued again');
});

router.delete('/queues/:queue/jobs/:id', async (req: Request, res: Response) => {
    const { queue, id } = jobParamsSchema.parse(req.params);
    await jobsService.remove(queue, id, requireUser(req));
    sendSuccess(res, null, 'Job removed');
});

router.post('/queues/:queue/pause', async (req: Request, res: Response) => {
    const { queue } = queueParamsSchema.parse(req.params);
    sendSuccess(res, await jobsService.setPaused(queue, true, requireUser(req)), 'Queue paused');
});

router.post('/queues/:queue/resume', async (req: Request, res: Response) => {
    const { queue } = queueParamsSchema.parse(req.params);
    sendSuccess(res, await jobsService.setPaused(queue, false, requireUser(req)), 'Queue resumed');
});

export default router;
