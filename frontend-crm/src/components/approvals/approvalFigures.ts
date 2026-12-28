import type { DiscountOver } from '@/types/approval.types';
import { fmtMoney, fmtNumber } from '@/utils/formats';

export const money = (amount: number): string => fmtMoney(amount, { minDecimals: Number.isInteger(amount) ? 0 : 2 });
export const percent = (value: number): string => `${fmtNumber(value)}%`;

export type DealOver = Pick<DiscountOver, 'asked' | 'permissible' | 'overBy'>;

/** How a deal stands against the policy: by its products' own limits together, or by the combined limit, whichever is over by more. */
export function dealOver(discounts: readonly DiscountOver[]): DealOver {
    const total = (kind: DiscountOver['kind']): DealOver =>
        discounts
            .filter((d) => d.kind === kind)
            .reduce((sum, d) => ({ asked: sum.asked + d.asked, permissible: sum.permissible + d.permissible, overBy: sum.overBy + d.overBy }), { asked: 0, permissible: 0, overBy: 0 });
    const products = total('product');
    const combined = total('combined');
    return products.overBy > combined.overBy ? products : combined;
}

export const overPolicyText = (over: DealOver): string => `${money(over.overBy)} over the discount policy`;

/** What a combined benefit is made of, leaving out what is 0. */
export const benefitParts = (parts: NonNullable<DiscountOver['parts']>): { label: string; amount: number }[] =>
    [
        { label: 'Product discounts', amount: parts.productDiscount },
        { label: 'Commission', amount: parts.commission },
        { label: 'Lump Sum Discount', amount: parts.lumpSumDiscount },
    ].filter((part) => part.amount > 0);

/** The discounts in one line: each product over its limit, else the product discounts together, and what is given besides. */
export function discountsInShort(discounts: readonly DiscountOver[]): string {
    const products = discounts.filter((d) => d.kind === 'product');
    const parts = discounts.flatMap((d) => (d.parts ? benefitParts(d.parts) : []));
    return [
        ...products.map((d) => (d.askedPercent !== null && d.permissiblePercent !== null ? `${d.productName} ${percent(d.askedPercent)} (permissible ${percent(d.permissiblePercent)})` : d.productName)),
        ...parts.filter((part) => products.length === 0 || part.label !== 'Product discounts').map((part) => `${part.label} ${money(part.amount)}`),
    ].join(' · ');
}
