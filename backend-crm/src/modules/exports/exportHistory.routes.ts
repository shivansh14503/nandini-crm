import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { exportHistoryService } from './exportHistory.service.js';

/**
 * /api/admin/exports (Data admin area only) — Admin › Data › Export history (DAT-05 PR A, Jira CRM-262): every list
 * export, read from its audit entry. Nothing is cached (`no-store`).
 *   GET / ?module=&user=&from=&to=&truncated=&cursor=&limit= (≤ 100, default 25) → { items: ExportHistoryItem[], nextCursor }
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

export default router;
