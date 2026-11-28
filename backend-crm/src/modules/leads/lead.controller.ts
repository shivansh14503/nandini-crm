import type { Request, Response } from 'express';
import { sendPaginated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { createCrudController } from '../shared/crud.js';
import { convertLead } from './lead.conversion.js';
import { leadListQueries } from './lead.listQuery.js';
import { leadService } from './lead.service.js';

export const leadController = {
    ...createCrudController(leadService, { singular: 'Lead', plural: 'leads' }),

    async convert(req: Request, res: Response): Promise<void> {
        const result = await convertLead(String(req.params.id), req.body, requireUser(req));
        if (!result.opportunity) {
            sendSuccess(res, result, 'Lead converted without an opportunity');
            return;
        }
        const shown = (await shownNumberModules()).has('opportunity');
        sendSuccess(res, result, shown ? `Lead converted to opportunity ${result.opportunity.opportunityCode}` : 'Lead converted to opportunity');
    },

    /** Server-side list: one page for the list's filters, pill, card, search and sort (lead.listQuery.ts). */
    async query(req: Request, res: Response): Promise<void> {
        sendPaginated(res, await leadListQueries.query(req.body, requireUser(req)));
    },

    async summary(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await leadListQueries.summary(req.body, requireUser(req)));
    },

    async exportRows(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await leadListQueries.exportRows(req.body, requireUser(req)));
    },

    async ids(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await leadListQueries.ids(req.body, requireUser(req)));
    },

    async checkDuplicates(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await leadService.checkDuplicates(req.query));
    },
};
