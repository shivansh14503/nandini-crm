import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { idParamSchema } from '../../validators/common.js';
import { ticketEmailService } from '../email-to-ticket/emailToTicket.service.js';
import { registerRecordPdfRoute } from '../pdf/pdf.routes.js';
import { registerCrudRoutes } from '../shared/crud.js';
import { registerListQueryRoutes } from '../shared/listQuery/listEngine.js';
import { ticketController } from './ticket.controller.js';
import { ticketListQueries } from './ticket.listQuery.js';

/**
 * /api/tickets
 *   GET    /             ?page&limit&search&sortBy&sortOrder&ticketStatus&excludeStatus&ticketPriority&supportType
 *                         &supportMode&organizationId&contactId&assignedTo&mine&overdue&createdWithinDays
 *   POST   /query        { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card } → one page
 *   POST   /summary      { criteria, pill, groupBy, sumBy } → tab counts + card counts (ticket.listQuery.ts on shared/listQuery/listEngine.ts)
 *   POST   /export       query body + optional { ids } → every matching row (≤ 10,000) for the CSV (Export permission)
 *   POST   /ids          query body → ids of every matching row (≤ 10,000), for "Select all matching"
 *   GET    /:id
 *   GET    /:id/pdf      ?templateId&disposition=inline|attachment → application/pdf (default / chosen Ticket template;
 *                         30 renders/min/user; CRM-442)
 *   GET    /:id/emails   the ticket's emails (SVC-02 email to ticket: received ones and acknowledgements), oldest first
 *   POST   /             (Nature of Call must exist in the master)
 *   PUT    /:id          (partial; PATCH is an alias)
 *   DELETE /:id          (soft delete)
 *   POST   /bulk-delete  { ids }
 */
const router = Router();
router.use(authenticate);
// Before the CRUD routes, so `/:id` doesn't capture them.
registerListQueryRoutes(router, 'tickets', ticketListQueries);
router.get('/:id/emails', validateRequest({ params: idParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await ticketEmailService.list(String(req.params.id), requireUser(req)));
});
registerRecordPdfRoute(router, 'TICKET');
registerCrudRoutes(router, ticketController, 'tickets');

export default router;
