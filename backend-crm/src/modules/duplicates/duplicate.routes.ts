import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { duplicateService } from './duplicate.service.js';

/**
 * /api/duplicates (DAT-01, Jira CRM-258)
 *   POST /check  { module, recordId?, values: { field: string | string[] } (≤ 10 fields), excludeRecords?: [{ module, id }] (≤ 5) }
 *                → { matches, ackToken, expiresAt, normalised }: what the save would find, every action (Block / Warn /
 *                Allow), matches the caller can't open redacted. 403 without Create (or Edit, with recordId) on the
 *                module; with recordId 404 / 403 unless the caller may edit that record. A POST, so phone numbers and
 *                emails stay out of URLs and access logs. Never cached.
 */
const router = Router();
router.use(authenticate);

router.post('/check', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await duplicateService.check(req.body, requireUser(req)));
});

export default router;
