import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { OpportunityLineItem } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { decimalToNumber, parseStringArray, stringifyStringArray } from '../../utils/mappers.js';
import { CLOSED_LOST_STAGE } from '../opportunities/opportunity.validator.js';
import { canDo } from '../shared/accessControl.js';
import { lineItemAmounts, roundMoney, toGstType } from '../shared/lineItemMath.js';
import { unusedProductCategories } from '../shared/lineItems.js';
import {
    billByForProductType,
    billedLineIssues,
    billsRestOfParent,
    buildSubLines,
    CLOSED_WON,
    IN_PROCESS,
    lineBilling,
    overParentMessage,
    subOpportunityTotals,
    toLineBillBy,
    toSubOpportunityStatus,
    type EditedParentLine,
    type LineBillBy,
    type ParentTotals,
    type RequestedLine,
    type SiblingSubOpportunity,
    type SubLine,
    type SubTotals,
} from './subOpportunity.billing.js';
import { SIBLING_SELECT, toParentLine, toSibling } from './subOpportunity.mapper.js';

/**
 * What sub-opportunity writes and opportunity saves share (CRM-472): building a sub-opportunity's lines and totals from
 * its parent, writing them, and the guards an opportunity save meets while it has sub-opportunities. Kept apart
 * from the services so opportunity.service.ts can use it without importing the sub-opportunity service.
 */

/** The parent's columns billing reads. */
export interface BillingParent extends ParentTotals {
    id: string;
    productCategory: string[];
    lines: ReturnType<typeof toParentLine>[];
}

/** The opportunity columns billing reads. */
export interface BillingParentRow {
    id: string;
    productCategoryJson: string | null;
    lumpSumDiscount: unknown;
    subtotal: unknown;
    grandTotal: unknown;
    roundOff: boolean;
    gstType: string | null;
    lineItems?: OpportunityLineItem[];
}

/** `row` in the shape billing reads; `billByOf` says how each line's product is split (by its Product Type). */
function toBillingParent(row: BillingParentRow, billByOf: (productId: string | null) => LineBillBy): BillingParent {
    const money = (value: unknown) => decimalToNumber(value as Parameters<typeof decimalToNumber>[0]);
    return {
        id: row.id,
        productCategory: parseStringArray(row.productCategoryJson),
        lumpSumDiscount: money(row.lumpSumDiscount),
        subtotal: money(row.subtotal),
        grandTotal: money(row.grandTotal),
        roundOff: row.roundOff,
        gstType: toGstType(row.gstType),
        lines: [...(row.lineItems ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map((line) => toParentLine(line, billByOf(line.productId))),
    };
}

/**
 * The parent as billing reads it, each line split by its product's Product Type (CRM-614): a Service by amount, any
 * other product (or a typed one with no catalogue product) by quantity.
 */
export async function loadBillingParent(tx: TransactionClient | typeof prisma, row: BillingParentRow): Promise<BillingParent> {
    const ids = [...new Set((row.lineItems ?? []).map((line) => line.productId).filter((id): id is string => Boolean(id)))];
    const products = ids.length > 0 ? await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, type: true } }) : [];
    const types = new Map(products.map((p) => [p.id, p.type]));
    return toBillingParent(row, (productId) => billByForProductType(productId ? types.get(productId) : null));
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
            billBy: line.billBy,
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

type StoredSubLine = {
    parentLineItemId: string;
    billBy: string;
    quantity: unknown;
    grossAmount: unknown;
    tallySerialNo: string | null;
    description: string | null;
    note: string | null;
};

/** A sub-opportunity's own lines as a request (to recompute it against the parent as it is now). */
export const asRequested = (lines: readonly StoredSubLine[]): RequestedLine[] =>
    lines.map((line) => ({
        parentLineItemId: line.parentLineItemId,
        ...(toLineBillBy(line.billBy) === 'amount'
            ? { amount: decimalToNumber(line.grossAmount as Parameters<typeof decimalToNumber>[0]) }
            : { quantity: decimalToNumber(line.quantity as Parameters<typeof decimalToNumber>[0]) }),
        tallySerialNo: line.tallySerialNo ?? '',
        description: line.description ?? '',
        note: line.note ?? '',
    }));

// ── The parent's side ────────────────────────────────────────────────────────

export const HAS_SUB_OPPORTUNITIES = 'HAS_SUB_OPPORTUNITIES';

/** Codes of the opportunities among `ids` that have a sub-opportunity. */
async function opportunitiesWithSubOpportunities(tx: TransactionClient, ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await tx.subOpportunity.findMany({
        where: { opportunityId: { in: [...ids] }, isDeleted: false },
        select: { opportunityId: true, subOpportunityCode: true },
        orderBy: { sequence: 'asc' },
    });
    return new Map(rows.map((row) => [row.opportunityId, row.subOpportunityCode]));
}

/** 409 when any of `ids` has a sub-opportunity: an opportunity billed in parts can't be deleted before they are (CRM-693). */
export async function assertNoSubOpportunities(tx: TransactionClient, ids: readonly string[]): Promise<void> {
    const held = await opportunitiesWithSubOpportunities(tx, ids);
    if (held.size === 0) return;
    const codes = [...held.values()];
    const message =
        ids.length === 1
            ? `This opportunity has sub-opportunity ${codes[0]}, so it can't be deleted. Delete the sub-opportunity first.`
            : `${held.size} of these opportunities have sub-opportunities (${codes.slice(0, 3).join(', ')}${codes.length > 3 ? '…' : ''}), so they can't be deleted. Delete the sub-opportunities first.`;
    throw new HttpError(message, StatusCodes.CONFLICT, { code: HAS_SUB_OPPORTUNITIES });
}

