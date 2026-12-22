import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { dashboardIdParamSchema, dashboardService } from './dashboard.service.js';

/**
 * /api/dashboards (the Dashboard page, admin plan RPT-01, Jira CRM-322; widget library and My Day, CRM-594; people and
 * period, CRM-595; team, admin and Recently opened widgets, CRM-598; Pipeline, CRM-599; monthly goals, CRM-606; Needs
 * attention, Won and billed and Contract renewals, CRM-670). Every signed-in user. Personal dashboards are their owner's; role dashboards are shown to the roles
 * they name and changed by admins with the Users & roles area. Widgets run with the viewer's own access to the module
 * and its records.
 * A widget's `source` is { kind: saved | standard, reportId } or { kind: builtin, widgetKey }. A role dashboard's
 * `locked` widgets stay on everyone's own arrangement of it (CRM-596).
 *   GET    /                    → { dashboards: [{ id, name, scope, canEdit, isHome }], homeId }  (starter last)
 *   GET    /home                → DashboardDto  (the one the page opens on)
 *   PUT    /home                { dashboardId: id | 'starter' | null } → { homeId }               404
 *   GET    /library             → { widgets: [{ key, name, description, category, module, defaultSize }] }
 *                               (the built-in widgets the user may add)
 *   GET    /my-day              → { day, timeZone, sections: [{ key, count, alert, nextAt, rows }] }
 *                               (what waits for the user today; only the sections they may see)
 *   GET    /recent              → { rows: [{ module, recordId, title, subtitle, meta, href, openedAt }] }
 *                               (the records the user opened last, across modules, that they may still open)
 *   POST   /team-board          { board: leaderboard | workload, people?, period? }
 *                               → { board, columns: [{ key, label, module, money, alert, period: { label, from, to } | null }],
 *                                   people: [{ username, name, photoUrl, cells: [{ count, value }] }], more, narrowed }
 *                               (people side by side, counted with the viewer's access)  403 (a person they may not pick)
 *   POST   /pipeline            { people?, period? }
 *                               → { stages: [{ value, label, count, amount }], open: { count, amount },
 *                                   won: { count, amount, period: { label, from, to } | null },
 *                                   wins: [{ id, title, subtitle, href, amount, ownerName, wonAt }], narrowed }
 *                               (open deals by Sales Stage, the won ones of the period, the wins of the last 7 days)
 *                               403 (no View on opportunities, a person they may not pick)
 *   POST   /attention           { people? }
 *                               → { day, groups: [{ kind: tickets | followups | approvals | deals, count, rows: [as /my-day] }] }
 *                               (tickets at their SLA warning or past it, work due before today, approvals waiting on
 *                               the user, open deals untouched for 14 days; only the kinds the user may see)
 *                               403 (a person they may not pick)
 *   POST   /billing             { people?, period? }
 *                               → { won: { count, amount, billed }, period: { from, to } | null, unbilled: { count, amount },
 *                                   deals: [{ id, code, organizationName, salesStage, ownerName, amount, billed, inProcess, unbilled }] }
 *                               (deals won in the period and their billed part; every deal with an amount to bill)
 *                               403 (no View on opportunities, a person they may not pick)
 *   POST   /renewals            { people? }
 *                               → { windows: [{ from, to, count, value, contracts: [{ id, contractNumber, contractTitle,
 *                                   organizationName, ownerName, endDate, daysLeft, value }] }] }
 *                               (contracts ending within 30, 31 to 60 and 61 to 90 days)
 *                               403 (no View on contracts, a person they may not pick)
 *   POST   /goals/progress      { people?, month?: this | last }
 *                               → { month: { key, from, to, days, day }, metrics: [{ key, label, money, module, goal, actual }],
 *                                   people: [{ username, name, photoUrl, cells: [{ goal, actual } | null] }], more, canSet }
 *                               (a month's goals against what was brought in)  403 (a person they may not pick)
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

router.get('/recent', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.recentlyOpened(requireUser(req)));
});

router.post('/team-board', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.teamBoard(req.body, requireUser(req)));
});

router.post('/pipeline', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.pipeline(req.body, requireUser(req)));
});

router.post('/attention', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.attention(req.body, requireUser(req)));
});

router.post('/billing', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.billing(req.body, requireUser(req)));
});

router.post('/renewals', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.renewals(req.body, requireUser(req)));
});

router.post('/goals/progress', async (req: Request, res: Response) => {
    sendSuccess(res, await dashboardService.goalProgress(req.body, requireUser(req)));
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
