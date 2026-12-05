import { Router, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import type { z } from 'zod';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import {
    exportFieldSetsService,
    fieldSetCreateSchema,
    fieldSetIdParamSchema,
    fieldSetModuleQuerySchema,
    fieldSetUpdateSchema,
} from './exportFieldSets.service.js';
import { exportHistoryService } from './exportHistory.service.js';

/**
 * /api/admin/exports (Data admin area only) — Admin › Data › Export history (DAT-05 PR A, Jira CRM-262): every list
 * export, read from its audit entry. Nothing is cached (`no-store`).
 *   GET / ?module=&user=&from=&to=&truncated=&cursor=&limit= (≤ 100, default 25) → { items: ExportHistoryItem[], nextCursor }
 *
 * Admin › Data › Export fields (DAT-05 PR B): the export field sets of the server-built list files.
 *   GET    /field-sets?module=          → ExportFieldSetDto[] (default first, then by name)
 *   GET    /field-sets/columns?module=  → { key, label, group }[] (every column the module can export)
 *   POST   /field-sets                  { module, name, fieldKeys, isDefault? } → 201
 *   PATCH  /field-sets/:id              { name?, fieldKeys?, isDefault?, updatedAt } (409 STALE_WRITE)
 *   DELETE /field-sets/:id              → 204
 */
const router = Router();
router.use(authenticate);
router.use(requireAdminArea('data'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await exportHistoryService.list(req.query));
});

router.get('/field-sets', validateRequest({ query: fieldSetModuleQuerySchema }), async (req: Request, res: Response) => {
    const { module } = req.query as unknown as z.infer<typeof fieldSetModuleQuerySchema>;
    sendSuccess(res, await exportFieldSetsService.list(module));
});

router.get('/field-sets/columns', validateRequest({ query: fieldSetModuleQuerySchema }), async (req: Request, res: Response) => {
    const { module } = req.query as unknown as z.infer<typeof fieldSetModuleQuerySchema>;
    sendSuccess(res, await exportFieldSetsService.columns(module));
});

router.post('/field-sets', validateRequest({ body: fieldSetCreateSchema }), async (req: Request, res: Response) => {
    const set = await exportFieldSetsService.create(req.body as z.infer<typeof fieldSetCreateSchema>, requireUser(req));
    sendSuccess(res, set, 'Field set saved', StatusCodes.CREATED);
});

router.patch('/field-sets/:id', validateRequest({ params: fieldSetIdParamSchema, body: fieldSetUpdateSchema }), async (req: Request, res: Response) => {
    const set = await exportFieldSetsService.update(String(req.params.id), req.body as z.infer<typeof fieldSetUpdateSchema>, requireUser(req));
    sendSuccess(res, set, 'Field set updated');
});

router.delete('/field-sets/:id', validateRequest({ params: fieldSetIdParamSchema }), async (req: Request, res: Response) => {
    await exportFieldSetsService.remove(String(req.params.id), requireUser(req));
    res.status(StatusCodes.NO_CONTENT).end();
});

export default router;
