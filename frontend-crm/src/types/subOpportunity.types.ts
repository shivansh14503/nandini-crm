import type { GstType } from '@/lib/line-items/lineItemMath';
import type { LineItem } from './lineItem.types';
import type { Opportunity } from './opportunity.types';

/**
 * Sub-opportunities (CRM-472 / CRM-473): an invoice raised against part of an opportunity's line items. The parent's
 * details are copied and never edited; only the lines (removed or lowered), Invoice No and Invoice Date are the
 * user's, and only while Draft. Same shapes as backend-crm/src/modules/sub-opportunities/subOpportunity.mapper.ts.
 */
export const SUB_OPPORTUNITY_STATUSES = ['Draft', 'Invoiced', 'Cancelled'] as const;
export type SubOpportunityStatus = (typeof SUB_OPPORTUNITY_STATUSES)[number];

/** Sales Stages at which an opportunity can be billed in parts (as Create Development Project). */
export const SUB_OPPORTUNITY_SALES_STAGES: readonly string[] = ['PO', 'Advance Received', 'Closed Won'];

/** Billing Status of an opportunity: worked out from its sub-opportunities, never typed. */
export type BillingStatus = 'Not billed' | 'Partly billed' | 'Fully billed';

/** A sub-opportunity line: the shared line item shape plus the parent line it bills. */
export interface SubOpportunityLineItem extends LineItem {
    parentLineItemId: string;
}

/** The parent's details a sub-opportunity shows read-only (live while Draft, frozen once Invoiced): no lines or totals. */
export type SubOpportunityDetails = Omit<
    Opportunity,
    | 'lineItems'
    | 'removedProductCategories'
    | 'lumpSumDiscount'
    | 'totalAmount'
    | 'totalDiscount'
    | 'subtotal'
    | 'actualBeforeTax'
    | 'gstType'
    | 'totalTax'
    | 'roundOff'
    | 'roundOffAmount'
    | 'grandTotal'
>;

/** The totals of a sub-opportunity (its Summary Breakdown). */
export interface SubOpportunityTotals {
    lumpSumDiscount: number;
    totalAmount: number;
    totalDiscount: number;
    subtotal: number;
    actualBeforeTax: number;
    gstType: GstType | null;
    totalTax: number;
    roundOff: boolean;
    roundOffAmount: number;
    grandTotal: number;
}

export interface SubOpportunity extends SubOpportunityTotals {
    id: string;
    /** OPP-0042-S1. */
    subOpportunityCode: string;
    opportunityId: string;
    opportunityCode: string;
    status: SubOpportunityStatus;
    invoiceNo: string;
    invoiceDate: string;
    invoicedAt: string | null;
    invoicedBy: string;
    cancellationReason: string;
    cancelledAt: string | null;
    cancelledBy: string;
    productCategory: string[];
    /** The parent's owner (a sub-opportunity has none of its own). */
    assignedTo: string;
    lineItems: SubOpportunityLineItem[];
    /** The record view only (not list rows). */
    details?: SubOpportunityDetails;
    createdBy: string;
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
}

/** A row of the Sub-opportunities list and of the parent's Billing card. */
export interface SubOpportunityListRow extends Omit<SubOpportunity, 'lineItems' | 'details'> {
    opportunityName: string;
    organizationName: string;
    organizationId: string;
}

/** One line the request bills: which parent line and how much of it. */
export interface SubOpportunityLineInput {
    parentLineItemId: string;
    quantity: number;
    /** A line with several Tally serials: the ones picked for this invoice (comma separated). */
    tallySerialNo?: string;
    description?: string;
    note?: string;
}

export interface SubOpportunityInput {
    lineItems?: SubOpportunityLineInput[];
    invoiceNo?: string;
    invoiceDate?: string;
}

/** What each parent line has ordered, billed and left. */
export interface LineBilling {
    parentLineItemId: string;
    productName: string;
    ordered: number;
    /** Held by Draft and Invoiced sub-opportunities. */
    billed: number;
    /** Held by Invoiced sub-opportunities. */
    invoiced: number;
    left: number;
    serialsLeft: string[];
}

/** GET /api/opportunities/:id/billing: the parent's Billing summary. */
export interface OpportunityBilling {
    /** The parent's Grand Total. */
    dealValue: number;
    invoiced: number;
    inDraft: number;
    leftToBill: number;
    billingStatus: BillingStatus;
    /** Billed in full with the parent's own Invoice No (no sub-opportunities then). */
    billedInFull: boolean;
    lines: LineBilling[];
    /** Whether a sub-opportunity can be made now, and why not. */
    canCreate: boolean;
    reason: string;
    /** Newest first. */
    subOpportunities: SubOpportunityListRow[];
}

/** A parent line as the editor offers it: its terms and what is left of it to bill. */
export interface BillableParentLine {
    id: string;
    productId: string | null;
    productName: string;
    quantity: number;
    rate: number;
    discount: number;
    discountType: LineItem['discountType'];
    taxRate: string;
    description: string;
    note: string;
    tallySerialNo: string;
    ordered: number;
    billed: number;
    left: number;
    serialsLeft: string[];
}

/** POST /api/opportunities/:id/sub-opportunities/preview: the editor's live lines and totals (nothing saved). */
export interface SubOpportunityPreview extends SubOpportunityTotals {
    /** Every line of the parent, with what is left (the Draft being edited not counted). */
    parentLines: BillableParentLine[];
    lineItems: Omit<SubOpportunityLineItem, 'id'>[];
    /** What a save would refuse; empty when it can be saved. */
    issues: { path: string[]; message: string }[];
}
