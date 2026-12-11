import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { pdfAssetService } from '../pdf/pdfAsset.service.js';
import { companyService } from './company.service.js';
import { companySettingsService } from './companySettings.service.js';

/**
 * /api/company-settings: the company's own details (Admin › Company Details).
 *   GET /   (any signed-in user) { companyState, fyStartMonth, timeZone, logo: { url, fileName, updatedAt } | null,
 *           updatedBy, updatedAt }; companyState '' while not set (it follows the principal company's State)
 *
 *   (Company admin area only)
 *   PUT    /      { fyStartMonth: 1-12 } (ORG-01): the month the financial year starts
 *   PUT    /logo  { fileName, mimeType: image/png | image/jpeg | image/webp, data: base64 } (≤ 1 MB): the company logo
 *   DELETE /logo  back to the built-in logo
 *   Companies (principal and branches): see below.
 * The logo itself is served without sign-in at /api/public/company/logo (companyBranding.public.routes.ts).
 */
const router = Router();
const companyAdmin = requireAdminArea('company');

router.get('/', authenticate, async (_req: Request, res: Response) => {
    sendSuccess(res, await companySettingsService.get());
});

router.put('/', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companySettingsService.save(req.body, requireUser(req)), 'Company details saved');
});

router.put('/logo', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companySettingsService.saveLogo(req.body, requireUser(req)), 'Logo saved');
});

router.delete('/logo', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companySettingsService.removeLogo(requireUser(req)), 'Logo removed');
});

router.get('/companies', authenticate, async (_req: Request, res: Response) => {
    sendSuccess(res, await companyService.list());
});

router.post('/companies', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companyService.create(req.body, requireUser(req)), 'Company added', 201);
});

router.post('/companies/images', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await pdfAssetService.upload(req.body, requireUser(req)), 'Image uploaded', 201);
});

router.put('/companies/:id', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companyService.update(String(req.params.id), req.body, requireUser(req)), 'Company saved');
});

router.patch('/companies/:id/status', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companyService.setActive(String(req.params.id), req.body, requireUser(req)), 'Company saved');
});

router.post('/companies/:id/make-principal', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companyService.makePrincipal(String(req.params.id), requireUser(req)), 'Principal company changed');
});

export default router;
