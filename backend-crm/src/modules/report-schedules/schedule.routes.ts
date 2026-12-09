import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { reportScheduleService } from './schedule.service.js';
import {
    scheduleActiveSchema,
    scheduleCreateSchema,
    scheduleIdParamSchema,
    scheduleRunListQuerySchema,
    scheduleTestSchema,
    scheduleUpdateSchema,
} from './schedule.validator.js';

/**
 * /api/report-schedules (Reports › Scheduled, RPT-04, Jira CRM-343). Every signed-in user manages their own schedules;
 * admins of the Automation area see and change everyone's. Nothing cached.
 *   GET    /options             → { users, roles, managesAll }
 *   GET    /                    → ReportScheduleDto[]
 *   GET    /runs?scheduleId=&outcome=&cursor=&limit= → the run log, newest first
 *   POST   /test                { name, targetKind, reportSource?, targetId, format } → RecipientResult (emailed to the caller now;
 *                               10 per 10 minutes per user, 429)
 *   GET    /:id                 → ReportScheduleDto   404
 *   POST   /                    { name, targetKind, reportSource?, targetId, format, frequency, dayOfPeriod?, hour, recipients, skipEmpty?, isActive? }
 *                               → 201 ReportScheduleDto · 400 VALIDATION_ERROR · 409 SCHEDULE_LIMIT
 *   PUT    /:id                 { …the schedule, updatedAt } → ReportScheduleDto · 404 · 409 STALE_WRITE / SCHEDULE_OWNER_INACTIVE
 *   PATCH  /:id/active          { isActive, updatedAt } → ReportScheduleDto · 409 STALE_WRITE / SCHEDULE_OWNER_INACTIVE
 *   DELETE /:id                 → 204
 */
const router = Router();
router.use(authenticate);
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/options', async (req: Request, res: Response) => {
    sendSuccess(res, await reportScheduleService.options(requireUser(req)));
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await reportScheduleService.list(requireUser(req)));
});

router.get('/runs', async (req: Request, res: Response) => {
    sendSuccess(res, await reportScheduleService.runs(scheduleRunListQuerySchema.parse(req.query), requireUser(req)));
});

/** A test builds the file and emails it at once: 10 per 10 minutes per user. */
const testLimit = createRateLimiter({ windowSeconds: 600, max: 10, keyPrefix: 'ratelimit:report-schedule-test', keyGenerator: (req) => req.user?.username ?? req.ip ?? 'unknown' });

router.post('/test', testLimit, async (req: Request, res: Response) => {
    sendSuccess(res, await reportScheduleService.sendTest(scheduleTestSchema.parse(req.body), requireUser(req)));
});

router.get('/:id', async (req: Request, res: Response) => {
    const { id } = scheduleIdParamSchema.parse(req.params);
    sendSuccess(res, await reportScheduleService.get(id, requireUser(req)));
});

router.post('/', async (req: Request, res: Response) => {
    sendSuccess(res, await reportScheduleService.create(scheduleCreateSchema.parse(req.body), requireUser(req)), 'Schedule added', 201);
});

router.put('/:id', async (req: Request, res: Response) => {
    const { id } = scheduleIdParamSchema.parse(req.params);
    sendSuccess(res, await reportScheduleService.update(id, scheduleUpdateSchema.parse(req.body), requireUser(req)), 'Schedule saved');
});

router.patch('/:id/active', async (req: Request, res: Response) => {
    const { id } = scheduleIdParamSchema.parse(req.params);
    const { isActive, updatedAt } = scheduleActiveSchema.parse(req.body);
    sendSuccess(res, await reportScheduleService.setActive(id, isActive, updatedAt, requireUser(req)), isActive ? 'Schedule turned on' : 'Schedule turned off');
});

router.delete('/:id', async (req: Request, res: Response) => {
    const { id } = scheduleIdParamSchema.parse(req.params);
    await reportScheduleService.remove(id, requireUser(req));
    res.status(204).end();
});

export default router;
