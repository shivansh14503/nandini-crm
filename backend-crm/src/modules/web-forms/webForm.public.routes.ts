import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { publicLimiter, retryAfterHeader } from '../../middlewares/publicRateLimit.js';
import { normalizeIp } from '../../services/auditContext.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { SLUG_PATTERN } from '../../utils/publicSlug.js';
import { WEB_FORM_RATE_LIMITS, webFormPublicService } from './webForm.public.js';

/**
 * /api/public/web-forms: the web form page's API (SAL-05, Jira CRM-287). **No sign-in**: mounted on its own, before the
 * app's global body parser, with a 16 KB JSON limit; every answer is `Cache-Control: no-store` and `X-Robots-Tag:
 * noindex`. Rate limits per IP (every request) and per form (real attempts only), as the booking pages.
 *
 *   GET  /:slug         → { slug, title, intro, submitLabel, consentText, fields: [{ key, label, type, required,
 *                          placeholder, hint, options }], token }                                     60 / min / IP
 *   POST /:slug/submit  { token, website (honeypot, must be empty), values: { <field key>: value }, consent?, pageUrl?,
 *                          referrer?, utm?: { source, medium, campaign, term, content } } → { message }
 *                                                                      10 / hour / IP, 300 / hour / form
 *                        400 VALIDATION_ERROR (errors on ['values', key] or ['consent']), 400 FORM_EXPIRED (a load
 *                        token that is malformed or over 24 h old). A filled honeypot, or a submission under 3 s after
 *                        loading, gets the usual { message } and nothing is stored.
 * Every route: 404 NOT_FOUND (one message) for a missing or switched-off form; 429 RATE_LIMITED.
 */
const router = Router();

router.use(express.json({ limit: '16kb' }));
router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
});

const limiters = {
    view: publicLimiter('ratelimit:web-form-view', WEB_FORM_RATE_LIMITS.viewPerIp),
    submit: publicLimiter('ratelimit:web-form-submit-ip', WEB_FORM_RATE_LIMITS.submitPerIp),
};

/** A malformed slug is the same 404 as a missing form (no read, no hint). */
function checkSlug(req: Request, _res: Response, next: NextFunction): void {
    if (!SLUG_PATTERN.test(String(req.params.slug ?? ''))) return next(HttpError.notFound('This form doesn’t exist or is no longer available.'));
    next();
}

router.get('/:slug', limiters.view, checkSlug, async (req: Request, res: Response) => {
    sendSuccess(res, await webFormPublicService.view(String(req.params.slug)));
});

router.post('/:slug/submit', limiters.submit, checkSlug, async (req: Request, res: Response) => {
    const result = await webFormPublicService.submit(String(req.params.slug), req.body, {
        requestId: (req as Request & { id?: string }).id,
        ipAddress: normalizeIp(req.ip),
        userAgent: req.get('user-agent')?.slice(0, 400),
    });
    sendSuccess(res, result, 'Sent');
});

router.use(retryAfterHeader);

export default router;
