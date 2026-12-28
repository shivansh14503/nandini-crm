import { Router, type Request, type Response } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendPaginated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { bulkIdsSchema, idParamSchema } from '../../validators/common.js';
import { subOpportunityService } from './subOpportunity.service.js';

/**
 * /api/sub-opportunities (CRM-472). Sub-opportunities permissions (CRM-639), checked on the parent opportunity's owner
 * and creator.
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status=In Process,Closed Won&opportunityId → list rows
 *                         (parent's number, name, organization; never in the Opportunities list)
 *   GET    /:id          the record, its lines and the parent's details (live while In Process, frozen once Closed Won)
 *   PUT    /:id          { lineItems?: [{ parentLineItemId, quantity? | amount?, tallySerialNo?, description?, note? }],
 *                         invoiceNo?, invoiceDate? } In Process only (PATCH alias). 400 line problems · 409 OVER_BILLED ·
 *                         409 NOT_IN_PROCESS
 *   POST   /:id/close-won  { sendForApproval? } In Process → Closed Won (details frozen; its Invoice No and Date may still
 *                         be empty, CRM-707). 409 APPROVAL_REQUIRED (approval.reasons) while the opportunity needs approval to
 *                         be Closed Won; sendForApproval sends it, and this one stays In Process (CRM-700)
 *   DELETE /:id          to the recycle bin, In Process or Closed Won (CRM-693); what it billed can be billed again
 *   POST   /bulk-delete  { ids } → { deleted, ids, notFound } (Delete and Bulk action)
 * No print (CRM-618), no cancel (CRM-624).
 * Made from the parent: POST /api/opportunities/:id/sub-opportunities; the parent's Billing summary:
 * GET /api/opportunities/:id/billing (opportunity.routes.ts).
 */
const router = Router();
router.use(authenticate);
const withId = validateRequest({ params: idParamSchema });

router.get('/', requirePermission('sub-opportunities', 'list'), async (req, res) => {
    sendPaginated(res, await subOpportunityService.list(req.query, requireUser(req)));
});
router.get('/:id', requirePermission('sub-opportunities', 'view'), withId, async (req, res) => {
    sendSuccess(res, await subOpportunityService.getById(String(req.params.id), requireUser(req)));
});
const update = async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    sendSuccess(res, await subOpportunityService.update(String(req.params.id), body, requireUser(req)), 'Sub-opportunity updated successfully');
};
router.put('/:id', requirePermission('sub-opportunities', 'edit'), withId, update);
router.patch('/:id', requirePermission('sub-opportunities', 'edit'), withId, update);
router.post('/:id/close-won', requirePermission('sub-opportunities', 'edit'), withId, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const saved = await subOpportunityService.markClosedWon(String(req.params.id), body, requireUser(req));
    sendSuccess(res, saved, saved.parentSentForApproval ? 'Opportunity sent for approval' : 'Sub-opportunity marked as Closed Won');
});
router.post('/bulk-delete', requirePermission('sub-opportunities', 'delete'), requirePermission('sub-opportunities', 'bulk'), validateRequest({ body: bulkIdsSchema }), async (req, res) => {
    const result = await subOpportunityService.bulkRemove((req.body as { ids: string[] }).ids, requireUser(req));
    sendSuccess(res, result, `${result.deleted} ${result.deleted === 1 ? 'sub-opportunity' : 'sub-opportunities'} deleted`);
});
router.delete('/:id', requirePermission('sub-opportunities', 'delete'), withId, async (req, res) => {
    const id = String(req.params.id);
    await subOpportunityService.remove(id, requireUser(req));
    sendSuccess(res, { id }, 'Sub-opportunity deleted successfully');
});

export default router;
