import express, { Router, type Request } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { idParamSchema } from '../../validators/common.js';
import { pdfAssetController, pdfSavedItemController, pdfTemplateController, recordPdfHandler } from './pdfTemplate.controller.js';
import {
    activeBodySchema,
    assetKeyParamSchema,
    contextQuerySchema,
    discardDraftBodySchema,
    duplicateBodySchema,
    exportQuerySchema,
    fieldsQuerySchema,
    recordPdfQuerySchema,
    restoreBodySchema,
    startersQuerySchema,
    versionParamsSchema,
} from './pdfTemplate.validator.js';
import type { PdfModule } from './pdf.types.js';
import type { PdfModuleAdapter } from './contexts/contextTypes.js';

const admin = requireAdminArea('customization');
const perUser = (req: Request) => (req.user ? `user:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`);

/** Template documents can be large once JSON-encoded, so these routers parse with 2 MB, after sign-in (code review S5). */
const jsonBody = express.json({ limit: '2mb' });

/**
 * /api/pdf-templates   (mounted before the global 1 MB JSON parser)
 *   GET    /?module=QUOTATION&includeInactive     list without documents (any user; includeInactive honoured for the Customization area)
 *   GET    /fields?module=QUOTATION               field registry (incl. active custom fields) + line-item columns
 *   GET    /print-buttons                         { [module]: { label, tooltip } }: each module's Print / PDF button text
 *                                                  (any user; edited as setting pdf.printButtons, CRM-451)
 *   ── Customization admin area only ──
 *   GET    /starters?module=QUOTATION             starter gallery designs, built fresh (CRM-432)
 *   GET    /context?module&recordId?              record (or sample) context the builder canvas renders with
 *   POST   /preview { module, document, recordId? }   PDF of an unsaved document (rate-limited 20/min/user)
 *   GET    /:id                                   full template
 *   POST   /                                      create
 *   PUT    /:id      { version, ... }             update; 409 VERSION_CONFLICT when version is stale; system: isActive only;
 *                                                  `document` is saved as the draft (CRM-366)
 *   POST   /:id/publish { version, document?, note? }  the sent document (or the saved draft) prints from now on, as a new
 *                                                  version; 400 NOTHING_TO_PUBLISH when it matches the published one
 *   POST   /:id/discard-draft { version }         drops the unpublished changes
 *   GET    /:id/versions                          published versions, newest first (CRM-367)
 *   GET    /:id/versions/:versionNo               one version with its document
 *   POST   /:id/versions/:versionNo/restore { version, publish? }  into the draft, or published as the next version
 *   POST   /:id/duplicate { name? }
 *   GET    /:id/export?which=published|draft      the template as a file with its images inline (CRM-429)
 *   POST   /import   <template file>              new inactive template from a file (≤ 30 MB; 201 { template, imagesAdded, … })
 *   PATCH  /:id/active { isActive }               a module with no active template shows no Print / PDF button
 *   PUT    /:id/companies { companyIds }          Quotation template: the issuing companies that print with it (CRM-358)
 *   DELETE /:id                                   soft delete (not system)
 */
export const pdfTemplateRouter = Router();
pdfTemplateRouter.use(authenticate);
// A template file carries its images inline, so only the import takes up to 30 MB, parsed once the admin check passed.
pdfTemplateRouter.post('/import', admin, express.json({ limit: '30mb' }), pdfTemplateController.importFile);
pdfTemplateRouter.use(jsonBody);

const previewLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:pdf-preview',
    max: 20,
    windowSeconds: 60,
    keyGenerator: perUser,
    message: 'Too many previews. Please wait a moment and try again.',
});

