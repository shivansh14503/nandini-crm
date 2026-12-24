import { isClosedWon } from '../opportunities/opportunity.closedWon.js';
import { joinSerials, splitSerials } from '../opportunities/opportunity.tallySerials.js';
import { lineItemTotals, roundMoney, type GstType, type LineItemDiscountType, type LineItemTotals } from '../shared/lineItemMath.js';

/**
 * Sub-opportunity billing (CRM-472, plan CRM-389), pure: what is left to bill on each line of an opportunity, the lines
 * of a sub-opportunity built from the parent's, and its totals.
 *
 * - A sub-opportunity bills part of its parent's lines: a line can be left out or billed in part, never above what is
 *   left (the parent line's share minus what its other sub-opportunities bill). How a line is split (CRM-614)
 *   follows its product's Product Type: a Service line by amount (part of its Gross Amount, billed as one line of that
 *   amount), any other line (software, hardware) by quantity. Product, Rate, Discount and GST come from the parent line;
 *   a percentage discount stays the same percentage and an amount discount is shared out by the part billed (the part
 *   that bills the last of the line takes what is left of it).
 * - Every sub-opportunity holds its part, In Process ones too, so two can't take the same line (there is no Cancel,
 *   CRM-624; deleting one frees its part, CRM-693).
 * - The parent's Lump Sum Discount is shared out in proportion to the Total Taxable Amount. The sub-opportunity that
 *   bills the last of the parent takes what is left of it, and its Round Off takes the paisa rounding left over, so the
 *   parts add up to the parent's Grand Total exactly. No part, and no set of parts, may go over it.
 * - Tally serials: a line keeps the parent line's serial when it has one. A parent line with several (Multiple Tally
 *   Serials) shares them out: the user picks which go on this invoice, from those no other part carries.
 */

/**
 * A sub-opportunity's Status (CRM-619): In Process while its lines and invoice are being settled, Closed Won once its
 * invoice is raised (lines and details fixed); no Cancelled (CRM-624). Fixed values, not the Sales Stage dropdown: a
 * sub-opportunity never counts in the pipeline or the opportunity totals.
 */
export const SUB_OPPORTUNITY_STATUSES = ['In Process', 'Closed Won'] as const;
export type SubOpportunityStatus = (typeof SUB_OPPORTUNITY_STATUSES)[number];
export const IN_PROCESS: SubOpportunityStatus = 'In Process';
export const CLOSED_WON: SubOpportunityStatus = 'Closed Won';

export const toSubOpportunityStatus = (value: string | null | undefined): SubOpportunityStatus => (value === CLOSED_WON ? CLOSED_WON : IN_PROCESS);

/**
 * Sales Stages at which an opportunity can be billed in parts (system values of the Sales Stage dropdown); never a
 * closed deal (Closed Won / Closed Lost, CRM-585). The parent may move on afterwards (its In Process ones can still be Closed Won);
 * only Closed Lost is refused while it has a sub-opportunity.
 */
export const BILLABLE_SALES_STAGES: readonly string[] = ['PO', 'Advance Received'];
export const CLOSED_LOST_STAGE = 'Closed Lost';
export const isBillableStage = (salesStage: string | null | undefined): boolean => BILLABLE_SALES_STAGES.includes((salesStage ?? '').trim());

/** Billing Status of an opportunity, worked out and never typed. */
export const BILLING_STATUSES = ['Not billed', 'Partly billed', 'Fully billed'] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

/**
 * How a parent line is split over sub-opportunities (CRM-614): `quantity` (software and any other product) or
 * `amount` (a Service product: part of the line's Gross Amount).
 */
export const LINE_BILL_BY = ['quantity', 'amount'] as const;
export type LineBillBy = (typeof LINE_BILL_BY)[number];
export const toLineBillBy = (value: unknown): LineBillBy => (value === 'amount' ? 'amount' : 'quantity');

/** The Product Type option (product catalog, `product_type`) whose lines are split by amount: a system option. */
export const SERVICE_PRODUCT_TYPE = 'Service';
export const billByForProductType = (type: string | null | undefined): LineBillBy =>
    (type ?? '').trim().toLowerCase() === SERVICE_PRODUCT_TYPE.toLowerCase() ? 'amount' : 'quantity';

