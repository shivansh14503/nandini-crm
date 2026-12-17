import { StatusCodes } from 'http-status-codes';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { fieldRuleProblems, loadModuleFieldConfig, missingRequiredFields, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { isClosedStage } from './opportunity.followUp.js';
import { toOpportunityDto, type OpportunityDto } from './opportunity.mapper.js';
import { opportunityInclude, opportunityService } from './opportunity.service.js';

/**
 * Create Quote prerequisites of an opportunity (CRM-279): what it still needs before a quotation can be made from it.
 * The drawer's Create Quote button stays red and lists these on hover (GET /api/opportunities/:id/quote-readiness),
 * and POST /api/quotations refuses a new quotation of an opportunity that has any (409 OPPORTUNITY_NOT_QUOTE_READY).
 *
 *  • An open deal: a Closed Won / Closed Lost opportunity takes no new quotation (CRM-585), and that is then the only
 *    entry (the drawer and record page don't offer Create Quote on it at all).
 *  • The linked organization's complete billing address (Street, City, State, PIN code): the quotation's address.
 *  • At least one line item (an opportunity made by Convert Lead or an import can have none).
 *  • Every field the opportunity's form requires (Form Builder `isRequired`, built-in and custom, and what its field
 *    rules require, e.g. Referred By, the payee bank details, Upload Doc), and every other field rule it breaks (Add
 *    Document must be Yes at PO, …). The follow-up fields are left out: each edit records them afresh (Customer
 *    Response, Remarks, Next Followup).
 */

export const QUOTE_NEEDS_ADDRESS = "Add the organization's complete billing address (Street, City, State, PIN code)";
export const QUOTE_NEEDS_LINE_ITEM = 'Add at least one line item';
export const quoteClosedDealMessage = (stage: string) => `Reopen the opportunity first: it is ${stage.trim()}, and a closed deal takes no new quotation`;

/** Recorded with each follow-up (the edit form starts them blank), so not asked for before quoting. */
const FOLLOW_UP_KEYS: ReadonlySet<string> = new Set(['customerResponse', 'remarks', 'nextFollowupDate', 'nextFollowupTime']);

export interface QuoteReadiness {
    ready: boolean;
    /** What to do first, one entry each ("Add at least one line item", "Fill Sales Stage", …). */
    missing: string[];
}

export interface OrganizationBillingAddress {
    billingAddress?: string | null;
    billingCity?: string | null;
    billingState?: string | null;
    billingPostalCode?: string | null;
}

export function hasCompleteBillingAddress(org: OrganizationBillingAddress | null | undefined): boolean {
    if (!org) return false;
    const street = (org.billingAddress || '').trim();
    return Boolean(street && org.billingCity?.trim() && org.billingState?.trim() && org.billingPostalCode?.trim());
}

/** The Create Quote prerequisites `opportunity` doesn't meet (pure; see the module comment). */
export function quoteReadiness(opportunity: OpportunityDto, organization: OrganizationBillingAddress | null, config: ModuleFieldConfig): QuoteReadiness {
    if (isClosedStage(opportunity.salesStage)) return { ready: false, missing: [quoteClosedDealMessage(opportunity.salesStage ?? '')] };
    const record = opportunity as unknown as Record<string, unknown>;
    const missing: string[] = [];
    if (!hasCompleteBillingAddress(organization)) missing.push(QUOTE_NEEDS_ADDRESS);
    if (opportunity.lineItems.length === 0) missing.push(QUOTE_NEEDS_LINE_ITEM);

    const required = missingRequiredFields(config, record, opportunity.customFields, { notRequired: FOLLOW_UP_KEYS });
    const fields = required.map((f) => `Fill ${f.label}`);
    // Field rules that want a particular value (Add Document Yes at PO) or a check passed say what to do themselves.
    for (const issue of fieldRuleProblems(config, record, opportunity.customFields)) fields.push(issue.message.replace(/\.$/, ''));
    missing.push(...new Set(fields));
    return { ready: missing.length === 0, missing };
}

const ADDRESS_SELECT = { billingAddress: true, billingCity: true, billingState: true, billingPostalCode: true } as const;

/** The opportunity's organization: by id when linked, otherwise the live one of that exact name (as the quote form). */
async function organizationAddress(opportunity: OpportunityDto): Promise<OrganizationBillingAddress | null> {
    if (opportunity.organizationId) {
        return prisma.organization.findFirst({ where: { id: opportunity.organizationId, isDeleted: false }, select: ADDRESS_SELECT });
    }
    const name = opportunity.organizationName.trim();
    return name ? prisma.organization.findFirst({ where: { organizationName: name, isDeleted: false }, select: ADDRESS_SELECT }) : null;
}

async function readinessOf(opportunity: OpportunityDto): Promise<QuoteReadiness> {
    const [organization, config] = await Promise.all([organizationAddress(opportunity), loadModuleFieldConfig('opportunities')]);
    return quoteReadiness(opportunity, organization, config);
}

/** The Create Quote prerequisites of opportunity `id` (View access to it required). */
export async function loadQuoteReadiness(id: string, user: AuthUser): Promise<QuoteReadiness> {
    return readinessOf(await opportunityService.getById(id, user));
}

/**
 * Refuses a quotation of an opportunity that isn't ready (409 OPPORTUNITY_NOT_QUOTE_READY, one error per missing
 * item). Quotation access rules decide who may quote, so the opportunity is read without its own access check; an
 * unknown id is left to the quotation's link checks.
 */
export async function assertOpportunityQuoteReady(opportunityId: string): Promise<void> {
    const row = await prisma.opportunity.findFirst({ where: { id: opportunityId, isDeleted: false }, include: opportunityInclude });
    if (!row) return;
    const { ready, missing } = await readinessOf(toOpportunityDto(row));
    if (ready) return;
    throw new HttpError(`Before creating a quotation: ${missing.join('; ')}.`, StatusCodes.CONFLICT, {
        code: 'OPPORTUNITY_NOT_QUOTE_READY',
        errors: missing.map((message) => ({ message, path: ['opportunityId'] })),
    });
}
