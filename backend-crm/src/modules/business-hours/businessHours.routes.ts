import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { previewBusinessHours } from './businessHours.service.js';

/**
 * /api/admin/business-hours (Company admin area) — Admin › Company › Business hours (ORG-02, Jira CRM-264).
 *   POST /preview { hours? } → open now, closes at / next opening, 4 business hours and 2 business days from now, and
 *                              the next 14 days, for the saved hours or the unsaved `hours` on screen.
 * The hours themselves: the `company.businessHours` company setting (/api/admin/settings).
 */
const router = Router();
router.use(authenticate);
router.use(requireAdminArea('company'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.post('/preview', async (req: Request, res: Response) => {
    sendSuccess(res, await previewBusinessHours(req.body));
});

export default router;
