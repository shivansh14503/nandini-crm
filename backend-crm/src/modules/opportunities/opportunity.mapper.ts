import type { Opportunity, OpportunityLineItem, Prisma } from '../../generated/prisma/client.js';
import { decimalToNumber, fromDateOnly, fromOptionalDateOnly, nullable, parseCustomFields, parseStringArray, serializeCustomFields, stringifyStringArray, text, toDateOnly, toIso } from '../../utils/mappers.js';
import { toGstType, toLineItemDtos, toLineItemProducts, type GstType, type LineItemDto, type LineItemProductDto, type LineItemTotals } from '../shared/lineItems.js';
import { toRecordFileDto, type RecordFileDto } from '../files/recordFile.service.js';
import type { OpportunityDocumentRow } from '../documents/document.sync.js';
import type { OpportunityInput } from './opportunity.validator.js';

export type OpportunityRow = Opportunity & {
    lineItems?: OpportunityLineItem[];
    /** The Documentation section's document (Document table), loaded with `OPPORTUNITY_DOCUMENT_INCLUDE`. */
    document?: OpportunityDocumentRow | null;
    /** Its live sub-opportunities. */
    subOpportunities?: { id: string }[];
};

/** `Opportunity` from frontend-crm/src/types/opportunity.types.ts. */
export interface OpportunityDto {
    id: string;
    /**
     * Only on a save's response (CRM-191): the Product Categories this save dropped because no line item holds them,
     * for the "was removed" message. Never stored.
     */
    removedProductCategories?: string[];
    opportunityCode: string;
    productCategory: string[];
    contact: string;
    contactId?: string;
    organizationName: string;
    organizationId?: string;
    contactNumber: string;
    contactEmail: string;
    referredBy: string;
    /** The Referral picked as Referred By; absent for a legacy free-text value. */
    referredById?: string;
    partnerCompany: string;
    type: string;
    salesStage: string;
    leadSource: string;
    leadGivenBy: string;
    nextFollowupDate: string;
    nextFollowupTime: string;
    followupType: string;
    customerResponse: string;
    remarks: string;
    description: string;
    assignedTo: string;
    invoiceNo: string;
    invoiceDate: string;
    /** Advance received from the customer (CRM-387); null when none was entered. */
    advanceAmount: number | null;
    commission: string;
    /** Set only when Commission is Yes. */
    commissionAmount: number | null;
    /** Self / Other while Commission is Yes; empty otherwise. */
    commissionType: string;
    /** The commission payee's bank details (Commission Type Other only). */
    accountName: string;
    accountNo: string;
    bankName: string;
    ifscCode: string;
    panNumber: string;
    addDocument: string;
    /** The document's details and file (Upload Doc), kept only while Add Document is Yes. */
    documentNo: string;
    documentDate: string;
    documentFile: RecordFileDto | null;
    lineItems: LineItemDto[];
    lumpSumDiscount: number;
    /** Gross Amount. */
    totalAmount: number;
    totalDiscount: number;
    /** Total Taxable Amount. */
    subtotal: number;
    /** Actual (Before Tax): Total Taxable Amount − Lump Sum Discount. */
    actualBeforeTax: number;
    /** IGST or CGST_SGST as saved; null = plain GST (no company state then). */
    gstType: GstType | null;
    totalTax: number;
    /** Round Off checkbox. */
    roundOff: boolean;
    roundOffAmount: number;
    grandTotal: number;
    /** It has a sub-opportunity (absent when none): only roles with Edit after sub-opportunity may edit it (CRM-694). */
    hasSubOpportunities?: true;
    /** Closed Won On (CRM-671): when the deal was won, set by the system; null in any other stage. */
    closedWonAt: string | null;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    /** Username of the last editor; empty until the record is first modified. */
    updatedBy: string;
    /** Admin-defined custom field values keyed by FormFieldDefinition.fieldKey. */
    customFields: Record<string, unknown>;
}

/**
 * A list row (CRM-159, lean list responses): the record without its line items, plus each line's product (the
 * Products column and filter, related-record matching). The drawer loads the full record by id.
 */
export type OpportunityListDto = Omit<OpportunityDto, 'lineItems'> & { lineItemProducts: LineItemProductDto[] };

export type OpportunityListRowSource = Omit<OpportunityRow, 'lineItems'> & { lineItems?: { productId: string | null; productName: string }[] };

export function toOpportunityListDto(row: OpportunityListRowSource): OpportunityListDto {
    const { lineItems: _full, ...dto } = toOpportunityDto({ ...row, lineItems: undefined });
    return { ...dto, lineItemProducts: toLineItemProducts(row.lineItems) };
}