export interface ParentLine {
    id: string;
    /** From the line's product (its Product Type). */
    billBy: LineBillBy;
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
    billBy: LineBillBy;
    quantity: number;
    /** Its Gross Amount (Quantity × Rate): what an amount line bills. */
    grossAmount: number;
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

/**
 * What one parent line has ordered, billed and left, in its own unit (`billBy`): a quantity, or rupees of its Gross
 * Amount for a line split by amount.
 */
export interface LineBilling {
    parentLineItemId: string;
    /** The parent line's (or, once a part holds it, the way its parts were billed: it never changes under them). */
    billBy: LineBillBy;
    ordered: number;
    /** Held by its sub-opportunities (In Process + Closed Won). */
    billed: number;
    /** Held by Closed Won sub-opportunities. */
    closedWon: number;
    left: number;
    /** Amount discount of the line already shared out to sub-opportunities. */
    billedDiscount: number;
    /** The parent line's serials no sub-opportunity carries (a line with several serials only). */
    serialsLeft: string[];
}

const sum = (values: readonly number[]) => roundMoney(values.reduce((total, value) => total + value, 0));

/** A parent line's whole share in its unit: its quantity, or its Gross Amount when split by amount. */
export const orderedShare = (line: Pick<ParentLine, 'quantity' | 'rate'>, billBy: LineBillBy): number =>
    billBy === 'amount' ? roundMoney(line.quantity * line.rate) : line.quantity;

/** The part of its parent line a sub-opportunity line bills, in that line's unit. */
export const billedShare = (line: { billBy: LineBillBy; quantity: number; grossAmount: number }): number => (line.billBy === 'amount' ? line.grossAmount : line.quantity);

/** What each parent line has ordered, billed and left, given its other sub-opportunities (any status). */
export function lineBilling(parentLines: readonly ParentLine[], siblings: readonly SiblingSubOpportunity[]): Map<string, LineBilling> {
    const closedWon = siblings.filter((s) => toSubOpportunityStatus(s.status) === CLOSED_WON);
    return new Map(
        parentLines.map((line) => {
            const held = siblings.flatMap((s) => s.lines.filter((l) => l.parentLineItemId === line.id));
            // Parts already billed keep the line's split, even if its product's type changed since.
            const billBy = held[0]?.billBy ?? line.billBy;
            const ordered = orderedShare(line, billBy);
            const billed = sum(held.map(billedShare));
            const parentSerials = splitSerials(line.tallySerialNo);
            const taken = new Set(parentSerials.length > 1 ? held.flatMap((l) => splitSerials(l.tallySerialNo)) : []);
            return [
                line.id,
                {
                    parentLineItemId: line.id,
                    billBy,
                    ordered,
                    billed,
                    closedWon: sum(closedWon.flatMap((s) => s.lines.filter((l) => l.parentLineItemId === line.id)).map(billedShare)),
                    left: Math.max(0, roundMoney(ordered - billed)),
                    billedDiscount: line.discountType === 'amount' ? sum(held.map((l) => l.discount)) : 0,
                    serialsLeft: parentSerials.length > 1 ? parentSerials.filter((s) => !taken.has(s)) : [],
                },
            ];
        }),
    );
}

export interface BillingSummary {
    dealValue: number;
    /** Grand Total of its Closed Won sub-opportunities (the deal's own Grand Total when billed in full). */
    closedWon: number;
    /** Grand Total of its In Process sub-opportunities. */
    inProcess: number;
    leftToBill: number;
    billingStatus: BillingStatus;
    /** The parent was billed in full with its own Invoice No (no sub-opportunities then). */
    billedInFull: boolean;
    lines: (LineBilling & { productName: string })[];
}

/**
 * The parent's Billing summary: Deal value (its Grand Total), what its Closed Won and In Process sub-opportunities come
 * to, what is left, per line ordered / billed / left, and the Billing Status: Fully billed once the parent has its own
 * Invoice No or every line is billed in full on Closed Won sub-opportunities, Partly billed once one is Closed Won.
 */
export function billingSummary(
    parent: { grandTotal: number; invoiceNo: string; lines: readonly ParentLine[] },
    subs: readonly SiblingSubOpportunity[],
): BillingSummary {
    const billing = lineBilling(parent.lines, subs);
    const closedWon = sum(subs.filter((s) => toSubOpportunityStatus(s.status) === CLOSED_WON).map((s) => s.grandTotal));
    const inProcess = sum(subs.filter((s) => toSubOpportunityStatus(s.status) === IN_PROCESS).map((s) => s.grandTotal));
    const billedInFull = parent.invoiceNo.trim() !== '';
    const lines = parent.lines.map((line) => ({ ...(billing.get(line.id) as LineBilling), productName: line.productName }));
    const allClosedWon = lines.length > 0 && lines.every((l) => l.closedWon >= l.ordered);
    const billingStatus: BillingStatus = billedInFull || allClosedWon ? 'Fully billed' : closedWon > 0 ? 'Partly billed' : 'Not billed';
    return {
        dealValue: parent.grandTotal,
        closedWon: billedInFull ? parent.grandTotal : closedWon,
        inProcess,
        leftToBill: billedInFull ? 0 : Math.max(0, roundMoney(parent.grandTotal - closedWon - inProcess)),
        billingStatus,
        billedInFull,
        lines,
    };
}

/**
 * Whether its opportunity moves to Closed Won now that a sub-opportunity is (built-in workflow rule
 * `subOpportunity.closeParentWhenBilled`, CRM-661): every line is billed on Closed Won sub-opportunities and the deal
 * isn't Closed Won yet. A deal billed with its own Invoice No has no sub-opportunities and is left alone.
 */
export function shouldCloseParent(salesStage: string | null | undefined, summary: Pick<BillingSummary, 'billingStatus' | 'billedInFull'>): boolean {
    return !summary.billedInFull && summary.billingStatus === 'Fully billed' && !isClosedWon(salesStage);
}

/** One line a sub-opportunity asks for: a quantity of a line split by quantity, an amount of one split by amount. */
export interface RequestedLine {
    parentLineItemId: string;
    quantity?: number;
    amount?: number;
    /** Serials picked from the parent line's (a line with several serials); empty = all left when it bills the rest. */
    tallySerialNo?: string;
    description?: string;
    note?: string;
}

/**
 * A sub-opportunity line as stored (amounts are computed by the caller with the shared math). A line split by amount is
 * one unit at the amount billed (Quantity 1 × Rate = that amount), so every total, view and report reads it as is.
 */
export interface SubLine {
    parentLineItemId: string;
    billBy: LineBillBy;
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
export const overBilledAmountMessage = (productName: string, left: number) =>
    left > 0 ? `${productName}: at most ${left.toFixed(2)} of its amount is left to bill.` : `${productName} is already billed in full.`;
export const pickSerialsMessage = (productName: string) => `Pick which Tally Serial Nos of ${productName} go on this invoice.`;
export const serialNotLeftMessage = (productName: string, serial: string) => `${serial} isn't one of the Tally Serial Nos of ${productName} left to bill.`;

/**
 * Builds a sub-opportunity's lines from the parent's (in the parent's line order) and lists what is wrong with the
 * request: unknown or repeated lines, a quantity (amount, for a line split by amount) of 0 or above what is left,
 * serials not left to bill.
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
        const byAmount = left.billBy === 'amount';
        const share = roundMoney((byAmount ? req.amount : req.quantity) ?? 0);
        if (!(share > 0) || share > left.left) {
            issues.push(
                byAmount
                    ? { path: path('amount'), message: share > 0 ? overBilledAmountMessage(parent.productName, left.left) : 'Amount must be more than 0.' }
                    : { path: path('quantity'), message: share > 0 ? overBilledMessage(parent.productName, left.left) : 'Quantity must be more than 0.' },
            );
            return;
        }
        const billsRest = share === left.left;
        const discount =
            parent.discountType === 'amount'
                ? billsRest
                    ? Math.max(0, roundMoney(parent.discount - left.billedDiscount))
                    : roundMoney((parent.discount * share) / left.ordered)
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
                billBy: left.billBy,
                productId: parent.productId,
                productName: parent.productName,
                quantity: byAmount ? 1 : share,
                rate: byAmount ? share : parent.rate,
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

/** The part of its parent line a built line bills, in that line's unit. */
const subLineShare = (line: Pick<SubLine, 'billBy' | 'quantity' | 'rate'>) => billedShare({ ...line, grossAmount: roundMoney(line.quantity * line.rate) });

/** Every parent line has nothing left once these lines are billed too. */
export function billsRestOfParent(billing: ReadonlyMap<string, LineBilling>, lines: readonly Pick<SubLine, 'parentLineItemId' | 'billBy' | 'quantity' | 'rate'>[]): boolean {
    return [...billing.values()].every((line) => {
        const here = sum(lines.filter((l) => l.parentLineItemId === line.parentLineItemId).map(subLineShare));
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
    const othersLumpSum = sum(siblings.map((s) => s.lumpSumDiscount));
    const othersGrand = sum(siblings.map((s) => s.grandTotal));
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
    `${productName} is billed on a sub-opportunity, so it can't be removed.`;
export const billedQuantityMessage = (productName: string, billed: number) =>
    `${productName}: ${billed} is already billed on sub-opportunities, so the quantity can't go below that.`;
export const billedAmountMessage = (productName: string, billed: number) =>
    `${productName}: ${billed.toFixed(2)} of its amount is already billed on sub-opportunities, so the quantity can't take it below that.`;
export const billedLineLockedMessage = (productName: string) =>
    `${productName} is billed on a sub-opportunity, so its product, Rate, Discount and GST can't change.`;
export const billedSerialMessage = (productName: string, serial: string) =>
    `${serial} of ${productName} is on a sub-opportunity's invoice, so it can't be taken off this line.`;

/**
 * What an opportunity save may not do to lines its sub-opportunities bill (CRM-472): drop the line, lower its
 * quantity below what is billed (for a line split by amount: its Gross Amount below the amount billed), change its
 * product, Rate, Discount or GST, or take off a serial a sub-opportunity carries. Lines nothing bills change freely.
 */
export function billedLineIssues(
    saved: readonly ParentLine[],
    billing: ReadonlyMap<string, LineBilling>,
    siblings: readonly SiblingSubOpportunity[],
    sent: readonly EditedParentLine[],
): LineIssue[] {
    const issues: LineIssue[] = [];
    for (const before of saved) {
        const held = billing.get(before.id);
        const billed = held?.billed ?? 0;
        if (!held || billed <= 0) continue;
        const index = sent.findIndex((line) => line.id === before.id);
        const line = sent[index];
        if (!line) {
            issues.push({ path: ['lineItems'], message: billedLineRemovedMessage(before.productName) });
            continue;
        }
        const path = (field: string) => ['lineItems', String(index), field];
        if (roundMoney(orderedShare(line, held.billBy)) < billed) {
            issues.push({ path: path('quantity'), message: held.billBy === 'amount' ? billedAmountMessage(before.productName, billed) : billedQuantityMessage(before.productName, billed) });
        }
        const changed =
            (line.productId || null) !== (before.productId || null) ||
            roundMoney(line.rate) !== roundMoney(before.rate) ||
            roundMoney(line.discount) !== roundMoney(before.discount) ||
            line.discountType !== before.discountType ||
            line.taxRate.trim() !== before.taxRate.trim();
        if (changed) issues.push({ path: path('productName'), message: billedLineLockedMessage(before.productName) });
        const kept = new Set(splitSerials(line.tallySerialNo));
        const carried = siblings.flatMap((s) => s.lines.filter((l) => l.parentLineItemId === before.id)).flatMap((l) => splitSerials(l.tallySerialNo));
        const dropped = carried.find((serial) => !kept.has(serial));
        if (dropped) issues.push({ path: path('tallySerialNo'), message: billedSerialMessage(before.productName, dropped) });
    }
    return issues;
}
