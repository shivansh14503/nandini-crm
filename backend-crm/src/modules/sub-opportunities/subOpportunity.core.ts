import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { OpportunityLineItem } from '../../generated/prisma/client.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { decimalToNumber, parseStringArray, stringifyStringArray } from '../../utils/mappers.js';
import { lineItemAmounts, roundMoney, toGstType } from '../shared/lineItemMath.js';
import { unusedProductCategories } from '../shared/lineItems.js';
import {
    billedLineIssues,
    billsRestOfParent,
    buildSubLines,
    CLOSED_LOST_STAGE,
    DRAFT,
    INVOICED,
    isLiveStatus,
    lineBilling,
    overParentMessage,
    subOpportunityTotals,
    toSubOpportunityStatus,
    type EditedParentLine,
    type ParentTotals,
    type RequestedLine,
    type SiblingSubOpportunity,
    type SubLine,
    type SubTotals,
} from './subOpportunity.billing.js';
import { SIBLING_SELECT, toParentLine, toSibling } from './subOpportunity.mapper.js';

/**
 * What sub-opportunity writes and opportunity saves share (CRM-472): building a sub-opportunity's lines and totals from
 * its parent, writing them, and the guards an opportunity save meets while it has live sub-opportunities. Kept apart
 * from the services so opportunity.service.ts can use it without importing the sub-opportunity service.
 */

/** The parent's columns billing reads. */
export interface BillingParent extends ParentTotals {
    id: string;
    productCategory: string[];
    lines: ReturnType<typeof toParentLine>[];
}

