import { joinSerials, splitSerials } from '../opportunities/opportunity.tallySerials.js';
import { lineItemTotals, roundMoney, type GstType, type LineItemDiscountType, type LineItemTotals } from '../shared/lineItemMath.js';

/**
 * Sub-opportunity billing (CRM-472, plan CRM-389), pure: what is left to bill on each line of an opportunity, the lines
 * of a sub-opportunity built from the parent's, and its totals.
 *
 * - A sub-opportunity bills part of its parent's lines: a line can be left out or its quantity lowered, never raised
 *   above what is left (the parent's quantity minus what its other live sub-opportunities bill). Product, Rate,
 *   Discount and GST come from the parent line; a percentage discount stays the same percentage and an amount discount
 *   is shared out by quantity (the part that bills the last of the line takes what is left of it).
 * - "Live" = Draft or Invoiced: a Draft holds its quantity too, so two drafts can't take the same line. Cancelled frees it.
 * - The parent's Lump Sum Discount is shared out in proportion to the Total Taxable Amount. The sub-opportunity that
 *   bills the last of the parent takes what is left of it, and its Round Off takes the paisa rounding left over, so the
 *   parts add up to the parent's Grand Total exactly. No part, and no set of parts, may go over it.
 * - Tally serials: a line keeps the parent line's serial when it has one. A parent line with several (Multiple Tally
 *   Serials) shares them out: the user picks which go on this invoice, from those no other live part carries.
 */

export const SUB_OPPORTUNITY_STATUSES = ['Draft', 'Invoiced', 'Cancelled'] as const;
export type SubOpportunityStatus = (typeof SUB_OPPORTUNITY_STATUSES)[number];
export const DRAFT: SubOpportunityStatus = 'Draft';
export const INVOICED: SubOpportunityStatus = 'Invoiced';
export const CANCELLED: SubOpportunityStatus = 'Cancelled';

export const toSubOpportunityStatus = (value: string | null | undefined): SubOpportunityStatus =>
    value === INVOICED || value === CANCELLED ? value : DRAFT;

/** A Draft or Invoiced sub-opportunity holds its lines; a Cancelled one doesn't. */
export const isLiveStatus = (status: string | null | undefined): boolean => toSubOpportunityStatus(status) !== CANCELLED;

/**
 * Sales Stages at which an opportunity can be billed in parts (system values of the Sales Stage dropdown); never a
 * closed deal (Closed Won / Closed Lost, CRM-585). The parent may move on afterwards (its Drafts can still be invoiced);
 * only Closed Lost is refused while it has a live sub-opportunity.
 */
export const BILLABLE_SALES_STAGES: readonly string[] = ['PO', 'Advance Received'];
export const CLOSED_LOST_STAGE = 'Closed Lost';
export const isBillableStage = (salesStage: string | null | undefined): boolean => BILLABLE_SALES_STAGES.includes((salesStage ?? '').trim());

/** Billing Status of an opportunity, worked out and never typed. */
export const BILLING_STATUSES = ['Not billed', 'Partly billed', 'Fully billed'] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export interface ParentLine {
    id: string;
    productId: string | null;
    productName: string;
    quantity: number;
    rate: number;
    discount: number;
    discountType: LineItemDiscountType;
    taxRate: string;
    description: string;
    note: string;
    tallySerialNo: string;
}

/** A line another sub-opportunity of the same parent holds. */
export interface BilledLine {
    parentLineItemId: string;
    quantity: number;
    /** What its Discount was (an amount for an amount discount). */
    discount: number;
    tallySerialNo: string;
}

export interface SiblingSubOpportunity {
    status: string;
    lumpSumDiscount: number;
    grandTotal: number;
    lines: readonly BilledLine[];
}

export interface LineBilling {
    parentLineItemId: string;
    ordered: number;
    /** Held by live sub-opportunities (Draft + Invoiced). */
    billed: number;
    /** Held by Invoiced sub-opportunities. */
    invoiced: number;
    left: number;
    /** Amount discount of the line already shared out to live sub-opportunities. */
    billedDiscount: number;
    /** The parent line's serials no live sub-opportunity carries (a line with several serials only). */
    serialsLeft: string[];
}

const sum = (values: readonly number[]) => roundMoney(values.reduce((total, value) => total + value, 0));

