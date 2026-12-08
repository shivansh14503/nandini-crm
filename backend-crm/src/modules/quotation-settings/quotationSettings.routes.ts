import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { quotationSettingsService } from './quotationSettings.service.js';

/**
 * /api/quotation-settings (SAL-01): what new opportunities and quotations start with.
 *   GET / (any signed-in user) → { roundOff, companies: [{ companyId, companyName, pdfTemplateId, validationPeriod,
 *         termsTemplate, paymentTerms }] }: active companies with a default, as current option values.
 * Admins change it with PUT /api/admin/settings/sales.quotationSettings (settings registry, Sales setup area).
 */
const router = Router();

router.get('/', authenticate, async (_req: Request, res: Response) => {
    sendSuccess(res, await quotationSettingsService.get());
});

export default router;
