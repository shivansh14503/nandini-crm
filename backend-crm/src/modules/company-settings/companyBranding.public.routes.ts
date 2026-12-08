import { Router, type Request, type Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse.js';
import { companySettingsService } from './companySettings.service.js';

/**
 * /api/public/company — the company logo without sign-in (ORG-01): the sign-in page, the app header and emails show it.
 *   GET /branding → { logoUrl }: the logo's app path with its version (`/api/public/company/logo?v=…`), '' for the
 *                   built-in logo
 *   GET /logo     → the image (404 while none is uploaded). With the current `?v=` it is cached for a year (a new upload
 *                   changes the version); otherwise for a minute. Any origin may embed it (email clients).
 */
const router = Router();

router.get('/branding', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-cache');
    sendSuccess(res, await companySettingsService.branding());
});

router.get('/logo', async (req: Request, res: Response) => {
    const logo = await companySettingsService.logo();
    if (!logo) {
        res.status(404).setHeader('Cache-Control', 'no-cache').end();
        return;
    }
    res.setHeader('Content-Type', logo.mimeType);
    res.setHeader('Cache-Control', req.query.v === logo.version ? 'public, max-age=31536000, immutable' : 'public, max-age=60');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(logo.data);
});

export default router;
