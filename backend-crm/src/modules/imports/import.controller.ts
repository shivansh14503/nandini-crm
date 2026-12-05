import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import type { z } from 'zod';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { assertPermission, type PermissionModule } from '../shared/accessControl.js';
import type { ImportEntity } from './import.processor.js';
import { importService, type importBodySchema } from './import.service.js';

/** The Admin › Roles module each import entity fills. */
const IMPORT_PERMISSION_MODULE: Record<ImportEntity, PermissionModule> = {
    organizations: 'organizations',
    contacts: 'contacts',
    products: 'products',
    leads: 'leads',
    opportunities: 'opportunities',
    tickets: 'tickets',
    'partner-companies': 'partnerCompanies',
    quotations: 'quotations',
    contracts: 'contracts',
    referrals: 'referrals',
    activities: 'activities',
};

export const importController = {
    /** POST /api/import/:entity → 202 { status: 'queued', importId } or 200 { status: 'completed', result }. */
    async start(req: Request, res: Response): Promise<void> {
        const entity = req.params.entity as ImportEntity;
        const user = requireUser(req);
        const body = req.body as z.infer<typeof importBodySchema>;
        const module = IMPORT_PERMISSION_MODULE[entity];
        // Admin › Roles: the module's Import permission; Create when rows may add records (every add import, and an
        // update import with "Also add rows that match no record"); Edit for an update import (DAT-04 PR B; each
        // matched record's own edit access is checked by the matching and the module's service).
        assertPermission(user, module, 'import');
        if (!body.match || body.match.addUnmatched) assertPermission(user, module, 'create');
        if (body.match) assertPermission(user, module, 'edit');
        const outcome = await importService.start(entity, body, user);
        if (outcome.status === 'queued') {
            sendSuccess(res, outcome, `Import of ${outcome.total} rows queued`, StatusCodes.ACCEPTED);
        } else {
            const { created, updated, unchanged, failed, skipped } = outcome.result;
            const unmatched = skipped.filter((s) => s.kind === 'unmatched').length;
            const duplicates = skipped.length - unmatched;
            const notes = [
                failed.length ? `${failed.length} failed` : '',
                duplicates ? `${duplicates} skipped as possible duplicates` : '',
                unmatched ? `${unmatched} skipped with no matching record` : '',
            ].filter(Boolean);
            const done = body.match ? `Updated ${updated}${unchanged ? ` (${unchanged} unchanged)` : ''}${created ? ` and added ${created}` : ''}` : `Imported ${created}`;
            sendSuccess(res, outcome, `${done} of ${outcome.result.total} rows${notes.length ? ` (${notes.join(', ')})` : ''}`);
        }
    },

    /** GET /api/import/jobs/:importId */
    async status(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await importService.status(String(req.params.importId), requireUser(req)));
    },

    /** POST /api/import/jobs/:importId/cancel */
    async cancel(req: Request, res: Response): Promise<void> {
        const status = await importService.cancel(String(req.params.importId), requireUser(req));
        sendSuccess(res, status, status.state === 'cancelled' ? 'Import cancelled' : 'Cancelling import');
    },
};
