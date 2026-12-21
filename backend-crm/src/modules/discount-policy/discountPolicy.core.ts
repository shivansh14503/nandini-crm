import type { ApiFieldError } from '../../utils/httpError.js';
import { lineItemAmounts, roundMoney } from '../shared/lineItemMath.js';

/**
 * Discount policy (admin plan SAL-03, Jira CRM-424): the highest discount a role may give on a line item and as a
 * Lump Sum Discount, and whether it may sell below a product's MSP. Pure: the figures of a record's lines, the limits
 * of a role, and what goes over them. No database imports, so the approval core and the tests can read it.
 */

/** Modules with line items and a Lump Sum Discount. */
export const DISCOUNT_POLICY_MODULES = ['quotations', 'opportunities'] as const;
export type DiscountPolicyModule = (typeof DISCOUNT_POLICY_MODULES)[number];

export const isDiscountPolicyModule = (module: string): module is DiscountPolicyModule => (DISCOUNT_POLICY_MODULES as readonly string[]).includes(module);

/** Over the limit: `block` refuses the save; `approval` saves and sends the record for approval (AUT-03). */
export const DISCOUNT_POLICY_ACTIONS = ['block', 'approval'] as const;
export type DiscountPolicyAction = (typeof DISCOUNT_POLICY_ACTIONS)[number];

export const MAX_POLICY_ROLES = 100;

/** The Yes / No approval condition field: the record has something over the policy (CRM-668). */
export const DISCOUNT_BREACH_FIELD = 'discountPolicyBreach';
export const DISCOUNT_BREACH_LABEL = 'Over the Discount Policy';
/** Name of the approval process made when the policy first sends records for approval. */
export const DISCOUNT_APPROVAL_PROCESS_NAME = 'Over the discount policy';

export interface DiscountLimits {
    /** Highest discount on one line, as a % of its Gross Amount; null: no limit. */
    lineDiscountPercent: number | null;
    /** Highest Lump Sum Discount, as a % of the Total Taxable Amount; null: no limit. */
    lumpSumPercent: number | null;
    /** A line may sell below its product's MSP after the line's discount. */
    belowMsp: boolean;
}

export interface RoleDiscountLimits extends DiscountLimits {
    roleId: number;
}

export interface DiscountPolicy {
    enabled: boolean;
    action: DiscountPolicyAction;
    modules: DiscountPolicyModule[];
    /** Every role without a row of its own. */
    everyone: DiscountLimits;
    roles: RoleDiscountLimits[];
}

export const NO_LIMITS: DiscountLimits = { lineDiscountPercent: null, lumpSumPercent: null, belowMsp: true };

export const defaultDiscountPolicy = (): DiscountPolicy => ({ enabled: false, action: 'block', modules: [...DISCOUNT_POLICY_MODULES], everyone: { ...NO_LIMITS }, roles: [] });

export const hasLimits = (limits: DiscountLimits): boolean => limits.lineDiscountPercent !== null || limits.lumpSumPercent !== null || !limits.belowMsp;

/** The limits of a role: its own row, else everyone's. */
export function limitsFor(policy: DiscountPolicy, roleId: number | null): DiscountLimits {
    const own = roleId === null ? undefined : policy.roles.find((r) => r.roleId === roleId);
    const { lineDiscountPercent, lumpSumPercent, belowMsp } = own ?? policy.everyone;
    return { lineDiscountPercent, lumpSumPercent, belowMsp };
}

/**
 * A product's own line discount limit (its Maximum Discount, CRM-669), by product id: a number is its Own limit (%),
 * replacing the role's line limit; null is No limit (the line is never checked, nor its MSP). A product that follows
 * the policy has no entry.
 */
export type ProductDiscountLimits = ReadonlyMap<string, number | null>;

/** Whether any product of the record has a limit of its own (a role without limits still has lines to check). */
export const hasOwnProductLimits = (products: ProductDiscountLimits): boolean => [...products.values()].some((limit) => limit !== null);

export interface PolicyLine {
    productId?: string | null;
    productName: string;
    quantity: number;
    rate: number;
    discount: number;
    discountType?: string | null;
}

export interface DiscountFigures {
    /** Each line's discount as a % of its Gross Amount, in line order. */
    linePercents: number[];
    /** The Lump Sum Discount as a % of the Total Taxable Amount. */
    lumpSumPercent: number;
    /** Lines whose rate after the line's discount is under the product's MSP (both in rupees), by line index. */
    belowMsp: { index: number; name: string; netRate: number }[];
}

const num = (value: unknown): number => {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
};

const lineKey = (line: PolicyLine): string => (line.productId || line.productName).trim().toLowerCase();

/**
 * The discount figures of a record's lines. `mspByProduct` holds each product's MSP in rupees; `exchangeRate` is
 * rupees for one unit of the record's currency (1 for rupee records), so a foreign quotation compares in rupees.
 */