/** 403 code: the opportunity has a sub-opportunity and the role lacks Edit after sub-opportunity (CRM-694). */
export const PARENT_LOCKED = 'PARENT_LOCKED';
export const PARENT_LOCKED_MESSAGE = "This opportunity has a sub-opportunity, so your role can't edit it any more. An admin decides who can in Admin › Roles (Edit after sub-opportunity).";

/** Whether the role may edit opportunities that have a sub-opportunity, on top of its Edit (Admin › Roles, CRM-694). */
export const mayEditParents = (user: Pick<AuthUser, 'role'>): boolean => canDo(user, 'opportunities', 'editParent');

/** Those of the opportunities `ids` that are locked for `user`: they have a sub-opportunity and the role lacks the right. */
export async function lockedParentIds(db: TransactionClient | typeof prisma, user: Pick<AuthUser, 'role'>, ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0 || mayEditParents(user)) return new Set();
    const rows = await db.subOpportunity.findMany({ where: { opportunityId: { in: [...ids] }, isDeleted: false }, select: { opportunityId: true } });
    return new Set(rows.map((row) => row.opportunityId));
}

/** 403 PARENT_LOCKED when the opportunity has a sub-opportunity and the role may not edit it any more. */
export async function assertParentEditable(tx: TransactionClient, user: Pick<AuthUser, 'role'>, opportunityId: string): Promise<void> {
    if ((await lockedParentIds(tx, user, [opportunityId])).size > 0) throw new HttpError(PARENT_LOCKED_MESSAGE, StatusCodes.FORBIDDEN, { code: PARENT_LOCKED });
}

export const closedLostMessage = 'This opportunity has sub-opportunities, so it can\'t be Closed Lost.';
export const invoiceLockedMessage = (label: string) => `${label} is locked: this opportunity is billed in parts through its sub-opportunities.`;
export const lumpSumLockedMessage = 'Lump Sum Discount and Round Off are locked: a sub-opportunity of this opportunity is already Closed Won.';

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
 * The guards of an opportunity save while it has sub-opportunities (CRM-472): no Closed Lost; its own Invoice No
 * and Invoice Date stay empty (billed in parts); lines they bill keep their product, Rate, Discount, GST, serials and
 * at least the part billed; once one is Closed Won, Lump Sum Discount and Round Off stay as they are. Throws 400
 * with every problem.
 */
export async function assertParentSaveAllowed(tx: TransactionClient, parent: BillingParentRow, save: ParentSave): Promise<void> {
    const siblings = await loadSiblings(tx, parent.id);
    if (siblings.length === 0) return;
    const before = await loadBillingParent(tx, parent);
    const issues: ApiFieldError[] = [];
    if (save.salesStage.trim() === CLOSED_LOST_STAGE) issues.push({ path: ['salesStage'], message: closedLostMessage });
    if ((save.invoiceNo ?? '').trim() !== '') issues.push({ path: ['invoiceNo'], message: invoiceLockedMessage('Invoice No') });
    if ((save.invoiceDate ?? '').trim() !== '') issues.push({ path: ['invoiceDate'], message: invoiceLockedMessage('Invoice Date') });
    const anyClosedWon = siblings.some((s) => toSubOpportunityStatus(s.status) === CLOSED_WON);
    if (anyClosedWon && (roundMoney(save.lumpSumDiscount) !== before.lumpSumDiscount || save.roundOff !== before.roundOff)) {
        issues.push({ path: ['lumpSumDiscount'], message: lumpSumLockedMessage });
    }
    if (save.lineItems) issues.push(...billedLineIssues(before.lines, lineBilling(before.lines, siblings), siblings, save.lineItems));
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
}

/**
 * After an opportunity save: its In Process sub-opportunities take the parent's new Lump Sum Discount share, Round Off
 * and GST split (their lines' product, Rate, Discount and GST can't have changed: the guards keep billed lines as they
 * are). One that no longer fits is left as it was; its own next save or Mark as Closed Won says what is wrong.
 */
export async function refreshInProcessSubOpportunities(tx: TransactionClient, parentRow: BillingParentRow, username: string): Promise<void> {
    const open = await tx.subOpportunity.findMany({
        where: { opportunityId: parentRow.id, isDeleted: false, status: IN_PROCESS },
        select: { id: true, lineItems: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { sequence: 'asc' },
    });
    if (open.length === 0) return;
    const parent = await loadBillingParent(tx, parentRow);
    for (const sub of open) {
        const siblings = await loadSiblings(tx, parent.id, sub.id);
        let computed: ComputedSubOpportunity;
        try {
            computed = await computeSubOpportunity(tx, parent, siblings, asRequested(sub.lineItems));
        } catch (err) {
            if (err instanceof HttpError) continue;
            throw err;
        }
        await tx.subOpportunity.update({
            where: { id: sub.id },
            data: { ...computedData(computed), roundOff: parent.roundOff, gstType: parent.gstType, updatedBy: username },
        });
        await writeSubLines(tx, sub.id, computed.lines);
    }
}
