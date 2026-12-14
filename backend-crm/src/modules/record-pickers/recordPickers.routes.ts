import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { loadRecordPickerSettings } from './recordPickers.setting.js';

/**
 * /api/record-pickers (any signed-in user; Jira CRM-496). The settings themselves are the company setting
 * `customization.recordPickers` (/api/admin/settings, Customization area).
 *   GET /settings → { showRecent, resultLimit }: what every form's record picker shows
 *
 * A picker's rows come from its module's list routes: `POST /<module>/lookup/recent` (recently viewed) and
 * `POST /<module>/lookup` (a search, `limit` = resultLimit); `POST /<module>/lookup/picked` records a pick.
 */
export const recordPickersRouter = Router();
recordPickersRouter.use(authenticate);

recordPickersRouter.get('/settings', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await loadRecordPickerSettings());
});
