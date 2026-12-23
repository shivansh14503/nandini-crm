import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { dashboardIdParamSchema, dashboardService } from './dashboard.service.js';

/**
 * /api/dashboards (the Dashboard page): five fixed screens, and the dashboards people save (admin plan RPT-01, Jira
 * CRM-322; widget library, CRM-594; people and period, CRM-595; monthly goals, CRM-606). Every signed-in user. Personal
 * dashboards are their owner's; role dashboards are shown to the roles they name and changed by admins with the Users &
 * roles area. Screens and widgets run with the viewer's own access to the module and its records.
 * A widget's `source` is { kind: saved | standard, reportId } or { kind: builtin, widgetKey }. A role dashboard's
 * `locked` widgets stay on everyone's own arrangement of it (CRM-596).
 *   GET    /                    → { screens: [{ key, name, people, period, tv }], dashboards: [{ id, name, scope, canEdit, isHome }],
 *                                   homeId, canSetGoals }
 *                               (the screens the role opens, the saved dashboards, the built-in 'starter' last; homeId is a
 *                               screen's key or a dashboard's id)
 *   POST   /screens/:key        { people?, period? } → the screen's numbers (screens/screen.types.ts)
 *                               (today, sales, support, team, renewals)
 *                               403 (a screen the role doesn't open, a person they may not pick) · 404
 *   POST   /records             { set, people?, period?, from?, to?, where?: [{ field, value }], page?, limit? }
 *                               → { asOf, count, amount, money, page, limit, rows }
 *                               (the records a number of a screen counts, narrowed to what was pressed)
 *                               403 (records the role doesn't list, a person they may not pick)
 *   PUT    /home                { dashboardId: a screen's key | id | null } → { homeId }          404
 *   GET    /library             → { widgets: [{ key, name, description, category, module, defaultSize }] }
 *                               (the built-in widgets the user may add)
 *   GET    /recent              → { rows: [{ module, recordId, title, subtitle, meta, href, openedAt }] }
 *                               (the records the user opened last, across modules, that they may still open)
 *   POST   /attention           { people? }
 *                               → { asOf, day, groups: [{ kind: tickets | overdue | approvals | deals, set, count, amount,
 *                                   rows }] }, the rows as in POST /records
 *                               (tickets late or due soon, work due before today, approvals waiting on the user, open
 *                               deals gone quiet; only the kinds the user may see)
 *                               403 (a person they may not pick)
 *   GET    /goals               → { month, metrics: [{ key, label, money }], people: [{ username, name, photoUrl, targets }] }
 *                               (the people whose goals the user may set: their team, or anyone for an admin)  403
 *   PUT    /goals               { goals: [{ username, metric: won | leads | activities, target: number | null }] }
 *                               → as GET /goals  (from this month on; null or 0 ends a goal)  400 · 403
 *   GET    /people              → { seesOthers, team, users: [{ username, name }] }
 *                               (who the page can be narrowed to: the user's team, or anyone for an admin)
 *   POST   /widget-run          { source: { kind: saved | standard, reportId }, view: number | chart | list,
 *                                 people?: { kind: everyone | me | team } | { kind: user, username },
 *                                 period?: { preset, from?, to? }, followsPeriod?, periodField? }
 *                               → { view, result: TableReportResult | SummaryReportResult,
 *                                   filters: { people, period: { field, label, from, to } | null },
 *                                   previous: { from, to, result } | null }
 *                               403 (a person the user may not pick) · 404 (report gone)
 *   GET    /:id                 → DashboardDto  ('starter' too)                                    404
 *   POST   /                    { name, description?, scope: personal | role, roleIds?, widgets, defaultPeriod? }
 *                               → 201 DashboardDto
 *                               400 (widgets the saver can't open, unknown roles) · 403 (role, not an admin)
 *   PUT    /:id                 { name?, description?, roleIds?, widgets?, defaultPeriod?, updatedAt } → DashboardDto
 *                               403 · 404 · 409 STALE_WRITE
 *   DELETE /:id                 → { id }  403 · 404
 *   PUT    /:id/layout          { widgets } → DashboardDto  (the user's own arrangement of a role dashboard they
 *                               can't change; its locked widgets stay)  400 (theirs to change, widgets) · 404
 *   DELETE /:id/layout          → DashboardDto  ("Reset to my role's default")  400 · 404
 */
const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.list(requireUser(req)));
});

router.post('/screens/:key', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.screen(String(req.params.key), req.body, requireUser(req)));
});

router.post('/records', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.records(req.body, requireUser(req)));
});

router.put('/home', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.setHome(req.body, requireUser(req)), 'Home dashboard saved');
});

router.get('/library', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.library(requireUser(req)));
});

router.get('/recent', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.recentlyOpened(requireUser(req)));
});

router.post('/attention', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.attention(req.body, requireUser(req)));
});

router.get('/goals', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.goalTargets(requireUser(req)));
});

router.put('/goals', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.saveGoalTargets(req.body, requireUser(req)), 'Goals saved');
});

router.get('/people', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.people(requireUser(req)));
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

router.put('/:id/layout', validateRequest({ params: dashboardIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.savePersonal(String(req.params.id), req.body, requireUser(req)), 'Dashboard saved');
});

router.delete('/:id/layout', validateRequest({ params: dashboardIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.resetPersonal(String(req.params.id), requireUser(req)), 'Dashboard reset');
});

export default router;
