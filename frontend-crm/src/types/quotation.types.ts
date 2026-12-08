import type { GstType } from '@/lib/line-items/lineItemMath';
import type { LineItem } from './lineItem.types';

export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected';

/**
 * Quote Stage: set automatically by the server (CRM-102, CRM-246), never picked on the form. A new quotation is Draft;
 * the opportunity's Sales Stage Negotiation / On Hold / Closed Won / Closed Lost moves it to Negotiation / On Hold /
 * Confirmed / Closed Lost; a newer quotation on the same opportunity makes it Revised. An admin may rename, delete and
 * add the options (CRM-239): the server follows each option's rule (`utils/quoteStageRules.ts`), so a stored stage is
 * any option value.
 */
export type QuoteStage = string;

/** The built-in Quote Stages, in list order (the fallback until the admin's dropdown loads). */
export const QUOTE_STAGES: readonly QuoteStage[] = ['Draft', 'Negotiation', 'Confirmed', 'On Hold', 'Closed Lost', 'Revised'];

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

export const QUOTE_PAYMENT_TERMS: string[] = [
    '100% Advance',
    '50% Advance & 50% on Delivery',
    'Net 15 Days',
    'Net 30 Days',
    'Against Delivery',
];

export const PAYMENT_TERMS_DESCRIPTIONS: Record<string, string> = {
    '100% Advance':
        '100% Advance payment required prior to software delivery, license provisioning, or deployment commencement.',
    '50% Advance & 50% on Delivery':
        '50% Advance along with purchase order confirmation, remaining 50% upon successful delivery and software deployment.',
    'Net 15 Days':
        'Payment due within 15 calendar days from the date of final invoice delivery.',
    'Net 30 Days':
        'Payment due within 30 calendar days from the date of final invoice delivery.',
    'Against Delivery':
        'Full payment required immediately upon delivery and handover of software licensing.',
};

/**
 * Dropdowns whose options each carry a description template (option `meta.description`, edited in Admin › Dropdowns):
 * picking an option fills the matching description field on the quotation form (Jira CRM-99). Keyed by dropdown,
 * valued by the label of the description field it fills.
 */
export const DESCRIPTION_TEMPLATE_DROPDOWNS: Readonly<Record<string, string>> = {
    quote_terms_template: 'Terms & Condition Description',
    quote_payment_terms: 'Payment Terms Description',
};

/** Option meta key holding the description template. */
export const OPTION_DESCRIPTION_META_KEY = 'description';

/**
 * The description template of a dropdown option: the admin's text (`meta.description`, even when cleared on purpose),
 * otherwise the built-in text for that value, otherwise empty.
 */
export function optionDescriptionTemplate(
    meta: Record<string, unknown> | null | undefined,
    value: string | null | undefined,
    fallback: Readonly<Record<string, string>>,
): string {
    if (!value) return '';
    const text = meta?.[OPTION_DESCRIPTION_META_KEY];
    if (typeof text === 'string') return text;
    return fallback[value] ?? '';
}

/** Line items are the same on opportunities and quotations (Jira CRM-111). */
export type QuotationLineItem = LineItem;

export interface QuotationFormData {
    /** Admin-defined custom field values, keyed by FormFieldDefinition.fieldKey. */
    customFields?: Record<string, unknown>;

    // ── Tab 1: Overview ───────────────────────────────────────────
    quoteStage: QuoteStage;
    quotationDate: string;
    validUntil: string;
    remarks?: string;
    termsAndCondition: string;
    termsAndConditionDescription?: string;
    assignedTo: string;

    company: string;
    validationPeriod: string;
    otherRef?: string;
    paymentTerms: string;
    paymentTermsDescription?: string;
    preparedFor: string;
    /**
     * Product Category (same field and key as on opportunities): starts as the opportunity's (CRM-190) and may be
     * changed on every quotation form; the line items follow it (CRM-253).
     */
    productCategory?: string[];

    // ── Tab 2: Line Items ─────────────────────────────────────────
    /** The quotation's currency, an ISO code (`INR`, `USD`; CRM-291); opportunities have none. */
    currency: string;
    /**
     * Rupees for one unit of the currency, as the quotation was saved with (1 for INR); null on older quotations in
     * another currency, saved before rates existed. Editable on the quotation form only.
     */
    exchangeRate?: number | null;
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
    /** The linked organization's Trade Name: read-only, shown from the organization and never saved on the quotation. */
    tradeName?: string;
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
    /** Save responses only: selected Product Categories the save dropped because no line item holds them (CRM-253). */
    removedProductCategories?: string[];
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    updatedBy?: string;
    /** Revisions (Jira CRM-235): the version this one revises; empty on an original quotation. */
    revisionOfId?: string;
    /** The original quotation of the revision chain; empty on the original itself. */
    revisionRootId?: string;
    /** 0 = original, 1 = R1, 2 = R2… */
    revisionNumber?: number;
}

/** One version of a quotation's revision chain (GET /api/quotations/:id/versions). */
export interface QuotationVersion {
    id: string;
    quotationCode: string;
    revisionNumber: number;
    quoteStage: string;
    grandTotal: number;
    currency: string;
    createdAt: string;
    createdBy: string;
}

