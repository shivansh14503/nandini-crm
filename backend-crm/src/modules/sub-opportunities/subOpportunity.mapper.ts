import type { OpportunityLineItem, Prisma, SubOpportunity, SubOpportunityLineItem } from '../../generated/prisma/client.js';
import { decimalToNumber, parseStringArray, text, toDateOnly, toIso } from '../../utils/mappers.js';
import { toDiscountType, toGstType, type GstType, type LineItemDiscountType } from '../shared/lineItemMath.js';
import type { OpportunityDto } from '../opportunities/opportunity.mapper.js';
import { SUB_OPPORTUNITY_PARENT_ONLY_FIELDS } from '../drawer-layouts/document/index.js';
import {
    toLineBillBy,
    toSubOpportunityStatus,
    type BillingSummary,
    type BilledLine,
    type LineBillBy,
    type ParentLine,
    type SiblingSubOpportunity,
    type SubOpportunityStatus,
} from './subOpportunity.billing.js';

export type SubOpportunityRow = SubOpportunity & { lineItems?: SubOpportunityLineItem[] };

/**
 * A sub-opportunity line (frontend `SubOpportunityLineItem`): the shared line item shape plus the parent line it bills
 * and how (a line split by amount is Quantity 1 × the amount billed, CRM-614).
 */
export interface SubOpportunityLineDto {
    id: string;
    parentLineItemId: string;
    billBy: LineBillBy;
    productId: string;
    productName: string;
    quantity: number;
    rate: number;
    grossAmount: number;
    discount: number;
    discountType: LineItemDiscountType;
    discountAmount: number;
    taxRate: string;
    taxableAmount: number;
    description: string;
    note: string;
    tallySerialNo: string;
}

/**
 * The parent's Commission and Documentation fields (CRM-617): they belong to the deal, so a sub-opportunity never
 * shows them (they stay on the opportunity). One list with the drawer layouts', which leave them out too.
 */
type ParentOnlyField = (typeof SUB_OPPORTUNITY_PARENT_ONLY_FIELDS)[number] & keyof OpportunityDto;

/**
 * The parent's details a sub-opportunity shows read-only: the opportunity as it is now while In Process, or as it was
 * at Mark as Closed Won (`frozenDetailsJson`). Its own lines and totals, and the deal's Commission and Documentation
 * (SUB_OPPORTUNITY_PARENT_ONLY_FIELDS), are not part of them.
 */
export type SubOpportunityDetails = Omit<
    OpportunityDto,
    | ParentOnlyField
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

/** `SubOpportunity` from frontend-crm/src/types/subOpportunity.types.ts. */
export interface SubOpportunityDto {
    id: string;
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
    lineItems: SubOpportunityLineDto[];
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
    /** The record view only (not list rows). */
    details?: SubOpportunityDetails;
    createdBy: string;
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
}

/** A list row: no lines or details, the parent's number, organization and owner. */
export interface SubOpportunityListDto extends Omit<SubOpportunityDto, 'lineItems' | 'details'> {
    organizationName: string;
    organizationId: string;
}

export interface ParentSummaryRow {
    id: string;
    opportunityCode: string;
    organizationName: string;
    organizationId: string | null;
    assignedTo: string;
    createdBy: string;
}

const money = decimalToNumber;

