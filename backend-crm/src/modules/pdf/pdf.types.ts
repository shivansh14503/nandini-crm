import type { RecordFieldDefaults } from './document/defaults.js';
import type { RawFieldValue } from './document/fieldFormat.js';
import type { RecordBlockType, Theme } from './document/schema.js';

/**
 * Shared types of the PDF module. Module-specific code lives only in `fieldRegistry.ts` and
 * `contexts/<module>Context.ts`; everything else works for any entry of PDF_MODULES.
 */

export const PDF_MODULES = ['QUOTATION', 'CONTRACT', 'OPPORTUNITY', 'LEAD', 'ORGANIZATION', 'CONTACT', 'TICKET', 'DEVELOPMENT_PROJECT'] as const;
export type PdfModule = (typeof PDF_MODULES)[number];

export const PAGE_SIZES = ['A4', 'Letter', 'Legal'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export const ORIENTATIONS = ['portrait', 'landscape'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

/** Millimetres. `header` / `footer` offset the header/footer content from the page edge. */
export interface PdfMargins {
    top: number;
    right: number;
    bottom: number;
    left: number;
    header: number;
    footer: number;
}

export type PdfFieldGroup =
    | 'Company'
    | 'Company Bank'
    | 'Customer'
    | 'Billing Address'
    | 'Shipping Address'
    | 'Quotation'
    | 'Sales Person'
    | 'Contract'
    | 'Contract Manager'
    | 'Opportunity'
    | 'Lead'
    | 'Organization'
    | 'Tax & Bank'
    | 'Contact'
    | 'Ticket'
    | 'Development Project'
    | 'Assigned To'
    | 'Developer'
    | 'Totals'
    | 'Terms'
    | 'Custom Fields';

export type PdfFieldType = 'text' | 'date' | 'currency' | 'number' | 'multiline' | 'boolean' | 'image';

export interface PdfFieldDefinition {
    /** Stable key. */
    key: string;
    /** Context path, e.g. `quotation.code`. */
    path: string;
    label: string;
    group: PdfFieldGroup;
    type: PdfFieldType;
    defaultVisible: boolean;
}

/** Where a line-item column is listed in the builder's Add column picker. */
export type LineItemColumnGroup = 'Line item' | 'Product' | 'GST';

export interface LineItemColumnDefinition {
    /** The line item's value (`hsnCode`), or `productCustom.<fieldKey>` for a custom field of the line's product. */
    key: string;
    label: string;
    group: LineItemColumnGroup;
    defaultVisible: boolean;
    align: 'left' | 'right' | 'center';
    widthPct?: number;
    /** False: only added from the Add column picker, not part of a new Line items block. Missing = part of it. */
    inNewTables?: boolean;
}

/** A field of a list's items: what a Table block's repeating row prints (`key` as the table stores it). */
export interface PdfListFieldDefinition {
    key: string;
    label: string;
    /** `number` and `currency` fields can be added up in a table's footer. */
    type: Extract<PdfFieldType, 'text' | 'multiline' | 'number' | 'currency'>;
}

/** A list of the record a Table block's row can repeat over (Jira CRM-371). */
export interface PdfListDefinition {
    /** Context path of the list (`lineItems`, `company.bankAccounts`); a table's repeating row stores it. */
    key: string;
    label: string;
    fields: PdfListFieldDefinition[];
}

/**
 * The sample records a template can be previewed with (CRM-421): the standard one and edge cases (a long record over
 * several pages, a foreign-currency one, one without bank details, one with almost nothing filled in).
 */
export const PDF_SAMPLE_KEYS = ['standard', 'long', 'foreign', 'noBank', 'sparse'] as const;
export type PdfSampleKey = (typeof PDF_SAMPLE_KEYS)[number];

/** Everything a template (or the Fields panel) needs to know about a module. */
export interface PdfFieldRegistry {
    module: PdfModule;
    fields: PdfFieldDefinition[];
    lineItemColumns: LineItemColumnDefinition[];
    lists: PdfListDefinition[];
    /** The blocks of a record's own data the module offers (a quotation's items, totals, terms; none for contracts). */
    recordBlocks: RecordBlockType[];
    /** The fields new Field, Details list and QR / barcode blocks start with (CRM-433); omitted = a quotation's. */
    recordFields?: RecordFieldDefaults;
    /** Who owns a record, whose signature a Signature block can print ("Sales person", "Contract manager"). */
    ownerLabel: string;
}

// ─── Render context (plain DTO handed to the document renderer; never Prisma objects) ─────

export interface PdfAddress {
    street: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    /** Non-empty parts joined with ", " (street on its own line). */
    full: string;
}

export interface PdfLineItem {
    srNo: number;
    productName: string;
    description: string;
    note: string;
    quantity: number;
    quantityFormatted: string;
    rate: number;
    rateFormatted: string;
    grossAmount: number;
    grossAmountFormatted: string;
    /** As entered: a percentage of the Gross Amount, or an amount off the line (`discountType`). */
    discount: number;
    discountType: 'percentage' | 'amount';
    discountAmount: number;
    /** `10%` for a percentage, the money for an amount (or `-` when none). */
    discountFormatted: string;
    discountAmountFormatted: string;
    /** GST: `18%`. */
    taxRate: string;
    taxableAmount: number;
    taxableAmountFormatted: string;
    /** The line's product in the Product Catalog (blank for a typed product; Product No. only while numbers are shown). */
    productCode: string;
    hsnCode: string;
    productCategory: string;
    productType: string;
    manufacturer: string;
    /** The product's custom fields by field key, formatted (`productCustom.<fieldKey>` columns). */
    productCustom: Record<string, string>;
    /** An opportunity line's Tally Serial No (CRM-442); blank on quotations. */
    tallySerialNo: string;
    /**
     * The line's share of the GST (lineItemTaxes: adds up exactly to the totals, Lump Sum Discount included). IGST holds
     * plain GST while the company state isn't set, like the totals. All 0 / blank for a quotation without GST.
     */
    gstAmount: number;
    gstAmountFormatted: string;
    cgst: number;
    cgstFormatted: string;
    sgst: number;
    sgstFormatted: string;
    igst: number;
    igstFormatted: string;
    /** `9%`: half the GST rate for CGST + SGST, the rate for IGST / GST; blank for the other kind. */
    cgstRate: string;
    sgstRate: string;
    igstRate: string;
    /** Taxable Amount + GST Amount. */
    amountWithGst: number;
    amountWithGstFormatted: string;
}

/** One GST rate of a record: its taxable amount (after the lump-sum discount's share) and tax, split as the totals are. */
export interface PdfGstRate {
    taxRate: string;
    taxableAmount: number;
    taxableAmountFormatted: string;
    cgstRate: string;
    cgst: number;
    cgstFormatted: string;
    sgstRate: string;
    sgst: number;
    sgstFormatted: string;
    igstRate: string;
    igst: number;
    igstFormatted: string;
    gstAmount: number;
    gstAmountFormatted: string;
    amountWithGst: number;
    amountWithGstFormatted: string;
}

/** One printable bank account of the issuing company. */
export interface PdfBankAccountContext {
    accountName: string;
    bankName: string;
    accountNo: string;
    ifscCode: string;
    typeOfAccount: string;
    bankAddress: string;
    upiId: string;
    swiftCode: string;
    isDefault: boolean;
}

export interface PdfContext {
    /** The template's company details, overridden by the issuing company's (Admin › Company Details) where filled. */
    company: Omit<Theme, 'accentColor' | 'textColor' | 'fontSize' | 'lineHeight'> & {
        logoDataUri: string;
        companyPan?: string;
        companyState?: string;
        /** True when the details come from the issuing company of Admin › Company Details. */
        fromCompanyDetails?: boolean;
        /** The issuing company's active bank accounts in order (Bank Details block, Jira CRM-350). */
        bankAccounts?: PdfBankAccountContext[];
        /** Its default account (Company Bank fields); blank strings when there is none. */
        bank?: PdfBankAccountContext;
    };
    record: Record<string, unknown>;
    customer: Record<string, unknown>;
    billing: PdfAddress;
    shipping: PdfAddress;
    salesPerson: { fullName: string; phone: string; email: string; username: string };
    lineItems: PdfLineItem[];
    totals: Record<string, unknown>;
    terms: Record<string, unknown>;
    custom: Record<string, string>;
    /** Non-empty custom fields in form order. */
    customList: { key: string; label: string; value: string }[];
    /** Dates and numbers before formatting, by field path: what a field's format options work from (CRM-418). */
    raw?: Record<string, RawFieldValue>;
    /** GST by rate, as the totals work it out (a Table block list, Jira CRM-371); empty when no GST is charged. */
    gstRates?: PdfGstRate[];
    currency: string;
    /** `numberLocale`: how the company groups digits, for sums a Table block works out (CRM-371). */
    meta: { generatedAt: string; generatedBy: string; numberLocale?: 'en-IN' | 'en-US' };
    /** Module-specific alias of `record` (e.g. `quotation`). */
    [moduleAlias: string]: unknown;
}

export interface RenderMeta {
    templateId: string;
    recordId?: string;
}