/** What each parent line has ordered, billed and left, given its other sub-opportunities (any status). */
export function lineBilling(parentLines: readonly ParentLine[], siblings: readonly SiblingSubOpportunity[]): Map<string, LineBilling> {
    const live = siblings.filter((s) => isLiveStatus(s.status));
    const invoiced = live.filter((s) => toSubOpportunityStatus(s.status) === INVOICED);
    return new Map(
        parentLines.map((line) => {
            const held = live.flatMap((s) => s.lines.filter((l) => l.parentLineItemId === line.id));
            const billed = sum(held.map((l) => l.quantity));
            const parentSerials = splitSerials(line.tallySerialNo);
            const taken = new Set(parentSerials.length > 1 ? held.flatMap((l) => splitSerials(l.tallySerialNo)) : []);
            return [
                line.id,
                {
                    parentLineItemId: line.id,
                    ordered: line.quantity,
                    billed,
                    invoiced: sum(invoiced.flatMap((s) => s.lines.filter((l) => l.parentLineItemId === line.id)).map((l) => l.quantity)),
                    left: Math.max(0, roundMoney(line.quantity - billed)),
                    billedDiscount: line.discountType === 'amount' ? sum(held.map((l) => l.discount)) : 0,
                    serialsLeft: parentSerials.length > 1 ? parentSerials.filter((s) => !taken.has(s)) : [],
                },
            ];
        }),
    );
}

export interface BillingSummary {
    dealValue: number;
    invoiced: number;
    inDraft: number;
    leftToBill: number;
    billingStatus: BillingStatus;
    /** The parent was billed in full with its own Invoice No (no sub-opportunities then). */
    billedInFull: boolean;
    lines: (LineBilling & { productName: string })[];
}

/**
 * The parent's Billing summary: Deal value (its Grand Total), what its Invoiced and Draft sub-opportunities come to,
 * what is left, per line ordered / billed / left, and the Billing Status: Fully billed once the parent has its own
 * Invoice No or every line's quantity is on Invoiced sub-opportunities, Partly billed once one is Invoiced.
 */
export function billingSummary(
    parent: { grandTotal: number; invoiceNo: string; lines: readonly ParentLine[] },
    subs: readonly SiblingSubOpportunity[],
): BillingSummary {
    const billing = lineBilling(parent.lines, subs);
    const invoiced = sum(subs.filter((s) => toSubOpportunityStatus(s.status) === INVOICED).map((s) => s.grandTotal));
    const inDraft = sum(subs.filter((s) => toSubOpportunityStatus(s.status) === DRAFT).map((s) => s.grandTotal));
    const billedInFull = parent.invoiceNo.trim() !== '';
    const lines = parent.lines.map((line) => ({ ...(billing.get(line.id) as LineBilling), productName: line.productName }));
    const allInvoiced = lines.length > 0 && lines.every((l) => l.invoiced >= l.ordered);
    const billingStatus: BillingStatus = billedInFull || allInvoiced ? 'Fully billed' : invoiced > 0 ? 'Partly billed' : 'Not billed';
    return {
        dealValue: parent.grandTotal,
        invoiced: billedInFull ? parent.grandTotal : invoiced,
        inDraft,
        leftToBill: billedInFull ? 0 : Math.max(0, roundMoney(parent.grandTotal - invoiced - inDraft)),
        billingStatus,
        billedInFull,
        lines,
    };
}

/** One line a sub-opportunity asks for. */
export interface RequestedLine {
    parentLineItemId: string;
    quantity: number;
    /** Serials picked from the parent line's (a line with several serials); empty = all left when it bills the rest. */
    tallySerialNo?: string;
    description?: string;
    note?: string;
}

/** A sub-opportunity line as stored (amounts are computed by the caller with the shared math). */
export interface SubLine {
    parentLineItemId: string;
    productId: string | null;
    productName: string;
    quantity: number;
    rate: number;
    discount: number;
    discountType: LineItemDiscountType;
    taxRate: string;
    description: string;
    note: string;
    tallySerialNo: string;
}

export interface LineIssue {
    path: string[];
    message: string;
}

export const overBilledMessage = (productName: string, left: number) =>
    left > 0 ? `${productName}: at most ${left} is left to bill on this line.` : `${productName} is already billed in full.`;
export const pickSerialsMessage = (productName: string) => `Pick which Tally Serial Nos of ${productName} go on this invoice.`;
export const serialNotLeftMessage = (productName: string, serial: string) => `${serial} isn't one of the Tally Serial Nos of ${productName} left to bill.`;