export function toOpportunityDto(row: OpportunityRow): OpportunityDto {
    return {
        id: row.id,
        opportunityCode: row.opportunityCode,
        productCategory: parseStringArray(row.productCategoryJson),
        contact: row.contact,
        contactId: row.contactId ?? undefined,
        organizationName: row.organizationName,
        organizationId: row.organizationId ?? undefined,
        contactNumber: text(row.contactNumber),
        contactEmail: text(row.contactEmail),
        referredBy: text(row.referredBy),
        referredById: row.referredById ?? undefined,
        partnerCompany: text(row.partnerCompany),
        type: text(row.type),
        salesStage: row.salesStage,
        leadSource: text(row.leadSource),
        leadGivenBy: text(row.leadGivenBy),
        nextFollowupDate: toDateOnly(row.nextFollowupDate),
        nextFollowupTime: text(row.nextFollowupTime),
        followupType: text(row.followupType),
        customerResponse: text(row.customerResponse),
        remarks: text(row.remarks),
        description: text(row.description),
        assignedTo: row.assignedTo,
        invoiceNo: text(row.invoiceNo),
        invoiceDate: toDateOnly(row.invoiceDate),
        advanceAmount: row.advanceAmount === null ? null : decimalToNumber(row.advanceAmount),
        commission: text(row.commission),
        commissionAmount: row.commissionAmount === null ? null : decimalToNumber(row.commissionAmount),
        commissionType: text(row.commissionType),
        accountName: text(row.accountName),
        accountNo: text(row.accountNo),
        bankName: text(row.bankName),
        ifscCode: text(row.ifscCode),
        panNumber: text(row.panNumber),
        addDocument: text(row.addDocument),
        documentNo: text(row.document?.documentNo),
        documentDate: toDateOnly(row.document?.documentDate ?? null),
        documentFile: row.document?.documentFile ? toRecordFileDto(row.document.documentFile) : null,
        lineItems: toLineItemDtos(row.lineItems),
        lumpSumDiscount: decimalToNumber(row.lumpSumDiscount),
        totalAmount: decimalToNumber(row.totalAmount),
        totalDiscount: decimalToNumber(row.totalDiscount),
        subtotal: decimalToNumber(row.subtotal),
        actualBeforeTax: decimalToNumber(row.actualBeforeTax),
        gstType: toGstType(row.gstType),
        totalTax: decimalToNumber(row.totalTax),
        roundOff: row.roundOff,
        roundOffAmount: decimalToNumber(row.roundOffAmount),
        grandTotal: decimalToNumber(row.grandTotal),
        ...(row.subOpportunities?.length ? { hasSubOpportunities: true as const } : {}),
        closedWonAt: row.closedWonAt ? toIso(row.closedWonAt) : null,
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
        createdBy: row.createdBy,
        updatedBy: row.updatedBy ?? '',
        customFields: parseCustomFields(row.customDataJson),
    };
}

/**
 * Commission Type and the payee's bank details. The form's field rules fill in the type from the amount (CRM-607) and
 * clear what a record keeps without a commission or below Other (CRM-410).
 */
function commissionColumns(input: OpportunityInput) {
    return {
        commissionType: nullable(input.commissionType),
        accountName: nullable(input.accountName),
        accountNo: nullable(input.accountNo),
        bankName: nullable(input.bankName),
        ifscCode: nullable(input.ifscCode),
        panNumber: nullable(input.panNumber),
    };
}

/** Writable scalar columns; links, computed totals and the won date come from the service. */
export function toOpportunityData(
    input: OpportunityInput,
    links: { organization: { id: string | null; name: string }; contact: { id: string | null; name: string } },
    totals: LineItemTotals,
    gstType: GstType | null,
): Omit<Prisma.OpportunityUncheckedCreateInput, 'opportunityCode' | 'createdBy'> {
    return {
        customDataJson: serializeCustomFields(input.customFields),
        productCategoryJson: stringifyStringArray(input.productCategory),
        contact: links.contact.name,
        contactId: links.contact.id,
        organizationName: links.organization.name,
        organizationId: links.organization.id,
        contactNumber: nullable(input.contactNumber),
        contactEmail: input.contactEmail ?? null,
        referredBy: nullable(input.referredBy),
        referredById: nullable(input.referredById),
        // Emptied by the field rules when Lead Source isn't Partner (CRM-410).
        partnerCompany: nullable(input.partnerCompany),
        type: nullable(input.type),
        salesStage: input.salesStage,
        advanceAmount: input.advanceAmount ?? null,
        leadSource: nullable(input.leadSource),
        leadGivenBy: nullable(input.leadGivenBy),
        nextFollowupDate: fromOptionalDateOnly(input.nextFollowupDate),
        nextFollowupTime: nullable(input.nextFollowupTime),
        followupType: input.followupType ?? 'Call',
        customerResponse: nullable(input.customerResponse),
        remarks: nullable(input.remarks),
        description: nullable(input.description),
        assignedTo: input.assignedTo,
        invoiceNo: nullable(input.invoiceNo),
        invoiceDate: input.invoiceDate ? fromDateOnly(input.invoiceDate) : null,
        commission: input.commission ?? null,
        commissionAmount: input.commissionAmount ?? null,
        ...commissionColumns(input),
        // The document itself is written to the Document table (syncOpportunityDocument).
        addDocument: input.addDocument,
        lumpSumDiscount: input.lumpSumDiscount,
        roundOff: input.roundOff,
        gstType,
        ...totals,
    };
}
