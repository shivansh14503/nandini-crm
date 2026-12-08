import type { TransactionClient } from '../../config/prisma.js';
import { companySettingsService } from '../company-settings/companySettings.service.js';
import { chargesGst } from '../currencies/currency.catalog.js';
import { customerStateOf, gstTypeFor, type GstType } from './lineItemMath.js';

/**
 * How a record's line items charge GST when it is saved (Jira CRM-111): IGST when the customer's state (its shipping
 * address, else billing) differs from the Company State in Admin › Company Details, CGST + SGST when it is the same;
 * null (plain GST) while either state is unknown.
 */

/** An opportunity: its organization's address. No linked organization, or one without a state = plain GST. */
export async function opportunityGstType(tx: TransactionClient, organizationId: string | null): Promise<GstType | null> {
    const companyState = await companySettingsService.companyState();
    if (!companyState) return null;
    const organization = organizationId
        ? await tx.organization.findUnique({ where: { id: organizationId }, select: { shippingState: true, billingState: true, copyAddressFromBilling: true } })
        : null;
    return gstTypeFor(companyState, customerStateOf(organization));
}

/** A quotation: its own billing / shipping address (the customer's, as quoted). None outside INR (no GST, CRM-291). */
export async function quotationGstType(quotation: {
    currency: string;
    shippingState?: string | null;
    billingState?: string | null;
    copyAddressFromBilling?: boolean | null;
}): Promise<GstType | null> {
    if (!chargesGst(quotation.currency)) return null;
    return gstTypeFor(await companySettingsService.companyState(), customerStateOf(quotation));
}