/**
 * Builds a sub-opportunity's lines from the parent's (in the parent's line order) and lists what is wrong with the
 * request: unknown or repeated lines, a quantity of 0 or above what is left, serials not left to bill.
 */
export function buildSubLines(
    parentLines: readonly ParentLine[],
    billing: ReadonlyMap<string, LineBilling>,
    requested: readonly RequestedLine[],
): { lines: SubLine[]; issues: LineIssue[] } {
    const issues: LineIssue[] = [];
    const seen = new Set<string>();
    const picked: { order: number; line: SubLine }[] = [];
    requested.forEach((req, index) => {
        const path = (field: string) => ['lineItems', String(index), field];
        const order = parentLines.findIndex((l) => l.id === req.parentLineItemId);
        const parent = parentLines[order];
        const left = billing.get(req.parentLineItemId);
        if (!parent || !left) {
            issues.push({ path: path('parentLineItemId'), message: 'This line is no longer on the opportunity.' });
            return;
        }
        if (seen.has(parent.id)) {
            issues.push({ path: path('parentLineItemId'), message: `${parent.productName} is listed twice.` });
            return;
        }
        seen.add(parent.id);
        const quantity = roundMoney(req.quantity);
        if (!(quantity > 0) || quantity > left.left) {
            issues.push({ path: path('quantity'), message: quantity > 0 ? overBilledMessage(parent.productName, left.left) : 'Quantity must be more than 0.' });
            return;
        }
        const billsRest = quantity === left.left;
        const discount =
            parent.discountType === 'amount'
                ? billsRest
                    ? Math.max(0, roundMoney(parent.discount - left.billedDiscount))
                    : roundMoney((parent.discount * quantity) / parent.quantity)
                : parent.discount;

        let tallySerialNo = parent.tallySerialNo.trim();
        if (splitSerials(parent.tallySerialNo).length > 1) {
            const wanted = splitSerials(req.tallySerialNo);
            const notLeft = wanted.find((s) => !left.serialsLeft.includes(s));
            if (notLeft) {
                issues.push({ path: path('tallySerialNo'), message: serialNotLeftMessage(parent.productName, notLeft) });
                return;
            }
            if (wanted.length === 0 && left.serialsLeft.length > 0 && !billsRest) {
                issues.push({ path: path('tallySerialNo'), message: pickSerialsMessage(parent.productName) });
                return;
            }
            tallySerialNo = joinSerials(wanted.length > 0 ? wanted : left.serialsLeft);
        }

        picked.push({
            order,
            line: {
                parentLineItemId: parent.id,
                productId: parent.productId,
                productName: parent.productName,
                quantity,
                rate: parent.rate,
                discount,
                discountType: parent.discountType,
                taxRate: parent.taxRate,
                description: req.description ?? parent.description,
                note: req.note ?? parent.note,
                tallySerialNo,
            },
        });
    });
    if (requested.length === 0) issues.push({ path: ['lineItems'], message: 'At least one line item is required to save the sub-opportunity.' });
    return { lines: picked.sort((a, b) => a.order - b.order).map((p) => p.line), issues };
}

/** Every parent line has nothing left once these lines are billed too. */
export function billsRestOfParent(billing: ReadonlyMap<string, LineBilling>, lines: readonly Pick<SubLine, 'parentLineItemId' | 'quantity'>[]): boolean {
    return [...billing.values()].every((line) => {
        const here = sum(lines.filter((l) => l.parentLineItemId === line.parentLineItemId).map((l) => l.quantity));
        return roundMoney(line.left - here) <= 0;
    });
}

export interface ParentTotals {
    lumpSumDiscount: number;
    subtotal: number;
    grandTotal: number;
    roundOff: boolean;
    gstType: GstType | null;
}

export interface SubTotals extends LineItemTotals {
    lumpSumDiscount: number;
}

/** Largest rounding gap the last part's Round Off may take so the parts add up to the parent exactly. */
const MAX_ROUNDING_GAP = 1;

/**
 * A sub-opportunity's Summary Breakdown, and whether it goes over what is left of the parent's Grand Total. `siblings`
 * are the parent's other sub-opportunities (any status); `billsRest` that this one bills the last of the parent.
 */
