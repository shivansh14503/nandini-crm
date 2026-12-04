import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { createCrudController } from '../shared/crud.js';
import { legacyCheckDuplicates } from '../duplicates/duplicate.adapters.js';
import { convertLead, previewLeadConversion } from './lead.conversion.js';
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

    /** Read-only: which organization / contact Convert would link (DAT-01 §8). Never cached: it reflects live records. */
    async convertPreview(req: Request, res: Response): Promise<void> {
        res.setHeader('Cache-Control', 'no-store');
        sendSuccess(res, await previewLeadConversion(String(req.params.id), req.body, requireUser(req)));
    },

    /** Deprecated (DAT-01): answered by the duplicate rules (`leads.mobile` / `.email`, or the contact ones). */
    async checkDuplicates(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await legacyCheckDuplicates(req.query, requireUser(req)));
    },
};
