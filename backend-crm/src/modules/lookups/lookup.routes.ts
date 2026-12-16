import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { prisma } from '../../config/prisma.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { findTaxIdHolders } from '../shared/taxIdentifiers.js';
import { lookupService, taxIdHoldersQuerySchema } from './lookup.service.js';
import { recordTargets } from './recordTargets.js';
import { assertPermission, canDo } from '../shared/accessControl.js';
import { organizationTallySerials } from '../opportunities/opportunity.tallySerials.js';
import { z } from 'zod';
import { checkEmailForForm } from '../email-verification/emailVerification.service.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';

/**
 * /api/lookups (cached in Redis where noted in lookup.service.ts)
 *   GET /users               ?includeInactive         → CrmUser[]
 *   GET /organizations       ?search&limit&customerType&match=any|name&similar → compact organizations the caller may
 *                             view (Organizations › View scope; similar: same / similar legal names after the contains
 *                             matches)
 *   GET /contacts            ?search&limit&organizationId&organizationName&pickable&match → compact contacts the
 *                             caller may view (Contacts › View scope), with leftJob; id + name together also match
 *                             contacts tied to that organization by name only
 *   GET /opportunities       ?search&limit&organizationId&organizationName&salesStage&match → compact opportunities the caller
 *                             may view (Opportunities › View scope), with their picker label (CRM-153)
 *   GET /products            ?search&limit&productCategory&productCategories (csv)&match (active products) | &ids (csv ≤ 100) | &name (exact)
 *                             | &anyStatus=true: any status | &contractCreate=true: Contract Create = Yes only (CRM-458; each with its contractTitle, CRM-466)
 *                             → compact products with description and status (catalogue: any signed-in user)
 *   GET /tally-serials       ?organizationId → OrganizationTallySerialDto[]: every Tally serial linked to the organization,
 *                             each once: stored from its Closed Won deals, on its deals' line items, its contracts' and
 *                             development projects' (CRM-392/393/448/569; the Tally Serial No suggestions on line items,
 *                             contracts and dev projects). Opportunities, Contracts or Development Projects › View.
 *   GET /record-targets      ?module&search&limit → { id, code, label, detail }[]: live records of any module with a
 *                             record page the caller may view, by number prefix or name (Record link fields, CRM-397)
 *   GET /nature-of-calls                              → NatureOfCallItem[]
 *   GET /address-master      ?country=IN              → { countries, subdivisions }
 *   GET /cities              ?country=IN&state=IN-DL&search&limit → CityLookupDto[] (searches not cached)
 *   GET /form-configs        ?includeInactive         → { categories, fieldsByModule, moduleTabs }
 *   GET /tax-id-holders      ?owner&gstNumber&panNumber&excludeId → TaxIdHolder[] with action (block | warn) and visible
 *                             (live, never cached; deprecated: answered by the duplicate rules `<owner>.gstNumber` / `.pan`)
 *   GET /email-check         ?email                   → EmailCheckResult (stored result of an address already saved on any record, else free checks + mailbox check; rate limited)
 */
const router = Router();
router.use(authenticate);

const handler = (load: (query: unknown, user: AuthUser) => Promise<unknown>) => async (req: Request, res: Response) => {
    sendSuccess(res, await load(req.query, requireUser(req)));
};

// The whole directory (names for every stored username), each user marked for the caller's assignment rules (SEC-07).
router.get('/users', handler((q, user) => lookupService.users(q, user)));
// Record lookups: only the records the caller may view in that module (CRM-153).
router.get('/organizations', handler((q, user) => lookupService.organizations(q, user)));
router.get('/contacts', handler((q, user) => lookupService.contacts(q, user)));
router.get('/opportunities', handler((q, user) => lookupService.opportunities(q, user)));
router.get('/products', handler((q) => lookupService.products(q)));
router.get('/record-targets', handler((q, user) => recordTargets(q, user)));
// Not cached: a serial stored by a Closed Won save shows on the next line item at once.
const TALLY_SERIAL_MODULES = ['opportunities', 'contracts', 'development-projects'] as const;
const tallySerialsQuerySchema = z.object({ organizationId: z.string().trim().min(1).max(50) });
router.get(
    '/tally-serials',
    handler((q, user) => {
        // Offered on opportunity line items, contracts and development projects (CRM-569): any of them may ask.
        if (!TALLY_SERIAL_MODULES.some((module) => canDo(user, module, 'view'))) assertPermission(user, 'opportunities', 'view');
        return organizationTallySerials(tallySerialsQuerySchema.parse(q ?? {}).organizationId);
    })
);
router.get('/nature-of-calls', handler(() => lookupService.natureOfCalls()));
router.get('/address-master', handler((q) => lookupService.addressMaster(q)));
router.get('/cities', handler((q) => lookupService.cities(q)));
router.get('/form-configs', handler((q) => formConfigService.getConfigs(q)));
// Not cached: a form asks "is this GST Number / PAN taken?" right after typing it and needs the live answer.
router.get(
    '/tax-id-holders',
    handler((q, user) => {
        const { owner, gstNumber, panNumber, excludeId } = taxIdHoldersQuerySchema.parse(q ?? {});
        return findTaxIdHolders(prisma, owner, { gstNumber, panNumber }, excludeId, user);
    })
);
// Run when a form's email field loses focus: an address already saved on any record returns its stored result;
// otherwise free checks, then the mailbox check. Limited per user so a stuck form can't drain the quota.
const emailCheckQuerySchema = z.object({ email: z.string().trim().min(1).max(254) });
const emailCheckLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:email-check',
    max: 60,
    windowSeconds: 10 * 60,
    keyGenerator: (req: Request) => (req.user ? `user:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`),
    message: 'Too many email checks. Please wait a few minutes.',
});
router.get(
    '/email-check',
    emailCheckLimiter,
    handler((q) => checkEmailForForm(emailCheckQuerySchema.parse(q ?? {}).email))
);

export default router;
