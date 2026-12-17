import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { dashboardIdParamSchema, dashboardService } from './dashboard.service.js';

/**
 * /api/dashboards (the Dashboard page, admin plan RPT-01, Jira CRM-322; widget library and My Day, CRM-594). Every
 * signed-in user. Personal dashboards are their owner's; role dashboards are shown to the roles they name and changed
 * by admins with the Users & roles area. Widgets run with the viewer's own access to the module and its records.
 * A widget's `source` is { kind: saved | standard, reportId } or { kind: builtin, widgetKey }.
 *   GET    /                    → { dashboards: [{ id, name, scope, canEdit, isHome }], homeId }  (starter last)
 *   GET    /home                → DashboardDto  (the one the page opens on)
 *   PUT    /home                { dashboardId: id | 'starter' | null } → { homeId }               404
 *   GET    /library             → { widgets: [{ key, name, description, category, module, defaultSize }] }
 *                               (the built-in widgets the user may add)
 *   GET    /my-day              → { day, timeZone, sections: [{ key, count, alert, nextAt, rows }] }
 *                               (what waits for the user today; only the sections they may see)
 *   POST   /widget-run          { source: { kind: saved | standard, reportId }, view: number | chart | list }
 *                               → { view, result: TableReportResult | SummaryReportResult }        404 (report gone)
 *   GET    /:id                 → DashboardDto  ('starter' too)                                    404
 *   POST   /                    { name, description?, scope: personal | role, roleIds?, widgets } → 201 DashboardDto
 *                               400 (widgets the saver can't open, unknown roles) · 403 (role, not an admin)
 *   PUT    /:id                 { name?, description?, roleIds?, widgets?, updatedAt } → DashboardDto
 *                               403 · 404 · 409 STALE_WRITE
 *   DELETE /:id                 → { id }  403 · 404
 */
const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.list(requireUser(req)));
});

router.get('/home', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.home(requireUser(req)));
});

router.put('/home', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.setHome(req.body, requireUser(req)), 'Home dashboard saved');
});

router.get('/library', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.library(requireUser(req)));
});

router.get('/my-day', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.myDay(requireUser(req)));
});

router.post('/widget-run', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.runWidget(req.body, requireUser(req)));
});

router.get('/:id', validateRequest({ params: dashboardIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.get(String(req.params.id), requireUser(req)));
});

router.post('/', async (req: Request, res: Response) => {
    sendCreated(res, await dashboardService.create(req.body, requireUser(req)), 'Dashboard saved');
});

router.put('/:id', validateRequest({ params: dashboardIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.update(String(req.params.id), req.body, requireUser(req)), 'Dashboard saved');
});

router.delete('/:id', validateRequest({ params: dashboardIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.remove(String(req.params.id), requireUser(req)), 'Dashboard deleted');
});

export default router;
