import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdmin } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { mergeFieldsService } from './mergeFields.service.js';

/**
 * /api/admin/merge-fields   (merge field catalog and preview, admin plan F-04; any admin area, for the text editors)
 *   GET  /:module            MergeCatalog: the `{{…}}` fields a module's texts can use, grouped (record, related
 *                            records, owner, sender, company, system). `general` = texts without a record.
 *   POST /:module/preview    { text, recordId? } → { text, unknown, empty }: the text filled from the record (as the
 *                            signed-in admin, 404 / 403 like opening it), or from sample values without one.
 */
const router = Router();
router.use(authenticate, requireAdmin);

router.get('/:module', async (req: Request, res: Response) => {
    sendSuccess(res, await mergeFieldsService.getCatalog(req.params));
});

router.post('/:module/preview', async (req: Request, res: Response) => {
    sendSuccess(res, await mergeFieldsService.preview(req.params, req.body, requireUser(req)));
});

export default router;
