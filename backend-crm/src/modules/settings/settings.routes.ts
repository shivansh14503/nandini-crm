import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdmin } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import './settings.catalog.js';
import { settingsService } from './settings.service.js';

/**
 * /api/admin/settings   (company settings of the settings registry, admin plan F-01; any admin area to reach the router,
 *                        then each setting needs its own admin area: 403 otherwise, SEC-10)
 *   GET    /?area=<adminArea>   SettingDto[]: every registered setting of the areas the caller holds (of one admin area:
 *                               403 when they don't hold it) with value, isDefault, version
 *   GET    /:key                SettingDto (404 for a key nobody registered, 403 for one of an area not held)
 *   PUT    /:key                { value, clientVersion }  → SettingDto. value is validated by the setting's schema (400
 *                               with `value.<field>` paths); clientVersion is the version the screen showed (null when
 *                               it showed the default): 409 SETTING_VERSION_CONFLICT when someone saved since.
 *   DELETE /:key                { clientVersion }  back to the default → SettingDto (same 409)
 */
const router = Router();
router.use(authenticate, requireAdmin);

router.get('/', async (req: Request, res: Response) => {
    sendSuccess(res, await settingsService.list(req.query, requireUser(req)));
});

router.get('/:key', async (req: Request, res: Response) => {
    sendSuccess(res, await settingsService.get(req.params, requireUser(req)));
});

router.put('/:key', async (req: Request, res: Response) => {
    sendSuccess(res, await settingsService.save(req.params, req.body, requireUser(req)), 'Setting saved');
});

router.delete('/:key', async (req: Request, res: Response) => {
    sendSuccess(res, await settingsService.reset(req.params, req.body, requireUser(req)), 'Setting reset to its default');
});

export default router;
