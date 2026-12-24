/**
 * The discount policy's two checks on an opportunity (Jira CRM-696). Pure: no database, no framework.
 *
 * The same file is in `backend-crm/src/modules/shared/discountBenefit.ts` and
 * `frontend-crm/src/lib/line-items/discountBenefit.ts` (a backend test checks they are identical), so what the form
 * shows while it is filled in is what the save is measured by. Change both together.
 *
 *   Permissible discount of a line = Gross Amount × its permissible % (the product's own, else the policy's default)
 *   1. Individual product discount: a line's Discount is more than its permissible discount.
 *   2. Combined opportunity benefit: the lines' Discounts + Commission + Lump Sum Discount are more than the lines'
 *      permissible discounts together.
 *
 * Lines of Exempted products are left out of both checks and of every sum. Amounts are compared to the paisa, so a
 * discount exactly on its limit is within it.
 */

/** A product's Maximum Discount (fixed `product_max_discount` options): how the policy checks its lines. */
export const MAX_DISCOUNT_OPTIONS = ['Follow the policy', 'Own limit', 'Exempted'] as const;
export type MaxDiscountOption = (typeof MAX_DISCOUNT_OPTIONS)[number];
/** The policy's default permissible discount. */
export const FOLLOW_DISCOUNT_POLICY: MaxDiscountOption = 'Follow the policy';
/** The product's own Maximum Discount (%). */
export const OWN_DISCOUNT_LIMIT: MaxDiscountOption = 'Own limit';
/** Left out of the policy: any discount, counted nowhere. */
export const EXEMPT_FROM_DISCOUNT_POLICY: MaxDiscountOption = 'Exempted';

/** What an admin sets in Admin › Sales setup › Discount policy. */
export interface DiscountRules {
    /** Permissible discount (%) of every product that follows the policy; null: not set. */
    defaultPercent: number | null;
    /** Check 1, individual product discount. */
    checkProducts: boolean;
    /** Check 2, combined opportunity benefit. */
    checkCombined: boolean;
    /** The Commission counts in the combined benefit. */
    countCommission: boolean;
    /** The Lump Sum Discount counts in the combined benefit. */
    countLumpSum: boolean;
}

/** What the policy reads of a line's product; none for a typed product, which follows the policy. */
export interface DiscountProduct {
    maxDiscount?: string | null;
    /** `''` and null: none. */
    maxDiscountPercent?: number | string | null;
}

export interface DiscountLine {
    productName: string;
    grossAmount: number;
    discountAmount: number;
    product?: DiscountProduct | null;
}

export interface DiscountDeal {
    lines: readonly DiscountLine[];
    /** `Yes` / `No`: a commission amount counts only with Yes. */
    commission?: string | null;
    commissionAmount?: number | string | null;
    lumpSumDiscount?: number | string | null;
}

/** A line whose discount is over its permissible discount. */
export interface ProductOverLimit {
    /** Its place among the lines, from 0. */
    index: number;
    productName: string;
    discountPercent: number;
    discountAmount: number;
    permissiblePercent: number;
    permissibleAmount: number;
}

export interface DiscountBenefit {
    /** Check 1: the lines over their own limit (none while the check is off). */
    productsOver: ProductOverLimit[];
    /** Check 2: how far the actual benefit is over the permissible limit (0: within it, or the check is off). */
    overBy: number;
    permissibleLimit: number;
    actualBenefit: number;
    /** What the actual benefit is made of; a part that doesn't count is 0. */
    productDiscount: number;
    commission: number;
    lumpSumDiscount: number;
}

const number = (value: unknown): number => {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
};

/** To the paisa, as `roundMoney` (lineItemMath.ts). */
const money = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** The permissible discount (%) of a line with this product; null: Exempted. */
export function permissiblePercent(product: DiscountProduct | null | undefined, defaultPercent: number): number | null {
    if (product?.maxDiscount === EXEMPT_FROM_DISCOUNT_POLICY) return null;
    const own = product?.maxDiscountPercent;
    // An Own limit without a percentage (only a direct database edit leaves one) follows the policy.
    return product?.maxDiscount === OWN_DISCOUNT_LIMIT && own !== null && own !== undefined && own !== '' ? number(own) : defaultPercent;
}

/** Both checks on a deal, or null while no default percentage is set (the policy can't be applied without one). */
export function discountBenefit(deal: DiscountDeal, rules: DiscountRules): DiscountBenefit | null {
    if (rules.defaultPercent === null) return null;
    const productsOver: ProductOverLimit[] = [];
    let permissibleLimit = 0;
    let productDiscount = 0;
    for (const [index, line] of deal.lines.entries()) {
        const percent = permissiblePercent(line.product, rules.defaultPercent);
        if (percent === null) continue;
        const permissibleAmount = money((line.grossAmount * percent) / 100);
        permissibleLimit += permissibleAmount;
        productDiscount += line.discountAmount;
        if (!rules.checkProducts || line.discountAmount <= permissibleAmount) continue;
        productsOver.push({
            index,
            productName: line.productName,
            discountPercent: money((line.discountAmount / line.grossAmount) * 100),
            discountAmount: line.discountAmount,
            permissiblePercent: percent,
            permissibleAmount,
        });
    }
    const commission = rules.countCommission && deal.commission === 'Yes' ? money(Math.max(0, number(deal.commissionAmount))) : 0;
    const lumpSumDiscount = rules.countLumpSum ? money(Math.max(0, number(deal.lumpSumDiscount))) : 0;
    permissibleLimit = money(permissibleLimit);
    productDiscount = money(productDiscount);
    const actualBenefit = money(productDiscount + commission + lumpSumDiscount);
    return {
        productsOver,
        overBy: rules.checkCombined ? money(Math.max(0, actualBenefit - permissibleLimit)) : 0,
        permissibleLimit,
        actualBenefit,
        productDiscount,
        commission,
        lumpSumDiscount,
    };
}