export function discountFigures(lines: readonly PolicyLine[], lumpSumDiscount: number, mspByProduct: ReadonlyMap<string, number>, exchangeRate = 1): DiscountFigures {
    const figures: DiscountFigures = { linePercents: [], lumpSumPercent: 0, belowMsp: [] };
    let subtotal = 0;
    lines.forEach((line, index) => {
        const amounts = lineItemAmounts({ quantity: num(line.quantity), rate: num(line.rate), discount: num(line.discount), discountType: line.discountType });
        subtotal += amounts.taxableAmount;
        figures.linePercents.push(amounts.grossAmount > 0 ? roundMoney((amounts.discountAmount / amounts.grossAmount) * 100) : 0);
        const msp = line.productId ? (mspByProduct.get(line.productId) ?? 0) : 0;
        const quantity = num(line.quantity);
        if (msp > 0 && quantity > 0) {
            const netRate = roundMoney((amounts.taxableAmount / quantity) * (exchangeRate > 0 ? exchangeRate : 1));
            if (netRate < msp) figures.belowMsp.push({ index, name: line.productName, netRate });
        }
    });
    figures.lumpSumPercent = subtotal > 0 ? roundMoney((num(lumpSumDiscount) / subtotal) * 100) : 0;
    return figures;
}

export interface DiscountBreach {
    kind: 'line' | 'lumpSum' | 'msp';
    /** To the person saving. */
    message: string;
    /** For the approver and the record's banner. */
    summary: string;
    path: string[];
}

const pct = (n: number): string => `${Number(n.toFixed(2))}%`;

/**
 * What the lines have over the limits. With `before` (the record as it was saved), only what this save made worse
 * counts: a discount someone with a higher limit gave stays when another person edits the rest of the record.
 * `products`: the lines' products with a Maximum Discount of their own (CRM-669): an Own limit replaces the role's line
 * limit for that line, and a No limit line is never over the policy (neither its discount nor its MSP).
 */
export function discountBreaches(
    lines: readonly PolicyLine[],
    figures: DiscountFigures,
    limits: DiscountLimits,
    before?: { lines: readonly PolicyLine[]; figures: DiscountFigures },
    products: ProductDiscountLimits = new Map(),
): DiscountBreach[] {
    const out: DiscountBreach[] = [];
    const productLimit = (line: PolicyLine): number | null | undefined => (line.productId ? products.get(line.productId) : undefined);
    const allowed = new Map<string, number>();
    before?.lines.forEach((line, i) => allowed.set(lineKey(line), Math.max(allowed.get(lineKey(line)) ?? 0, before.figures.linePercents[i] ?? 0)));
    figures.linePercents.forEach((percent, index) => {
        const line = lines[index];
        const own = productLimit(line);
        const lineLimit = own === undefined ? limits.lineDiscountPercent : own;
        if (lineLimit === null || percent <= lineLimit || percent <= (allowed.get(lineKey(line)) ?? 0)) return;
        out.push(
            own === undefined
                ? {
                      kind: 'line',
                      message: `Your role can give up to ${pct(lineLimit)} discount on a line item: ${line.productName} has ${pct(percent)}.`,
                      summary: `Line discount ${pct(percent)} on ${line.productName} (limit ${pct(lineLimit)})`,
                      path: ['lineItems', String(index), 'discount'],
                  }
                : {
                      kind: 'line',
                      message: `${line.productName} can take up to ${pct(lineLimit)} discount on a line item (its own limit): this line has ${pct(percent)}.`,
                      summary: `Line discount ${pct(percent)} on ${line.productName} (product limit ${pct(lineLimit)})`,
                      path: ['lineItems', String(index), 'discount'],
                  },
        );
    });
    const lumpLimit = limits.lumpSumPercent;
    if (lumpLimit !== null && figures.lumpSumPercent > lumpLimit && figures.lumpSumPercent > (before?.figures.lumpSumPercent ?? 0)) {
        out.push({
            kind: 'lumpSum',
            message: `Your role can give a Lump Sum Discount of up to ${pct(lumpLimit)} of the Total Taxable Amount: this one is ${pct(figures.lumpSumPercent)}.`,
            summary: `Lump Sum Discount ${pct(figures.lumpSumPercent)} of the Total Taxable Amount (limit ${pct(lumpLimit)})`,
            path: ['lumpSumDiscount'],
        });
    }
    if (!limits.belowMsp) {
        const lowest = new Map<string, number>();
        before?.figures.belowMsp.forEach((b) => {
            const key = lineKey(before.lines[b.index]);
            lowest.set(key, Math.min(lowest.get(key) ?? Number.POSITIVE_INFINITY, b.netRate));
        });
        for (const below of figures.belowMsp) {
            if (productLimit(lines[below.index]) === null) continue;
            const was = lowest.get(lineKey(lines[below.index]));
            if (was !== undefined && below.netRate >= was) continue;
            out.push({
                kind: 'msp',
                message: `${below.name} is below its MSP (minimum selling price) after the discount. Your role can't sell below MSP.`,
                summary: `${below.name} is below its MSP`,
                path: ['lineItems', String(below.index), 'discount'],
            });
        }
    }
    return out;
}

/** The breaches in one line of text, for the approval condition field (it changes when a figure does). */
export const breachText = (breaches: readonly DiscountBreach[]): string => breaches.map((b) => b.summary).join('; ');

export const breachErrors = (breaches: readonly DiscountBreach[]): ApiFieldError[] => breaches.map((b) => ({ path: b.path, message: b.message }));
