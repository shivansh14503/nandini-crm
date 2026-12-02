import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { companyService } from './company.service.js';
import { companySettingsService } from './companySettings.service.js';

/**
 * /api/company-settings: the company's own details (Admin › Company Details).
 *   GET /   (any signed-in user) { companyState, updatedBy, updatedAt }; companyState '' while not set
 *
 *   (Company admin area only)
 *   PUT /   { companyState }: an Indian state or union territory by name or ISO code ('' clears it). Line items charge
 *           IGST to customers in another state and CGST + SGST within it; records saved without a company state take
 *           the split when it is first set.
 */
const router = Router();
const companyAdmin = requireAdminArea('company');

router.get('/', authenticate, async (_req: Request, res: Response) => {
    sendSuccess(res, await companySettingsService.get());
});

router.put('/', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companySettingsService.save(req.body, requireUser(req)), 'Company details saved');
});

router.get('/companies', authenticate, async (_req: Request, res: Response) => {
    sendSuccess(res, await companyService.list());
});

router.post('/companies', authenticate, companyAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await companyService.create(req.body, requireUser(req)), 'Company added', 201);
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
