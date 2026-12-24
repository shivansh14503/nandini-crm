import type { GstType } from '@/lib/line-items/lineItemMath';
import type { LineItem } from './lineItem.types';
import type { RecordFile } from './recordFile.types';

/** Line items are the same on opportunities and quotations (Jira CRM-111). */
export type OpportunityLineItem = LineItem;

export interface OpportunityFormData {
    /** Admin-defined custom field values, keyed by FormFieldDefinition.fieldKey. */
    customFields?: Record<string, unknown>;

    // Basic Details - Row 1
    productCategory: string[];

    // Basic Details - Row 2
    contact: string;
    contactId?: string;
    organizationName: string;
    organizationId?: string;

    // Basic Details - Row 3
    /** Optional. */
    contactNumber?: string;
    contactEmail?: string;

    // Basic Details - Row 4
    /** Shown, and required, when Lead Source is CA or Reference: the referral's name (see referredById). */
    referredBy?: string;
    /** Id of the Referral picked as Referred By; empty for a value typed before the Referrals module existed. */
    referredById?: string;
    /** Shown, and required, when Lead Source is Partner (partner_nature, as on partner organizations). */
    partnerCompany?: string;

    // Basic Details - Row 5
    type: string;
    salesStage: string;
    /** Advance received on the deal (₹). Shown and required by the starting Field Rules at Advance Received (CRM-387). */
    advanceAmount?: number | string | null;

    // Basic Details - Row 6
    leadSource: string;
    leadGivenBy: string;

    // Basic Details - Row 7
    nextFollowupDate: string;
    nextFollowupTime?: string;
    followupType: string;
    /** What the customer said on the last follow-up (opportunity_customer_response, the Opportunities own list); picked on every edit. */
    customerResponse?: string;

    // Basic Details - Row 8
    remarks: string;
    description?: string;

    // Basic Details - Row 9
    assignedTo: string;

    // Billing Details (Tally Serial No is on each line item since CRM-390)
    invoiceNo?: string;
    invoiceDate?: string;

    // Commission Details
    /** Yes / No. */
    commission: string;
    /** Required when Commission is Yes; empty (null from the API) when No. */
    commissionAmount?: number | string | null;
    /** Self / Other while Commission is Yes (Self up to 1,000, Other above by default); empty otherwise. */
    commissionType?: string;
    /** The commission payee's bank details, shown while Commission Type is Other (as on the Organization form). */
    accountName?: string;
    accountNo?: string;
    bankName?: string;
    ifscCode?: string;
    panNumber?: string;

    // Documentation
    /** Yes / No; must be Yes at Sales Stage PO. */
    addDocument?: string;
    /** The document's details and file (Upload Doc), kept while Add Document is Yes. */
    documentNo?: string;
    documentDate?: string;
    documentFile?: RecordFile | null;

    // Line Items Tab (no currency: it is set per quotation)
    /**
     * The deal's lines. Only on the full record (`GET /:id`, global search hits, the CSV export, `withLineItems=true`):
     * list rows are lean (CRM-159) and carry `lineItemProducts` instead.
     */
    lineItems?: OpportunityLineItem[];
    /** List rows only: each line's catalogue product, in line order (the Products column and filter). */
    lineItemProducts?: Pick<OpportunityLineItem, 'productId' | 'productName'>[];
    lumpSumDiscount: number;
    /** Round Off checkbox (on by default). */
    roundOff: boolean;
    /** Gross Amount. */
    totalAmount: number;
    totalDiscount: number;
    /** Total Taxable Amount. */
    subtotal: number;
    /** Actual (Before Tax): Total Taxable Amount − Lump Sum Discount. */
    actualBeforeTax: number;
    totalTax: number;
    /** IGST or CGST_SGST as saved; null = plain GST (no company state then). */
    gstType?: GstType | null;
    roundOffAmount: number;
    grandTotal: number;
}

export interface Opportunity extends OpportunityFormData {
    id: string;
    /**
     * Only on a save's response (CRM-191): the Product Categories the save dropped because no line item holds them.
     * See `removedCategoriesMessage` (components/forms/rhf/lineItemCategories).
     */
    removedProductCategories?: string[];
    opportunityCode: string;
    /** It has a sub-opportunity (absent when none): only roles with Edit after sub-opportunity may edit it (CRM-694). */
    hasSubOpportunities?: boolean;
    /** Closed Won On (CRM-671): when the deal was won, set by the system; null in any other stage. */
    closedWonAt?: string | null;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    updatedBy?: string;
    /**
     * Quote Created / Quote Sent as the server worked them out (rows of the server-side list, POST /query and
     * /export, over the quotations the viewer may see). Absent on other responses: the columns then derive them
     * from the loaded quotations.
     */
    quoteCreated?: boolean;
    quoteSent?: boolean;
}

// Option Lists based on reference screenshots and Nandini Infosys products
export const OPPORTUNITY_SALES_STAGES: string[] = [
    'Qualification',
    'Demo',
    'Proposal/Price Quote',
    'Negotiation',
    'On Hold',
    'Closed Won',
    'Closed Lost',
    'PO',
    'Advance Received',
    'Approval Pending',
];

/** Set by the CRM while a Closed Won opportunity waits for approval (Admin › Workflows), never picked by hand (CRM-682). */
export const APPROVAL_PENDING_STAGE = 'Approval Pending';

export const OPPORTUNITY_TYPES: string[] = [
    'Existing Business',
    'New Business',
    'Upgrade / Renewal',
    'Add-on Module',
    'Cloud Migration',
    'Customization & Training',
];

/** Fixed options (the API accepts only these); Yes shows the Commission Amount (a starting Field Rule). */
export const OPPORTUNITY_COMMISSIONS: string[] = ['No', 'Yes'];

/** Fixed Commission Type options (the API accepts only these); Other shows the payee's bank details (a Field Rule). */
export const OPPORTUNITY_COMMISSION_TYPES: string[] = ['Self', 'Other'];
/**
 * Sales Stages at which an opportunity offers "Create Development Project" (owner's answer Q2, CRM-315). System options
 * of `opportunity_sales_stage`, so an admin can rename but not remove them. Never a closed deal (Closed Won / Closed
 * Lost, CRM-585).
 */
export const DEV_PROJECT_SALES_STAGES: readonly string[] = ['PO', 'Advance Received'];

export const OPPORTUNITY_DOCUMENT_OPTIONS: string[] = [
    'No',
    'Yes',
];

/**
 * What an opportunity still needs before Create Quote (GET /api/opportunities/:id/quote-readiness, CRM-279): the
 * organization's complete address, a line item and every required field. Empty `missing` = ready.
 */
export interface OpportunityQuoteReadiness {
    ready: boolean;
    missing: string[];
}
