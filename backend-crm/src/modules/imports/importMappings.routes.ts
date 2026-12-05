import { Router, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import type { z } from 'zod';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import {
    importMappingsService,
    mappingCreateSchema,
    mappingIdParamSchema,
    mappingListQuerySchema,
    mappingUpdateSchema,
} from './importMappings.service.js';

/**
 * Saved column mappings (DAT-04 PR E), under `/api/import/mappings` (already authenticated). Each needs the module's
 * Import permission; sharing one, and changing or deleting a shared one, needs the Data admin area.
 *   GET    /?entity=   → { items: [...], recent: [...] }
 *   POST   /           { entity, name, shared?, headers, mapping, options? } → 201
 *   PATCH  /:id        { name?, shared?, headers?, mapping?, options?, updatedAt } (409 STALE_WRITE)
 *   DELETE /:id        → 204
 */
const router = Router();

router.get('/', validateRequest({ query: mappingListQuerySchema }), async (req: Request, res: Response) => {
    const { entity } = req.query as unknown as z.infer<typeof mappingListQuerySchema>;
    sendSuccess(res, await importMappingsService.list(entity, requireUser(req)));
});

router.post('/', validateRequest({ body: mappingCreateSchema }), async (req: Request, res: Response) => {
    const mapping = await importMappingsService.create(req.body as z.infer<typeof mappingCreateSchema>, requireUser(req));
    sendSuccess(res, mapping, 'Mapping saved', StatusCodes.CREATED);
});

router.patch('/:id', validateRequest({ params: mappingIdParamSchema, body: mappingUpdateSchema }), async (req: Request, res: Response) => {
    const mapping = await importMappingsService.update(String(req.params.id), req.body as z.infer<typeof mappingUpdateSchema>, requireUser(req));
    sendSuccess(res, mapping, 'Mapping updated');
});

router.delete('/:id', validateRequest({ params: mappingIdParamSchema }), async (req: Request, res: Response) => {
    await importMappingsService.remove(String(req.params.id), requireUser(req));
    res.status(StatusCodes.NO_CONTENT).end();
});

export default router;
