import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { currencyService } from './currency.service.js';

/**
 * Currencies and exchange rates (admin plan ORG-04, Jira CRM-291).
 *
 * /api/currencies (any signed-in user: the quotation form)
 *   GET  /             → { base: 'INR', currencies: [{ code, name, symbol, rate, rateOrigin, rateDate }], fetchedAt }:
 *                        INR, then the currencies Admin › Company Formats › Currencies offers, each with the rate a quotation starts with
 *
 * /api/admin/currencies (Company admin area) — Admin › Company Formats › Currencies. Nothing cached.
 *   GET  /             → { fetchedAt, lastAttemptAt, nextRefreshAt, sources: [...], currencies: [...] }: the fetched
 *                        rate of every catalog currency and how each source last answered
 *   POST /refresh      → the same, after fetching the rates now, with `outcome` (409 while no source is on)
 *   POST /test         { source } → that source's rates right now ({ ok, error, ms, rateDate, rates }); saves nothing
 *
 * What is offered, the sources, the refresh interval and fixed rates: the `company.currencies` company setting
 * (/api/admin/settings).
 */
export const currencyRouter = Router();
currencyRouter.use(authenticate);

currencyRouter.get('/', async (_req: Request, res: Response) => {
    sendSuccess(res, await currencyService.forQuotations());
});

export const currencyAdminRouter = Router();
currencyAdminRouter.use(authenticate);
currencyAdminRouter.use(requireAdminArea('company'));
currencyAdminRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

currencyAdminRouter.get('/', async (_req: Request, res: Response) => {
    sendSuccess(res, await currencyService.overview());
});

currencyAdminRouter.post('/refresh', async (_req: Request, res: Response) => {
    const result = await currencyService.refreshNow();
    sendSuccess(res, result, result.outcome.ok ? 'Exchange rates refreshed' : 'The exchange rates could not be fetched');
});

currencyAdminRouter.post('/test', async (req: Request, res: Response) => {
    sendSuccess(res, await currencyService.testSource(req.body));
});
