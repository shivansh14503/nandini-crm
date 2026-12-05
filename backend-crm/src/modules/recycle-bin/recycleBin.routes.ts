import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { recycleBinService } from './recycleBin.service.js';

/**
 * /api/admin/recycle-bin (Data admin area only) — Admin › Data › Recycle bin (DAT-06, Jira CRM-263). Nothing cached.
 *   GET  /?module=&search=&deletedBy=&page=&limit= (≤ 100) → { items, total, page, limit, purgeAfterDays }
 *   GET  /counts                                    → { [module]: number }
 *   POST /restore { module, ids (≤ 100) }           → { restored: id[], failed: { id, message, code }[] }
 * How long records stay: the `data.recycleBin` company setting (/api/admin/settings).
 */
const router = Router();
router.use(authenticate);
router.use(requireAdminArea('data'));
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await recycleBinService.list(req.query));
});

router.get('/counts', async (_req: Request, res: Response) => {
    sendSuccess(res, await recycleBinService.counts());
});

router.post('/restore', async (req: Request, res: Response) => {
    const outcome = await recycleBinService.restore(req.body, requireUser(req));
    sendSuccess(res, outcome, outcome.failed.length ? 'Some records could not be restored' : 'Records restored');
});

export default router;