export function toSubOpportunityLineDtos(rows: readonly SubOpportunityLineItem[] | undefined): SubOpportunityLineDto[] {
    return [...(rows ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((row) => ({
            id: row.id,
            parentLineItemId: row.parentLineItemId,
            billBy: toLineBillBy(row.billBy),
            productId: row.productId ?? '',
            productName: row.productName,
            quantity: money(row.quantity),
            rate: money(row.rate),
            grossAmount: money(row.grossAmount),
            discount: money(row.discount),
            discountType: toDiscountType(row.discountType),
            discountAmount: money(row.discountAmount),
            taxRate: row.taxRate,
            taxableAmount: money(row.taxableAmount),
            description: row.description ?? '',
            note: row.note ?? '',
            tallySerialNo: row.tallySerialNo ?? '',
        }));
}

function baseDto(row: SubOpportunityRow, parent: Pick<ParentSummaryRow, 'opportunityCode' | 'assignedTo' | 'createdBy'>) {
    return {
        id: row.id,
        subOpportunityCode: row.subOpportunityCode,
        opportunityId: row.opportunityId,
        opportunityCode: parent.opportunityCode,
        status: toSubOpportunityStatus(row.status),
        invoiceNo: text(row.invoiceNo),
        invoiceDate: toDateOnly(row.invoiceDate),
        closedWonAt: row.closedWonAt ? toIso(row.closedWonAt) : null,
        closedWonBy: text(row.closedWonBy),
        productCategory: parseStringArray(row.productCategoryJson),
        assignedTo: parent.assignedTo,
        opportunityCreatedBy: parent.createdBy,
        lumpSumDiscount: money(row.lumpSumDiscount),
        totalAmount: money(row.totalAmount),
        totalDiscount: money(row.totalDiscount),
        subtotal: money(row.subtotal),
        actualBeforeTax: money(row.actualBeforeTax),
        gstType: toGstType(row.gstType),
        totalTax: money(row.totalTax),
        roundOff: row.roundOff,
        roundOffAmount: money(row.roundOffAmount),
        grandTotal: money(row.grandTotal),
        createdBy: row.createdBy,
        updatedBy: text(row.updatedBy),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
    };
}

export function toSubOpportunityDto(row: SubOpportunityRow, parent: ParentSummaryRow, details?: SubOpportunityDetails): SubOpportunityDto {
    return { ...baseDto(row, parent), lineItems: toSubOpportunityLineDtos(row.lineItems), ...(details ? { details } : {}) };
}

export function toSubOpportunityListDto(row: SubOpportunityRow, parent: ParentSummaryRow): SubOpportunityListDto {
    return {
        ...baseDto(row, parent),
        organizationName: parent.organizationName,
        organizationId: text(parent.organizationId),
    };
}

/** The parent opportunity's details without its lines, totals, Commission and Documentation (what a sub-opportunity shows, and freezes). */
export function detailsOf(parent: OpportunityDto): SubOpportunityDetails {
    return withoutParentOnlyFields(detailsWithTotalsOff(parent));
}

/** Details without the deal's Commission and Documentation (also details frozen before CRM-617 kept them). */
function withoutParentOnlyFields<T extends object>(details: T): Omit<T, ParentOnlyField> {
    const copy = { ...details } as Record<string, unknown>;
    for (const key of SUB_OPPORTUNITY_PARENT_ONLY_FIELDS) delete copy[key];
    return copy as Omit<T, ParentOnlyField>;
}

/** The opportunity without its lines and totals (the sub-opportunity has its own). */
function detailsWithTotalsOff(parent: OpportunityDto) {
    const {
        lineItems: _lines,
        removedProductCategories: _removed,
        hasSubOpportunities: _hasSubs,
        lumpSumDiscount: _lump,
        totalAmount: _total,
        totalDiscount: _discount,
        subtotal: _subtotal,
        actualBeforeTax: _actual,
        gstType: _gst,
        totalTax: _tax,
        roundOff: _roundOff,
        roundOffAmount: _roundOffAmount,
        grandTotal: _grand,
        ...details
    } = parent;
    return details;
}

export function parseFrozenDetails(json: string | null | undefined): SubOpportunityDetails | undefined {
    if (!json) return undefined;
    try {
        const value: unknown = JSON.parse(json);
        return value && typeof value === 'object' && !Array.isArray(value) ? (withoutParentOnlyFields(value) as SubOpportunityDetails) : undefined;
    } catch {
        return undefined;
    }
}

/** A saved parent line in the shape billing reads; `billBy` follows its product's Product Type. */
export function toParentLine(row: OpportunityLineItem, billBy: LineBillBy): ParentLine {
    return {
        id: row.id,
        billBy,
        productId: row.productId,
        productName: row.productName,
        quantity: money(row.quantity),
        rate: money(row.rate),
        discount: money(row.discount),
        discountType: toDiscountType(row.discountType),
        taxRate: row.taxRate,
        description: row.description ?? '',
        note: row.note ?? '',
        tallySerialNo: row.tallySerialNo ?? '',
    };
}

export const SIBLING_SELECT = {
    id: true,
    status: true,
    lumpSumDiscount: true,
    grandTotal: true,
    lineItems: { select: { parentLineItemId: true, billBy: true, quantity: true, grossAmount: true, discount: true, tallySerialNo: true } },
} as const;
export type SiblingRow = Prisma.SubOpportunityGetPayload<{ select: typeof SIBLING_SELECT }>;

export function toSibling(row: SiblingRow): SiblingSubOpportunity {
    return {
        status: row.status,
        lumpSumDiscount: money(row.lumpSumDiscount),
        grandTotal: money(row.grandTotal),
        lines: row.lineItems.map(
            (line): BilledLine => ({
                parentLineItemId: line.parentLineItemId,
                billBy: toLineBillBy(line.billBy),
                quantity: money(line.quantity),
                grossAmount: money(line.grossAmount),
                discount: money(line.discount),
                tallySerialNo: line.tallySerialNo ?? '',
            }),
        ),
    };
}

/** GET /opportunities/:id/billing. */
export interface OpportunityBillingDto extends BillingSummary {
    /** Whether a sub-opportunity can be made now, and why not. */
    canCreate: boolean;
    reason: string;
    /** The parent's sub-opportunities (any status), newest first. */
    subOpportunities: SubOpportunityListDto[];
}

/** A parent line as the sub-opportunity editor offers it: its terms and what is left of it to bill. */
export interface BillableParentLineDto extends ParentLine {
    ordered: number;
    billed: number;
    left: number;
    /** A line with several Tally serials: the ones no other live sub-opportunity carries. */
    serialsLeft: string[];
}

/** POST /opportunities/:id/sub-opportunities/preview (the editor's live totals; nothing is saved). */
export interface SubOpportunityPreviewDto {
    /** Every line of the parent, with what is left (this In Process one's own lines not counted). */
    parentLines: BillableParentLineDto[];
    /** The lines as they would be saved (amounts worked out). */
    lineItems: Omit<SubOpportunityLineDto, 'id'>[];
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
    /** What the save would refuse (line problems, going over the parent); empty when it can be saved. */
    issues: { path: string[]; message: string }[];
}