export function subOpportunityTotals(
    lines: readonly SubLine[],
    parent: ParentTotals,
    siblings: readonly SiblingSubOpportunity[],
    billsRest: boolean,
): { totals: SubTotals; overBy: number } {
    const live = siblings.filter((s) => isLiveStatus(s.status));
    const othersLumpSum = sum(live.map((s) => s.lumpSumDiscount));
    const othersGrand = sum(live.map((s) => s.grandTotal));
    const subtotal = lineItemTotals(lines).subtotal;
    const share = billsRest
        ? roundMoney(parent.lumpSumDiscount - othersLumpSum)
        : parent.subtotal > 0
          ? roundMoney((parent.lumpSumDiscount * subtotal) / parent.subtotal)
          : 0;
    const lumpSumDiscount = Math.min(subtotal, Math.max(0, share));
    const totals = lineItemTotals(lines, { lumpSumDiscount, roundOff: parent.roundOff, gstType: parent.gstType });
    const left = roundMoney(parent.grandTotal - othersGrand);
    if (billsRest) {
        const gap = roundMoney(left - totals.grandTotal);
        if (gap !== 0 && Math.abs(gap) <= MAX_ROUNDING_GAP) {
            totals.roundOffAmount = roundMoney(totals.roundOffAmount + gap);
            totals.grandTotal = left;
        }
    }
    return { totals: { ...totals, lumpSumDiscount }, overBy: Math.max(0, roundMoney(totals.grandTotal - left)) };
}

export const overParentMessage = (overBy: number) =>
    `This is ${overBy.toFixed(2)} more than is left to bill on the opportunity. Lower a quantity or remove a line.`;

/** A parent line as an opportunity save sends it. */
export interface EditedParentLine {
    id?: string;
    productId?: string | null;
    productName: string;
    quantity: number;
    rate: number;
    discount: number;
    discountType: LineItemDiscountType;
    taxRate: string;
    tallySerialNo?: string | null;
}

export const billedLineRemovedMessage = (productName: string) =>
    `${productName} is billed on a sub-opportunity, so it can't be removed. Cancel that sub-opportunity first.`;
export const billedQuantityMessage = (productName: string, billed: number) =>
    `${productName}: ${billed} is already billed on sub-opportunities, so the quantity can't go below that.`;
export const billedLineLockedMessage = (productName: string) =>
    `${productName} is billed on a sub-opportunity, so its product, Rate, Discount and GST can't change.`;
export const billedSerialMessage = (productName: string, serial: string) =>
    `${serial} of ${productName} is on a sub-opportunity's invoice, so it can't be taken off this line.`;

/**
 * What an opportunity save may not do to lines its live sub-opportunities bill (CRM-472): drop the line, lower its
 * quantity below what is billed, change its product, Rate, Discount or GST, or take off a serial a sub-opportunity
 * carries. Lines nothing bills change freely.
 */
export function billedLineIssues(
    saved: readonly ParentLine[],
    billing: ReadonlyMap<string, LineBilling>,
    siblings: readonly SiblingSubOpportunity[],
    sent: readonly EditedParentLine[],
): LineIssue[] {
    const issues: LineIssue[] = [];
    const live = siblings.filter((s) => isLiveStatus(s.status));
    for (const before of saved) {
        const billed = billing.get(before.id)?.billed ?? 0;
        if (billed <= 0) continue;
        const index = sent.findIndex((line) => line.id === before.id);
        const line = sent[index];
        if (!line) {
            issues.push({ path: ['lineItems'], message: billedLineRemovedMessage(before.productName) });
            continue;
        }
        const path = (field: string) => ['lineItems', String(index), field];
        if (roundMoney(line.quantity) < billed) issues.push({ path: path('quantity'), message: billedQuantityMessage(before.productName, billed) });
        const changed =
            (line.productId || null) !== (before.productId || null) ||
            roundMoney(line.rate) !== roundMoney(before.rate) ||
            roundMoney(line.discount) !== roundMoney(before.discount) ||
            line.discountType !== before.discountType ||
            line.taxRate.trim() !== before.taxRate.trim();
        if (changed) issues.push({ path: path('productName'), message: billedLineLockedMessage(before.productName) });
        const kept = new Set(splitSerials(line.tallySerialNo));
        const carried = live.flatMap((s) => s.lines.filter((l) => l.parentLineItemId === before.id)).flatMap((l) => splitSerials(l.tallySerialNo));
        const dropped = carried.find((serial) => !kept.has(serial));
        if (dropped) issues.push({ path: path('tallySerialNo'), message: billedSerialMessage(before.productName, dropped) });
    }
    return issues;
}
