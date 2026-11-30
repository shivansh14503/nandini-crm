import type { GstType } from '@/lib/line-items/lineItemMath';
import type { LineItem } from './lineItem.types';

export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected';

/** The only quotation stages (Jira CRM-102), all system options of the Quote Stage dropdown. */
export type QuoteStage = 'Draft' | 'Negotiation' | 'On Hold';

export const QUOTE_STAGES: QuoteStage[] = ['Draft', 'Negotiation', 'On Hold'];

export const QUOTE_COMPANIES: string[] = [
    'Nandini Infosystems',
    'Nandini Infosys Pvt. Ltd.',
];

export const QUOTE_VALIDATION_PERIODS: string[] = [
    '7 Days',
    '15 Days',
    '30 Days',
    '45 Days',
    '60 Days',
    '90 Days',
];

export const QUOTE_TERMS_TEMPLATES: string[] = [
    'Standard Terms & Conditions',
    'Software Licensing Terms',
    'AMC / Support Terms',
    'Custom Terms',
];

export const TERMS_TEMPLATE_DESCRIPTIONS: Record<string, string> = {
    'Standard Terms & Conditions':
        '1. Prices are subject to applicable GST taxes unless indicated otherwise.\n2. Payment terms as agreed upon quotation confirmation.\n3. Software license keys will be electronically delivered within 24-48 business hours after realization of payment.',
    'Software Licensing Terms':
        '1. Annual software licenses and TSS subscriptions are non-refundable once activated.\n2. Remote technical installation and basic configuration are included.\n3. Upgrades and updates are covered during the active TSS subscription validity period.',
    'AMC / Support Terms':
        '1. Annual Maintenance Contract includes periodic software maintenance, database re-indexing, and priority issue resolution.\n2. Critical server incidents will be addressed within 24 hours of escalation.\n3. Hardware replacement and cabling are excluded from software AMC.',
    'Custom Terms':
        '1. Custom agreed terms and conditions between Nandini Infosystems and client.',
};

/** The Payment Terms option that asks for % on Advance and % on Deployment (Jira CRM-98; a system option). */
export const CUSTOM_PAYMENT_TERMS = 'Custom';

/** Payment Terms options (Jira CRM-97 / CRM-98). */
export const QUOTE_PAYMENT_TERMS: string[] = ['100% Advance', '50% Advance & 50% on Deployment', CUSTOM_PAYMENT_TERMS];

export const QUOTATION_PAYMENT_TERMS = QUOTE_PAYMENT_TERMS;

export const PAYMENT_TERMS_DESCRIPTIONS: Record<string, string> = {
    '100% Advance':
        '100% Advance payment required prior to software delivery, license provisioning, or deployment commencement.',
    '50% Advance & 50% on Deployment':
        '50% Advance along with purchase order confirmation, remaining 50% upon successful delivery and software deployment.',
};

/** The Payment Terms Description that Custom fills in for its two percentages. */
export function customPaymentTermsDescription(advancePercent: string | undefined, deploymentPercent: string | undefined): string {
    const advance = (advancePercent ?? '').trim();
    const deployment = (deploymentPercent ?? '').trim();
    if (!advance || !deployment) return '';
    return `${advance}% Advance along with purchase order confirmation, remaining ${deployment}% upon successful delivery and software deployment.`;
}

/** Line items are the same on opportunities and quotations (Jira CRM-111). */
export type QuotationLineItem = LineItem;

export interface QuotationFormData {
    /** Admin-defined custom field values, keyed by FormFieldDefinition.fieldKey. */
    customFields?: Record<string, unknown>;

    // ── Tab 1: Overview ───────────────────────────────────────────
    quotationTitle: string;
    quoteStage: QuoteStage;
    quotationDate: string;
    validUntil: string;
    remarks?: string;
    termsAndCondition: string;
    termsAndConditionDescription?: string;
    assignedTo: string;

    opportunity: string;
    company: string;
    validationPeriod: string;
    paymentTerms: string;
    /** Payment Terms Custom only (Jira CRM-98): the two add up to 100. */
    advancePercent?: string;
    deploymentPercent?: string;
    paymentTermsDescription?: string;
    /** Username of the user it is prepared by (Jira CRM-96); older quotations may hold free text. */
    preparedFor: string;

    // ── Tab 2: Line Items ─────────────────────────────────────────
    /** The quotation's currency (`Indian Rupee: ₹`); opportunities have none. */
    currency: string;
    /**
     * The quote's lines. Only on the full record (`GET /:id`, global search hits, the CSV export, `withLineItems=true`):
     * list rows are lean (CRM-159) and leave them out.
     */
    lineItems?: QuotationLineItem[];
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

    // ── Tab 3: Address Information ────────────────────────────────
    organizationName?: string;
    organizationId?: string;
    contact: string;
    contactId?: string;
    contactNumber?: string;
    mailingName?: string;
    gstNumber?: string;
    contactEmail?: string;

    billingAddress: string;
    billingCity: string;
    billingState: string;
    billingPostalCode: string;
    billingCountry: string;

    shippingAddress?: string;
    shippingCity?: string;
    shippingState?: string;
    shippingPostalCode?: string;
    shippingCountry?: string;
    copyAddressFromBilling: boolean;

    // ── Linked Context & Backward Compatibility Aliases ───────────
    opportunityId?: string;
    opportunityCode?: string;
    status?: QuotationStatus | QuoteStage;
    quoteDate?: string;
    quotationSubject?: string;
    notes?: string;
    termsAndConditions?: string;
}

export interface Quotation extends QuotationFormData {
    id: string;
    quotationCode: string;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    updatedBy?: string;
}

export const QUOTATION_STATUSES: QuotationStatus[] = [
    'Draft',
    'Sent',
    'Accepted',
    'Rejected',
];
