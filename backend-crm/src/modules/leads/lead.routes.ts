import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { idParamSchema } from '../../validators/common.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { leadListQueries } from './lead.listQuery.js';
import { leadController } from './lead.controller.js';

/**
 * /api/leads
 *   GET    /             ?page&limit&search&sortBy&sortOrder&status&excludeStatus&leadType&rating&leadSource
 *                         &organizationName&assignedTo&mine&nextFollowupDate&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → pill counts + card counts (lead.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /check-duplicates ?mobile&emails&excludeId&excludeType  (informational; never blocks a save)
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Lead template;
 *                         30 renders/min/user; CRM-442)
 *   POST   /
 *   PUT    /:id          (partial; PATCH is an alias; status can't be set to/from Converted here)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 *   POST   /:id/convert/preview  { organizationName?, existingOrganizationId?, contactMobile?, existingContactId? }
 *                         → { organization, contact, contactCandidates }: what Convert would link (read-only, DAT-01)
 *   POST   /:id/convert  ConvertLeadFormValues → LeadConversionResult (atomic)
 * Save side effect (Calendar Phase 2 P2-4, switch `followUpActivities`): every write keeps the lead's follow-up
 * activity in line in the same transaction (create / re-align / complete with the recorded response / cancel when
 * closed or deleted; Convert moves it to the new opportunity). See activities/activity.followUp.ts.
 */
const router = Router();
router.use(authenticate);

// Before the CRUD routes so `/check-duplicates` isn't captured by `/:id`.
router.get('/check-duplicates', leadController.checkDuplicates);
// Server-side list (performance point 1, CRM-152): POST because the Filter dialog criteria are a JSON object.
registerListQueryRoutes(router, 'leads', leadListQueries);
// What Convert would link, for the Convert Lead screen (read-only; Leads › Edit, like the lead check of Convert itself).
router.post('/:id/convert/preview', requirePermission('leads', 'edit'), validateRequest({ params: idParamSchema }), leadController.convertPreview);
// Convert edits the lead and creates an opportunity (Admin › Roles: Leads › Edit and Opportunities › Create).
router.post(
    '/:id/convert',
    requirePermission('leads', 'edit'),
    requirePermission('opportunities', 'create'),
    validateRequest({ params: idParamSchema }),
    leadController.convert,
);
registerRecordPdfRoute(router, 'LEAD');
registerCrudRoutes(router, leadController, 'leads');

export default router;
