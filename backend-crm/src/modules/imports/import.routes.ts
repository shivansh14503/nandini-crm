import express, { Router } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { importController } from './import.controller.js';
import importMappingsRouter from './importMappings.routes.js';
import importRunsRouter from './importRuns.routes.js';
import { importBodySchema, importEntityParamSchema, importIdParamSchema } from './import.service.js';

/**
 * /api/import
 *   POST /:entity          { rows: [{ rowNumber, values }], fileName?, duplicates?: { onWarn: 'skip' | 'create' },
 *                            headers?: string[], mapping?: { fieldKey: header }, mappingId? }
 *                          entity = organizations|contacts|products|leads|opportunities|tickets|quotations|
 *                          contracts|referrals|activities|sub-opportunities|documents. duplicates.onWarn (default 'skip'): a row matching
 *                          a Warn duplicate rule is skipped, or created anyway (audited); a Block rule fails the row.
 *                          Every import gets an ImportRun (DAT-04: Admin › Data › Import history, /api/admin/imports);
 *                          `mapping` is kept on it as a snapshot, `headers` only as their sha256 `headersKey`.
 *                          → 202 queued (poll the job) or 200 completed (no Redis; ≤ 500 rows run inline)
 *   POST /:entity/preview  same body with `match` (an update import): { counts: { create, update, unchanged, skip,
 *                          fail }, rows: [{ rowNumber, action, match?, reasons?, changes? }], changesListed } (DAT-04 PR C;
 *                          nothing written, duplicate rules not run; 30 per user per 10 minutes)
 *   /mappings              saved column mappings (DAT-04 PR E): see importMappings.routes.ts
 *   /runs                  the user's own imports and "Undo this import" for them (CRM-475): see importRuns.routes.ts
 *   GET  /jobs/:importId   → state, live counts (processed / created / failed / skipped / updated / unchanged), progress %
 *                          and per-row results: from the BullMQ job (owner), else from the ImportRun (owner or a Data
 *                          admin) once the job is gone (inline, older than a day, Redis down)
 *   POST /jobs/:importId/cancel → removes a queued import, or stops a running one before its next row (owner only)
 */
const router = Router();
// Sign-in first, so a stranger can't make the API read a large body (code review S5).
router.use(authenticate);
// Imports carry up to 5,000 rows, so they get a larger body limit than the API's default 1 MB.
router.use(express.json({ limit: '10mb' }));

// Saved column mappings (DAT-04 PR E), before `/:entity` so `POST /mappings` is not read as an entity.
router.use('/mappings', importMappingsRouter);
router.use('/runs', importRunsRouter);
router.get('/jobs/:importId', validateRequest({ params: importIdParamSchema }), importController.status);
router.post('/jobs/:importId/cancel', validateRequest({ params: importIdParamSchema }), importController.cancel);
// A preview reads every row's record: at most 30 per user in 10 minutes.
const previewLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:import-preview',
    max: 30,
    windowSeconds: 10 * 60,
    keyGenerator: (req) => String(req.user?.id ?? req.ip),
    message: 'Too many import previews. Wait a few minutes and try again.',
});
router.post('/:entity/preview', previewLimiter, validateRequest({ params: importEntityParamSchema, body: importBodySchema }), importController.preview);
router.post('/:entity', validateRequest({ params: importEntityParamSchema, body: importBodySchema }), importController.start);

export default router;