// The service parses the list query itself (booleanQuery only accepts the raw 'true' / 'false' strings).
pdfTemplateRouter.get('/', pdfTemplateController.list);
pdfTemplateRouter.get('/fields', validateRequest({ query: fieldsQuerySchema }), pdfTemplateController.fields);
pdfTemplateRouter.get('/print-buttons', pdfTemplateController.printButtons);
pdfTemplateRouter.get('/starters', admin, validateRequest({ query: startersQuerySchema }), pdfTemplateController.starters);
pdfTemplateRouter.get('/context', admin, validateRequest({ query: contextQuerySchema }), pdfTemplateController.context);
pdfTemplateRouter.post('/preview', admin, previewLimiter, pdfTemplateController.preview);
pdfTemplateRouter.get('/:id', admin, validateRequest({ params: idParamSchema }), pdfTemplateController.get);
pdfTemplateRouter.post('/', admin, pdfTemplateController.create);
pdfTemplateRouter.put('/:id', admin, validateRequest({ params: idParamSchema }), pdfTemplateController.update);
pdfTemplateRouter.post('/:id/publish', admin, validateRequest({ params: idParamSchema }), pdfTemplateController.publish);
pdfTemplateRouter.post('/:id/discard-draft', admin, validateRequest({ params: idParamSchema, body: discardDraftBodySchema }), pdfTemplateController.discardDraft);
pdfTemplateRouter.get('/:id/versions', admin, validateRequest({ params: idParamSchema }), pdfTemplateController.listVersions);
pdfTemplateRouter.get('/:id/versions/:versionNo', admin, validateRequest({ params: versionParamsSchema }), pdfTemplateController.getVersion);
pdfTemplateRouter.post('/:id/versions/:versionNo/restore', admin, validateRequest({ params: versionParamsSchema, body: restoreBodySchema }), pdfTemplateController.restoreVersion);
pdfTemplateRouter.get('/:id/export', admin, validateRequest({ params: idParamSchema, query: exportQuerySchema }), pdfTemplateController.exportFile);
pdfTemplateRouter.post('/:id/duplicate', admin, validateRequest({ params: idParamSchema, body: duplicateBodySchema }), pdfTemplateController.duplicate);
pdfTemplateRouter.put('/:id/companies', admin, validateRequest({ params: idParamSchema }), pdfTemplateController.setCompanies);
pdfTemplateRouter.patch('/:id/active', admin, validateRequest({ params: idParamSchema, body: activeBodySchema }), pdfTemplateController.setActive);
pdfTemplateRouter.delete('/:id', admin, validateRequest({ params: idParamSchema }), pdfTemplateController.remove);

/**
 * /api/pdf-assets   (mounted before the global 1 MB JSON parser; uploads are base64 JSON ≤ 1 MB decoded)
 *   POST   /        { fileName, mimeType: image/png|jpeg|webp, data (base64), key? }   (admin)
 *   GET    /:key    the image, long-lived private cache                              (any signed-in user)
 *   DELETE /:key    blocked while a template references it                           (admin)
 */
export const pdfAssetRouter = Router();
pdfAssetRouter.use(authenticate);
pdfAssetRouter.use(jsonBody);

pdfAssetRouter.post('/', admin, pdfAssetController.upload);
pdfAssetRouter.get('/:key', validateRequest({ params: assetKeyParamSchema }), pdfAssetController.get);
pdfAssetRouter.delete('/:key', admin, validateRequest({ params: assetKeyParamSchema }), pdfAssetController.remove);

/**
 * /api/pdf-saved-items   (Customization admin area; mounted before the global 1 MB JSON parser)
 *   GET    /?module=QUOTATION     the module's library (newest first)
 *   POST   /  { module, name, content: { kind: 'section', section } | { kind: 'block', block }, synced? }
 *   PUT    /:id/sync { revision, content, templateId? }   synced item (CRM-431): new content, put into every other
 *                                  template that uses it (published ones get a new version); 409 SYNC_CONFLICT when stale
 *   DELETE /:id                    soft delete (templates keep their copies)
 */
export const pdfSavedItemRouter = Router();
pdfSavedItemRouter.use(authenticate);
pdfSavedItemRouter.use(jsonBody);
pdfSavedItemRouter.use(admin);

pdfSavedItemRouter.get('/', pdfSavedItemController.list);
pdfSavedItemRouter.post('/', pdfSavedItemController.create);
pdfSavedItemRouter.put('/:id/sync', validateRequest({ params: idParamSchema }), pdfSavedItemController.sync);
pdfSavedItemRouter.delete('/:id', validateRequest({ params: idParamSchema }), pdfSavedItemController.remove);

/**
 * `GET /:id/pdf?templateId&disposition=inline|attachment` for a module router (register before its `/:id`).
 * Rate-limited to 30 renders per minute per user. `adapter`: another kind of record printed with `module`'s templates
 * (sub-opportunities with the opportunity templates, CRM-474).
 */
export function registerRecordPdfRoute(router: Router, module: PdfModule, adapter?: PdfModuleAdapter): void {
    const limiter = createRateLimiter({
        keyPrefix: `ratelimit:pdf:${module.toLowerCase()}`,
        max: 30,
        windowSeconds: 60,
        keyGenerator: perUser,
        message: 'Too many PDF requests. Please wait a minute and try again.',
    });
    router.get('/:id/pdf', limiter, validateRequest({ params: idParamSchema, query: recordPdfQuerySchema }), recordPdfHandler(module, adapter));
}