export function toBillingParent(row: {
    id: string;
    productCategoryJson: string | null;
    lumpSumDiscount: unknown;
    subtotal: unknown;
    grandTotal: unknown;
    roundOff: boolean;
    gstType: string | null;
    lineItems?: OpportunityLineItem[];
}): BillingParent {
    const money = (value: unknown) => decimalToNumber(value as Parameters<typeof decimalToNumber>[0]);
    return {
        id: row.id,
        productCategory: parseStringArray(row.productCategoryJson),
        lumpSumDiscount: money(row.lumpSumDiscount),
        subtotal: money(row.subtotal),
        grandTotal: money(row.grandTotal),
        roundOff: row.roundOff,
        gstType: toGstType(row.gstType),
        lines: [...(row.lineItems ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map(toParentLine),
    };
}

/** The parent's sub-opportunities (any status, not deleted), but `exceptId`. */
export async function loadSiblings(tx: TransactionClient | typeof prisma, opportunityId: string, exceptId?: string): Promise<SiblingSubOpportunity[]> {
    const rows = await tx.subOpportunity.findMany({
        where: { opportunityId, isDeleted: false, ...(exceptId ? { id: { not: exceptId } } : {}) },
        select: SIBLING_SELECT,
    });
    return rows.map(toSibling);
}

export const OVER_BILLED = 'OVER_BILLED';

export interface ComputedSubOpportunity {
    lines: SubLine[];
    totals: SubTotals;
    productCategory: string[];
}

/**
 * A sub-opportunity's lines, totals and Product Category from the requested lines (400 with the line problems; 409
 * OVER_BILLED when it would go over what is left of the parent's Grand Total). Product Category follows the lines: the
 * parent's categories no line holds are dropped (the CRM-177 rule).
 */
export async function computeSubOpportunity(
    tx: TransactionClient,
    parent: BillingParent,
    siblings: readonly SiblingSubOpportunity[],
    requested: readonly RequestedLine[],
): Promise<ComputedSubOpportunity> {
    const billing = lineBilling(parent.lines, siblings);
    const { lines, issues } = buildSubLines(parent.lines, billing, requested);
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
    const { totals, overBy } = subOpportunityTotals(lines, parent, siblings, billsRestOfParent(billing, lines));
    if (overBy > 0) {
        const message = overParentMessage(overBy);
        throw new HttpError(message, StatusCodes.CONFLICT, { code: OVER_BILLED, errors: [{ path: ['lineItems'], message }] });
    }
    const unused = await unusedProductCategories(tx, parent.productCategory, lines.map((line) => ({ productId: line.productId ?? undefined })));
    return { lines, totals, productCategory: parent.productCategory.filter((c) => !unused.includes(c)) };
}

/** Column values of a computed sub-opportunity (its totals and Product Category). */
export const computedData = (computed: ComputedSubOpportunity) => ({
    productCategoryJson: stringifyStringArray(computed.productCategory),
    lumpSumDiscount: computed.totals.lumpSumDiscount,
    totalAmount: computed.totals.totalAmount,
    totalDiscount: computed.totals.totalDiscount,
    subtotal: computed.totals.subtotal,
    actualBeforeTax: computed.totals.actualBeforeTax,
    totalTax: computed.totals.totalTax,
    roundOffAmount: computed.totals.roundOffAmount,
    grandTotal: computed.totals.grandTotal,
});

/** Replaces a sub-opportunity's lines with the computed ones. */
export async function writeSubLines(tx: TransactionClient, subOpportunityId: string, lines: readonly SubLine[], { isNew = false } = {}): Promise<void> {
    if (!isNew) await tx.subOpportunityLineItem.deleteMany({ where: { subOpportunityId } });
    if (lines.length === 0) return;
    await tx.subOpportunityLineItem.createMany({
        data: lines.map((line, index) => ({
            subOpportunityId,
            parentLineItemId: line.parentLineItemId,
            productId: line.productId,
            productName: line.productName,
            quantity: line.quantity,
            rate: line.rate,
            discount: line.discount,
            discountType: line.discountType,
            taxRate: line.taxRate,
            ...lineItemAmounts(line),
            description: line.description || null,
            note: line.note || null,
            tallySerialNo: line.tallySerialNo || null,
            sortOrder: index,
        })),
    });
}

/** A sub-opportunity's own lines as a request (to recompute it against the parent as it is now). */
export const asRequested = (lines: readonly { parentLineItemId: string; quantity: unknown; tallySerialNo: string | null; description: string | null; note: string | null }[]): RequestedLine[] =>
    lines.map((line) => ({
        parentLineItemId: line.parentLineItemId,
        quantity: decimalToNumber(line.quantity as Parameters<typeof decimalToNumber>[0]),
        tallySerialNo: line.tallySerialNo ?? '',
        description: line.description ?? '',
        note: line.note ?? '',
    }));

// ── The parent's side ────────────────────────────────────────────────────────

export const HAS_SUB_OPPORTUNITIES = 'HAS_SUB_OPPORTUNITIES';

/** Codes of the opportunities among `ids` that have a live (Draft or Invoiced) sub-opportunity. */
export async function opportunitiesWithLiveSubOpportunities(tx: TransactionClient, ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await tx.subOpportunity.findMany({
        where: { opportunityId: { in: [...ids] }, isDeleted: false, status: { not: 'Cancelled' } },
        select: { opportunityId: true, subOpportunityCode: true },
        orderBy: { sequence: 'asc' },
    });
    return new Map(rows.map((row) => [row.opportunityId, row.subOpportunityCode]));
}

/** 409 when any of `ids` still has a live sub-opportunity: it can't be deleted until they are cancelled. */
export async function assertNoLiveSubOpportunities(tx: TransactionClient, ids: readonly string[]): Promise<void> {
    const held = await opportunitiesWithLiveSubOpportunities(tx, ids);
    if (held.size === 0) return;
    const codes = [...held.values()];
    const message =
        ids.length === 1
            ? `This opportunity has sub-opportunity ${codes[0]}, so it can't be deleted. Cancel or delete its sub-opportunities first.`
            : `${held.size} of these opportunities have sub-opportunities (${codes.slice(0, 3).join(', ')}${codes.length > 3 ? '…' : ''}), so they can't be deleted. Cancel or delete their sub-opportunities first.`;
    throw new HttpError(message, StatusCodes.CONFLICT, { code: HAS_SUB_OPPORTUNITIES });
}

export const closedLostMessage = 'This opportunity has sub-opportunities, so it can\'t be Closed Lost. Cancel or delete them first.';
export const invoiceLockedMessage = (label: string) => `${label} is locked: this opportunity is billed in parts through its sub-opportunities.`;
export const lumpSumLockedMessage = 'Lump Sum Discount and Round Off are locked: a sub-opportunity of this opportunity is already invoiced.';

/** What an opportunity save is about to store, for the guards. */
export interface ParentSave {
    salesStage: string;
    invoiceNo?: string | null;
    invoiceDate?: string | null;
    lumpSumDiscount: number;
    roundOff: boolean;
    /** Only when the save sends its lines. */
    lineItems?: readonly EditedParentLine[];
}

/**
 * The guards of an opportunity save while it has live sub-opportunities (CRM-472): no Closed Lost; its own Invoice No
 * and Invoice Date stay empty (billed in parts); lines they bill keep their product, Rate, Discount, GST, serials and
 * at least the quantity billed; once one is Invoiced, Lump Sum Discount and Round Off stay as they are. Throws 400
 * with every problem.
 */
export async function assertParentSaveAllowed(
    tx: TransactionClient,
    parent: Parameters<typeof toBillingParent>[0],
    save: ParentSave,
): Promise<void> {
    const siblings = await loadSiblings(tx, parent.id);
    const live = siblings.filter((s) => isLiveStatus(s.status));
    if (live.length === 0) return;
    const before = toBillingParent(parent);
    const issues: ApiFieldError[] = [];
    if (save.salesStage.trim() === CLOSED_LOST_STAGE) issues.push({ path: ['salesStage'], message: closedLostMessage });
    if ((save.invoiceNo ?? '').trim() !== '') issues.push({ path: ['invoiceNo'], message: invoiceLockedMessage('Invoice No') });
    if ((save.invoiceDate ?? '').trim() !== '') issues.push({ path: ['invoiceDate'], message: invoiceLockedMessage('Invoice Date') });
    const anyInvoiced = live.some((s) => toSubOpportunityStatus(s.status) === INVOICED);
    if (anyInvoiced && (roundMoney(save.lumpSumDiscount) !== before.lumpSumDiscount || save.roundOff !== before.roundOff)) {
        issues.push({ path: ['lumpSumDiscount'], message: lumpSumLockedMessage });
    }
    if (save.lineItems) issues.push(...billedLineIssues(before.lines, lineBilling(before.lines, siblings), siblings, save.lineItems));
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
}

/**
 * After an opportunity save: its Draft sub-opportunities take the parent's new Lump Sum Discount share, Round Off and
 * GST split (their lines' product, Rate, Discount and GST can't have changed: the guards keep billed lines as they are).
 * A Draft that no longer fits is left as it was; its own next save or Mark as Invoiced says what is wrong.
 */
export async function refreshDraftSubOpportunities(tx: TransactionClient, parentRow: Parameters<typeof toBillingParent>[0], username: string): Promise<void> {
    const drafts = await tx.subOpportunity.findMany({
        where: { opportunityId: parentRow.id, isDeleted: false, status: DRAFT },
        select: { id: true, lineItems: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { sequence: 'asc' },
    });
    if (drafts.length === 0) return;
    const parent = toBillingParent(parentRow);
    for (const draft of drafts) {
        const siblings = await loadSiblings(tx, parent.id, draft.id);
        let computed: ComputedSubOpportunity;
        try {
            computed = await computeSubOpportunity(tx, parent, siblings, asRequested(draft.lineItems));
        } catch (err) {
            if (err instanceof HttpError) continue;
            throw err;
        }
        await tx.subOpportunity.update({
            where: { id: draft.id },
            data: { ...computedData(computed), roundOff: parent.roundOff, gstType: parent.gstType, updatedBy: username },
        });
        await writeSubLines(tx, draft.id, computed.lines);
    }
}
