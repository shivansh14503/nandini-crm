import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../utils/httpError.js';
import { decimalToNumber, parseStringArray, text } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertRecordAccess } from '../../shared/accessControl.js';
import { lineItemsInclude } from '../../shared/lineItems.js';
import { toDiscountType, toGstType } from '../../shared/lineItemMath.js';
import { joinSerials, splitSerials } from '../../opportunities/opportunity.tallySerials.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import type { PdfContext } from '../pdf.types.js';
import type { ContextBuildInput, PdfModuleAdapter, RecordMeta, PdfRecordAccess } from './contextTypes.js';
import { assembleOpportunityContext, buildSampleOpportunityContext, OPPORTUNITY_SOURCE_INCLUDE, opportunitySourceOf, opportunityPdfAdapter, type OpportunitySource } from './opportunityContext.js';
import { amountValue, dateValue, listValue } from './recordContext.js';

/**
 * A sub-opportunity prints with the opportunity PDF templates (CRM-474): the parent's details, customer and sales
 * person, with the sub-opportunity's own lines, totals, Product Category, Invoice No / Date and number
 * (`opportunity.subOpportunityCode`). Its lines print their parent line's product columns.
 */

const notFound = () => HttpError.notFound('Sub-opportunity not found');

const SUB_INCLUDE = { lineItems: lineItemsInclude } as const;

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const [sub, shown] = await Promise.all([
        prisma.subOpportunity.findFirst({ where: { id: recordId, isDeleted: false }, select: { id: true, subOpportunityCode: true, opportunityId: true, updatedAt: true } }),
        shownNumberModules(),
    ]);
    if (!sub) throw notFound();
    const parent = await prisma.opportunity.findFirst({
        where: { id: sub.opportunityId, isDeleted: false },
        select: { id: true, organizationName: true, contact: true, assignedTo: true, createdBy: true },
    });
    if (!parent) throw notFound();
    assertRecordAccess(user, parent, 'opportunities', access);
    const code = shown.has('subOpportunity') ? sub.subOpportunityCode : '';
    // The parent's meta (branding, signature, what else changes the print) with the sub-opportunity's own name and date.
    const parentMeta = await opportunityPdfAdapter.loadRecordMeta(parent.id, user, access);
    const who = parent.organizationName || parent.contact;
    return {
        ...parentMeta,
        id: sub.id,
        updatedAt: sub.updatedAt > parentMeta.updatedAt ? sub.updatedAt : parentMeta.updatedAt,
        // The parent's values (customer, its name, owner; its number only while opportunity numbers are shown) with its
        // own number, while sub-opportunity numbers are shown (Document Series).
        fileName: { ...parentMeta.fileName, number: code, opportunityNumber: parentMeta.fileName.number ?? '' },
        title: [code, who].filter(Boolean).join(' · ') || 'Sub-opportunity',
    };
}

/** The parent's PDF source with the sub-opportunity's lines, totals and own values in place of the parent's. */
export async function subOpportunitySource(recordId: string): Promise<OpportunitySource> {
    const sub = await prisma.subOpportunity.findFirst({ where: { id: recordId, isDeleted: false }, include: SUB_INCLUDE });
    if (!sub) throw notFound();
    const parent = await prisma.opportunity.findFirst({ where: { id: sub.opportunityId, isDeleted: false }, include: OPPORTUNITY_SOURCE_INCLUDE });
    if (!parent) throw notFound();
    const [source, shown] = await Promise.all([opportunitySourceOf(parent), shownNumberModules()]);
    const parentLines = new Map(source.base.lineItems.map((line, index) => [parent.lineItems[index]?.id, line]));
    return {
        base: {
            ...source.base,
            id: sub.id,
            totals: {
                totalAmount: decimalToNumber(sub.totalAmount),
                totalDiscount: decimalToNumber(sub.totalDiscount),
                lumpSumDiscount: decimalToNumber(sub.lumpSumDiscount),
                subtotal: decimalToNumber(sub.subtotal),
                actualBeforeTax: decimalToNumber(sub.actualBeforeTax),
                gstType: toGstType(sub.gstType),
                totalTax: decimalToNumber(sub.totalTax),
                roundOff: sub.roundOff,
                roundOffAmount: decimalToNumber(sub.roundOffAmount),
                grandTotal: decimalToNumber(sub.grandTotal),
            },
            lineItems: sub.lineItems.map((item) => ({
                product: parentLines.get(item.parentLineItemId)?.product ?? null,
                productName: item.productName,
                description: text(item.description),
                note: text(item.note),
                quantity: decimalToNumber(item.quantity),
                rate: decimalToNumber(item.rate),
                grossAmount: decimalToNumber(item.grossAmount),
                discount: decimalToNumber(item.discount),
                discountType: toDiscountType(item.discountType),
                discountAmount: decimalToNumber(item.discountAmount),
                taxRate: item.taxRate,
                taxableAmount: decimalToNumber(item.taxableAmount),
                tallySerialNo: joinSerials(splitSerials(item.tallySerialNo)),
            })),
        },
        values: {
            ...source.values,
            subOpportunityCode: shown.has('subOpportunity') ? sub.subOpportunityCode : '',
            productCategory: listValue(parseStringArray(sub.productCategoryJson)),
            actualBeforeTax: amountValue(decimalToNumber(sub.actualBeforeTax)),
            invoiceNo: text(sub.invoiceNo),
            invoiceDate: dateValue(sub.invoiceDate),
        },
    };
}

export async function buildSubOpportunityPdfContext(recordId: string, input: ContextBuildInput): Promise<PdfContext> {
    return assembleOpportunityContext(await subOpportunitySource(recordId), input);
}

/** Prints with the OPPORTUNITY templates; its PDF events go on the sub-opportunity's own trail. */
export const subOpportunityPdfAdapter = {
    auditEntityType: 'SubOpportunity',
    fileNameDocument: 'SUB_OPPORTUNITY',
    loadRecordMeta,
    buildContext: buildSubOpportunityPdfContext,
    buildSampleContext: buildSampleOpportunityContext,
} satisfies PdfModuleAdapter;
