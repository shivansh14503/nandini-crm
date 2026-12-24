import type { GstType } from '@/lib/line-items/lineItemMath';
import type { LineItem } from './lineItem.types';
import type { Opportunity } from './opportunity.types';

/**
 * Sub-opportunities (CRM-472 / CRM-473): an invoice raised against part of an opportunity's line items. The parent's
 * details are copied and never edited; only the lines (removed, lowered or, for a service, a smaller amount), Invoice
 * No and Invoice Date are the user's, and only while In Process (CRM-619). Same shapes as backend-crm/src/modules/sub-opportunities/subOpportunity.mapper.ts.
 */
export const SUB_OPPORTUNITY_STATUSES = ['In Process', 'Closed Won'] as const;
export type SubOpportunityStatus = (typeof SUB_OPPORTUNITY_STATUSES)[number];
export const IN_PROCESS: SubOpportunityStatus = 'In Process';
export const CLOSED_WON: SubOpportunityStatus = 'Closed Won';

/**
 * How a parent line is split into parts (CRM-614): by quantity, or by amount for a product whose Product Type is the
 * system option Service. An amount part is stored as Quantity 1 × Rate = the amount billed.
 */
export type LineBillBy = 'quantity' | 'amount';

/** Sales Stages at which an opportunity can be billed in parts (as Create Development Project; never closed, CRM-585). */
export const SUB_OPPORTUNITY_SALES_STAGES: readonly string[] = ['PO', 'Advance Received'];

/** Billing Status of an opportunity: worked out from its sub-opportunities, never typed. */
export type BillingStatus = 'Not billed' | 'Partly billed' | 'Fully billed';

/** A sub-opportunity line: the shared line item shape plus the parent line it bills. */
export interface SubOpportunityLineItem extends LineItem {
    parentLineItemId: string;
    billBy: LineBillBy;
}

/** The parent's details a sub-opportunity shows read-only (live while In Process, frozen once Closed Won): no lines or totals,
 * and none of the parent's Commission or Documentation fields (CRM-617). */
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

/**
 * Sent back by Mark as Closed Won when it billed the last of the opportunity: the built-in workflow rule moved the
 * opportunity to Closed Won (`closed`), or its save was refused (`reason`) (CRM-661).
 */
export interface ParentClosedWon {
    opportunityId: string;
    opportunityCode: string;
    closed: boolean;
    reason?: string;
}

/** The saved sub-opportunity of Mark as Closed Won, with what happened to its opportunity. */
export interface ClosedWonResult extends SubOpportunity {
    parentClosedWon?: ParentClosedWon;
    /** Still In Process: its opportunity was sent for approval and has to be approved first (CRM-700). */
    parentSentForApproval?: true;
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
    closedWonAt: string | null;
    closedWonBy: string;
    productCategory: string[];
    /** The parent's owner (a sub-opportunity has none of its own). */
    assignedTo: string;
    /** The parent's creator: with `assignedTo`, who a role's Own / Group level on Sub-opportunities looks at (CRM-639). */
    opportunityCreatedBy: string;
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
    organizationName: string;
    organizationId: string;
}

/** One line the request bills: which parent line and how much of it (a quantity, or an amount for a line split by amount). */
export interface SubOpportunityLineInput {
    parentLineItemId: string;
    quantity?: number;
    amount?: number;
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

/** What each parent line has ordered, billed and left, in its unit (a quantity, or rupees of its Gross Amount). */
export interface LineBilling {
    parentLineItemId: string;
    productName: string;
    billBy: LineBillBy;
    ordered: number;
    /** Held by In Process and Closed Won sub-opportunities. */
    billed: number;
    /** Held by Closed Won sub-opportunities. */
    closedWon: number;
    left: number;
    serialsLeft: string[];
}

/** GET /api/opportunities/:id/billing: the parent's Billing summary. */
export interface OpportunityBilling {
    /** The parent's Grand Total. */
    dealValue: number;
    closedWon: number;
    inProcess: number;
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
    billBy: LineBillBy;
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
    /** Every line of the parent, with what is left (the one being edited not counted). */
    parentLines: BillableParentLine[];
    lineItems: Omit<SubOpportunityLineItem, 'id'>[];
    /** What a save would refuse; empty when it can be saved. */
    issues: { path: string[]; message: string }[];
}
