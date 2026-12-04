import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { duplicateService } from './duplicate.service.js';

/**
 * /api/admin/duplicate-rules (Data admin area only) — Admin › Data › Duplicate Rules (DAT-01, Jira CRM-258). The rules
 * themselves are the `data.duplicateRules` setting (GET / PUT / DELETE /api/admin/settings/data.duplicateRules).
 *
 *   POST /test { module, values, rules? } → { normalised, matches }: the matches `values` would get under `rules` (the
 *              page's draft list of that module; the saved rules without it), every action, matches the admin can't
 *              open redacted. Invalid draft rules → 400 with `rules.<index>.<field>` paths.
 */
const router = Router();
router.use(authenticate, requireAdminArea('data'));

router.post('/test', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await duplicateService.testRules(req.body, requireUser(req)));
});

export default router;
