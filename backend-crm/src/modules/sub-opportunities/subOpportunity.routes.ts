import { Router, type Request, type Response } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendPaginated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { idParamSchema } from '../../validators/common.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { subOpportunityPdfAdapter } from '../pdf/contexts/subOpportunityContext.js';
import { subOpportunityService } from './subOpportunity.service.js';

/**
 * /api/sub-opportunities (CRM-472). Opportunities permissions; access follows the parent opportunity's row-level access.
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status=Draft,Invoiced&opportunityId → list rows (parent's
 *                         number, name, organization; never in the Opportunities list)
 *   GET    /:id          the record, its lines and the parent's details (live while Draft, frozen once Invoiced)
 *   PUT    /:id          { lineItems?: [{ parentLineItemId, quantity, tallySerialNo?, description?, note? }], invoiceNo?,
 *                         invoiceDate? } Draft only (PATCH alias). 400 line problems · 409 OVER_BILLED · 409 NOT_DRAFT
 *   POST   /:id/invoice  { invoiceNo?, invoiceDate? } Draft → Invoiced (both needed by then; details frozen)
 *   POST   /:id/cancel   { cancellationReason } Invoiced → Cancelled (its lines can be billed again)
 *   DELETE /:id          Draft only (soft delete)
 *   GET    /:id/pdf      ?templateId&disposition  printed with the opportunity PDF templates (CRM-474)
 * Made from the parent: POST /api/opportunities/:id/sub-opportunities; the parent's Billing summary:
 * GET /api/opportunities/:id/billing (opportunity.routes.ts).
 */
const router = Router();
router.use(authenticate);
const withId = validateRequest({ params: idParamSchema });

router.get('/', requirePermission('opportunities', 'view'), async (req, res) => {
    sendPaginated(res, await subOpportunityService.list(req.query, requireUser(req)));
});
// Printed with the opportunity templates: the parent's details with this one's lines, totals and Invoice No (CRM-474).
router.use('/:id/pdf', requirePermission('opportunities', 'view'));
registerRecordPdfRoute(router, 'OPPORTUNITY', subOpportunityPdfAdapter);
router.get('/:id', requirePermission('opportunities', 'view'), withId, async (req, res) => {
    sendSuccess(res, await subOpportunityService.getById(String(req.params.id), requireUser(req)));
});
const update = async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    sendSuccess(res, await subOpportunityService.update(String(req.params.id), body, requireUser(req)), 'Sub-opportunity updated successfully');
};
router.put('/:id', requirePermission('opportunities', 'edit'), withId, update);
router.patch('/:id', requirePermission('opportunities', 'edit'), withId, update);
router.post('/:id/invoice', requirePermission('opportunities', 'edit'), withId, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    sendSuccess(res, await subOpportunityService.markInvoiced(String(req.params.id), body, requireUser(req)), 'Sub-opportunity marked as invoiced');
});
router.post('/:id/cancel', requirePermission('opportunities', 'edit'), withId, async (req, res) => {
    sendSuccess(res, await subOpportunityService.cancel(String(req.params.id), req.body, requireUser(req)), 'Sub-opportunity cancelled');
});
router.delete('/:id', requirePermission('opportunities', 'delete'), withId, async (req, res) => {
    const id = String(req.params.id);
    await subOpportunityService.remove(id, requireUser(req));
    sendSuccess(res, { id }, 'Sub-opportunity deleted successfully');
});

export default router;
