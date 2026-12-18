import type { SubOpportunity, SubOpportunityListRow } from '@/types/subOpportunity.types';

/**
 * The record the Sub-opportunities drawer layout reads: the parent's details (live while In Process, as they were at
 * Mark as Closed Won once Closed Won) with the sub-opportunity's own number, Status, Invoice No / Date, Product
 * Category, lines and totals in their place. A list row (no details or lines yet) gives what it has; the lines show as
 * loading until the record is in. Used by its drawer and by the Drawer Layout builder's preview of a real one (CRM-634).
 */
export function subOpportunityLayoutRecord(sub: SubOpportunity | SubOpportunityListRow): Record<string, unknown> {
    const own = {
        id: sub.id,
        subOpportunityCode: sub.subOpportunityCode,
        opportunityCode: sub.opportunityCode,
        status: sub.status,
        invoiceNo: sub.invoiceNo,
        invoiceDate: sub.invoiceDate,
        productCategory: sub.productCategory,
        assignedTo: sub.assignedTo,
        lumpSumDiscount: sub.lumpSumDiscount,
        totalAmount: sub.totalAmount,
        totalDiscount: sub.totalDiscount,
        subtotal: sub.subtotal,
        actualBeforeTax: sub.actualBeforeTax,
        gstType: sub.gstType,
        totalTax: sub.totalTax,
        roundOff: sub.roundOff,
        roundOffAmount: sub.roundOffAmount,
        grandTotal: sub.grandTotal,
        createdAt: sub.createdAt,
        createdBy: sub.createdBy,
        updatedAt: sub.updatedAt,
        updatedBy: sub.updatedBy,
    };
    if ('lineItems' in sub && sub.details) return { ...sub.details, ...own, lineItems: sub.lineItems };
    const row = sub as SubOpportunityListRow;
    return { organizationName: row.organizationName, organizationId: row.organizationId, ...own };
}
