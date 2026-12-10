import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import type { ReportModule } from './report.definition.js';
import { reportCatalogQuerySchema, reportIdParamSchema, reportModuleParamSchema, reportService } from './report.service.js';

/**
 * /api/reports (the Reports page, admin plan RPT-02, Jira CRM-314). Every signed-in user; each call checks the role's
 * View (run, catalog, saved reports) or Export (export) on the report's module, and runs see only the records the role
 * lets the user view.
 *   GET    /catalog/:module   ?path=<token>… → { related, children, columns, groupBy, measures }  (the module's fields,
 *                             then those of the related modules at the end of each path the role can follow,
 *                             RPT-06 / CRM-406)                                        403 (no View)
 *   GET    /links             → { <module>: [{ hop, label, module, many }] }  (each viewable module's links to other
 *                             viewable modules, either way: the builder's module tree)
 *   POST   /run               { module, definition, page?, limit?, drill? } → TableReportResult | SummaryReportResult   400 · 403
 *                             (`drill`, RPT-07: a table report's records behind one mark of a chart)
 *   POST   /export            { module, definition, format: csv | xlsx | pdf, name? } → the file (X-Export-Rows / -Total /
 *                             -Limited-By headers)                                     400 · 403 (no Export)
 *   GET    /share-roles       → [{ id, name }]  (roles a report can be shared with)
 *   GET    /standard          → [{ id, name, description, module, definition }]  (RPT-03, modules the user can view)
 *   GET    /standard/:id      → one of them                                          404
 *   GET    /                  → ReportDto[]  (own reports and those shared with the user's role)
 *   GET    /:id               → ReportDto    404
 *   POST   /                  { name, description?, module, definition, sharedRoleIds? } → 201 ReportDto
 *                             400 VALIDATION_ERROR (fields not on the form, unknown roles) · 409 DUPLICATE_RECORD (name)
 *   PUT    /:id               { name?, description?, definition?, sharedRoleIds?, updatedAt } → ReportDto
 *                             404 (not the owner's) · 409 STALE_WRITE · 409 DUPLICATE_RECORD
 *   DELETE /:id               → { id }  404 (not the owner's)
 */
const router = Router();
router.use(authenticate);

router.get('/catalog/:module', validateRequest({ params: reportModuleParamSchema }), async (req: Request, res: Response) => {
    const { path } = reportCatalogQuerySchema.parse(req.query);
    sendSuccess(res, await reportService.catalog(String(req.params.module) as ReportModule, path, requireUser(req)));
});

router.get('/links', async (req: Request, res: Response) => {
    sendSuccess(res, await reportService.links(requireUser(req)));
});

router.post('/run', async (req: Request, res: Response) => {
    sendSuccess(res, await reportService.run(req.body, requireUser(req)));
});

router.post('/export', async (req: Request, res: Response) => {
    await reportService.export(res, req.body, requireUser(req));
});

router.get('/share-roles', async (_req: Request, res: Response) => {
    sendSuccess(res, await reportService.shareRoles());
});

router.get('/standard', (req: Request, res: Response) => {
    sendSuccess(res, reportService.standard(requireUser(req)));
});

router.get('/standard/:id', validateRequest({ params: reportIdParamSchema }), (req: Request, res: Response) => {
    sendSuccess(res, reportService.standardOne(String(req.params.id), requireUser(req)));
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await reportService.list(requireUser(req)));
});

router.get('/:id', validateRequest({ params: reportIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await reportService.get(String(req.params.id), requireUser(req)));
});

router.post('/', async (req: Request, res: Response) => {
    sendCreated(res, await reportService.create(req.body, requireUser(req)), 'Report saved');
});

router.put('/:id', validateRequest({ params: reportIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await reportService.update(String(req.params.id), req.body, requireUser(req)), 'Report saved');
});

router.delete('/:id', validateRequest({ params: reportIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await reportService.remove(String(req.params.id), requireUser(req)), 'Report deleted');
});

export default router;
