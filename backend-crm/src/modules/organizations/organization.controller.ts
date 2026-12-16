import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { createCrudController } from '../shared/crud.js';
import { organizationUniqueVerdict } from '../duplicates/duplicate.adapters.js';
import { organizationService } from './organization.service.js';

export const organizationController = {
    ...createCrudController(organizationService, { singular: 'Organization', plural: 'organizations' }),

    /**
     * Deprecated (DAT-01): the suggestions are the service's name ranking; the verdict (`exists`, `warning`, `action`,
     * `visible`) comes from the duplicate rules `organizations.legalName` / `.name` / `.gstNumber`.
     */
    async checkUnique(req: Request, res: Response): Promise<void> {
        const user = requireUser(req);
        const [{ suggestions }, verdict] = await Promise.all([organizationService.nameSuggestions(req.query), organizationUniqueVerdict(req.query, user)]);
        sendSuccess(res, { ...verdict, suggestions });
    },

    async updateStatusBulk(req: Request, res: Response): Promise<void> {
        const updated = await organizationService.updateStatusBulk(req.body, requireUser(req));
        sendSuccess(res, updated, `${updated.length} organization${updated.length === 1 ? '' : 's'} updated`);
    },
};
