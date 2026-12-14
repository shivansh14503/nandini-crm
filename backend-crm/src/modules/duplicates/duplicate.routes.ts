import { Router, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { duplicateFinderService } from './duplicate.finder.js';
import { duplicateService } from './duplicate.service.js';

/**
 * /api/duplicates (DAT-01, Jira CRM-258; finder DAT-02, Jira CRM-260; docs/api-plan.md §2.9). Values travel in POST
 * bodies so phone numbers and emails stay out of URLs and access logs; nothing is cached (`no-store`).
 *   POST   /check              { module, recordId?, values, excludeRecords? } → { matches, ackToken, expiresAt, normalised }
 *                              (signed-in users; the service checks the module role, as for a save)
 *   GET    /rule-fields        ?module= → { fields: [{ key, label, custom, valueType? }] }: the fields the module's enabled rules are on (CRM-462)
 * Duplicate finder, Admin › Data › Duplicates only (admin area Data; the services check it again):
 *   GET    /finder-rules       ?module= (leads | contacts | organizations) → { rules, phoneBackfillPending }
 *   POST   /groups             { module, ruleId, cursor?, limit? (1–50, 25) } → { groups, nextCursor, hiddenByDismissal, view }
 *   POST   /dismissals         { module, kind: 'pair', ids (2–25), ruleId? } | { module, kind: 'value', ruleId, value } → { created }
 *   GET    /dismissals         ?module=&cursor= → { items, nextCursor }
 *   DELETE /dismissals/:id     → 204
 */
const router = Router();
router.use(authenticate);
router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.post('/check', async (req: Request, res: Response) => {
    sendSuccess(res, await duplicateService.check(req.body, requireUser(req)));
});

router.get('/rule-fields', async (req: Request, res: Response) => {
    sendSuccess(res, await duplicateService.ruleFields(req.query, requireUser(req)));
});

const dataAdmin = requireAdminArea('data');

router.get('/finder-rules', dataAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await duplicateFinderService.finderRules(req.query, requireUser(req)));
});

router.post('/groups', dataAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await duplicateFinderService.listGroups(req.body, requireUser(req)));
});

router.post('/dismissals', dataAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await duplicateFinderService.dismiss(req.body, requireUser(req)));
});

router.get('/dismissals', dataAdmin, async (req: Request, res: Response) => {
    sendSuccess(res, await duplicateFinderService.listDismissals(req.query, requireUser(req)));
});

router.delete('/dismissals/:id', dataAdmin, async (req: Request, res: Response) => {
    await duplicateFinderService.undismiss(String(req.params.id), requireUser(req));
    res.status(StatusCodes.NO_CONTENT).end();
});

export default router;
