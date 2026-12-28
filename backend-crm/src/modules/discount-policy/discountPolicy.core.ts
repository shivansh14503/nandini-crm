import { formatMoney, formatNumber, type DisplayFormats } from '../company-formats/core/displayFormats.js';
import type { DiscountBenefit, DiscountRules } from '../shared/discountBenefit.js';
import { roundMoney } from '../shared/lineItemMath.js';

/**
 * The discount policy (Jira CRM-696; first built as SAL-03): when an opportunity's discounts need approval. The two
 * checks themselves are shared/discountBenefit.ts, which the form uses too; here are the policy an admin sets and what
 * the approvals engine reads of it. Pure: no database imports, so the approval core and the tests can read it.
 */

export interface DiscountPolicy extends DiscountRules {
    enabled: boolean;
}

/** Off, and without a permissible discount: an admin enters it, there is no built-in one. */
export const defaultDiscountPolicy = (): DiscountPolicy => ({
    enabled: false,
    defaultPercent: null,
    checkProducts: true,
    checkCombined: true,
    countCommission: true,
    countLumpSum: true,
});

// ── Approval condition fields ────────────────────────────────────────────────

/** Yes / No: the opportunity is over either check. */
export const DISCOUNT_BREACH_FIELD = 'discountPolicyBreach';
/** Yes / No: check 1, a product's discount is over its permissible discount. */
export const PRODUCT_BREACH_FIELD = 'discountProductBreach';
/** Yes / No: check 2, the combined benefit is over the permissible limit. */
export const BENEFIT_BREACH_FIELD = 'discountBenefitBreach';

export const DISCOUNT_BREACH_LABELS = {
    [DISCOUNT_BREACH_FIELD]: 'Over the Discount Policy',
    [PRODUCT_BREACH_FIELD]: "Over a Product's Permissible Discount",
    [BENEFIT_BREACH_FIELD]: 'Over the Combined Permissible Limit',
} as const;
export type DiscountBreachField = keyof typeof DISCOUNT_BREACH_LABELS;
export const DISCOUNT_BREACH_FIELDS = Object.keys(DISCOUNT_BREACH_LABELS) as DiscountBreachField[];
export const isDiscountBreachField = (key: string): key is DiscountBreachField => key in DISCOUNT_BREACH_LABELS;

/** Name of the approval process made when the policy is first switched on. */
export const DISCOUNT_APPROVAL_PROCESS_NAME = 'Over the discount policy';

/** One thing over the policy, as the figures of the approval popup's table (CRM-736). Amounts are in rupees. */
export interface DiscountOver {
    /** Check 1, a product's discount, or check 2, the combined benefit. */
    kind: 'product' | 'combined';
    /** The product; empty for the combined benefit. */
    productName: string;
    asked: number;
    permissible: number;
    overBy: number;
    /** Of the line's gross amount; null for the combined benefit. */
    askedPercent: number | null;
    permissiblePercent: number | null;
    /** What the combined benefit is made of; null for a product. */
    parts: { productDiscount: number; commission: number; lumpSumDiscount: number } | null;
    /** The same in words: its sentence among the reasons. */
    reason: string;
}

/** What a condition field that is Yes found. */
export interface DiscountBreach {
    /** One sentence for each thing over the policy, for the person sending it and the approver. */
    reasons: string[];
    /** The same things as figures. */
    over: DiscountOver[];
    /** The figures an approval covers: other ones ask again. */
    figures: string;
}

/** The condition fields that are Yes; a field left out is No. */
export type DiscountBreaches = Partial<Record<DiscountBreachField, DiscountBreach>>;

/** What a deal has over the policy, in the company's number format. */
export function discountBreaches(benefit: DiscountBenefit, formats: DisplayFormats): DiscountBreaches {
    const money = (amount: number) => formatMoney(amount, formats, { minDecimals: Number.isInteger(amount) ? 0 : 2 });
    const percent = (value: number) => `${formatNumber(value, formats)}%`;
    const found: DiscountBreaches = {};
    if (benefit.productsOver.length > 0) {
        const over = benefit.productsOver.map(
            (line): DiscountOver => ({
                kind: 'product',
                productName: line.productName,
                asked: line.discountAmount,
                permissible: line.permissibleAmount,
                overBy: roundMoney(line.discountAmount - line.permissibleAmount),
                askedPercent: line.discountPercent,
                permissiblePercent: line.permissiblePercent,
                parts: null,
                reason: `${line.productName}: discount ${percent(line.discountPercent)} (${money(line.discountAmount)}) is over the permissible ${percent(line.permissiblePercent)} (${money(line.permissibleAmount)})`,
            }),
        );
        found[PRODUCT_BREACH_FIELD] = {
            reasons: over.map((o) => o.reason),
            over,
            figures: benefit.productsOver.map((line) => `${line.productName}:${line.discountAmount}/${line.permissibleAmount}`).join('|'),
        };
    }
    if (benefit.overBy > 0) {
        const parts = [
            `product discounts ${money(benefit.productDiscount)}`,
            ...(benefit.commission > 0 ? [`Commission ${money(benefit.commission)}`] : []),
            ...(benefit.lumpSumDiscount > 0 ? [`Lump Sum Discount ${money(benefit.lumpSumDiscount)}`] : []),
        ];
        const reason = `Combined benefit ${money(benefit.actualBenefit)} is ${money(benefit.overBy)} over the permissible limit of ${money(benefit.permissibleLimit)} (${parts.join(' + ')})`;
        found[BENEFIT_BREACH_FIELD] = {
            reasons: [reason],
            over: [
                {
                    kind: 'combined',
                    productName: '',
                    asked: benefit.actualBenefit,
                    permissible: benefit.permissibleLimit,
                    overBy: benefit.overBy,
                    askedPercent: null,
                    permissiblePercent: null,
                    parts: { productDiscount: benefit.productDiscount, commission: benefit.commission, lumpSumDiscount: benefit.lumpSumDiscount },
                    reason,
                },
            ],
            figures: `${benefit.actualBenefit}/${benefit.permissibleLimit}`,
        };
    }
    const all = Object.values(found);
    if (all.length > 0) found[DISCOUNT_BREACH_FIELD] = { reasons: all.flatMap((b) => b.reasons), over: all.flatMap((b) => b.over), figures: all.map((b) => b.figures).join('||') };
    return found;
}
