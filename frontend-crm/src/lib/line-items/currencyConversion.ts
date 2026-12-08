import type { LineItem } from '@/types/lineItem.types';
import { roundMoney, type LineItemDiscountType } from './lineItemMath';

/**
 * Converting a quotation's amounts when its currency or exchange rate changes (admin plan ORG-04, Jira CRM-291).
 *
 * Line Rates, amount Discounts and the Lump Sum Discount are money in the quotation's currency; a change from rate
 * `from` to rate `to` (rupees for one unit; 1 for INR) turns each into rupees and back: `value × from ÷ to`, to the
 * cent. Percentage discounts and quantities don't change.
 *
 * Rounding to the cent each time would drift (₹10,000 → $118.87 → ₹9,999.77), so the rupee value behind each converted
 * amount is remembered (`ConversionMemo`): while an amount is still what the last conversion set, the next one starts
 * from its rupee value, and switching back to INR gives the original ₹10,000. An amount the user changed since starts
 * from what it is now.
 */

interface ConvertedLine {
    /** Rupee values: the Rate, and the Discount when it is an amount. */
    rupees: { rate: number; discount: number | null };
    /** What the conversion set, to tell whether the user changed the line since. */
    rate: number;
    discount: number;
    discountType: LineItemDiscountType;
}

export interface ConversionMemo {
    lines: Map<string, ConvertedLine>;
    lumpSum: { rupees: number; shown: number } | null;
}

export const emptyConversionMemo = (): ConversionMemo => ({ lines: new Map(), lumpSum: null });

const toCurrency = (rupees: number, rate: number) => roundMoney(rupees / rate);

/** Rupee values behind a line now at rate `from`: the remembered ones while the line is as the last conversion left it. */
function rupeesOf(line: LineItem, from: number, memo: ConversionMemo): ConvertedLine['rupees'] {
    const last = memo.lines.get(line.id);
    if (last && last.rate === line.rate && last.discount === line.discount && last.discountType === line.discountType) return last.rupees;
    return { rate: line.rate * from, discount: line.discountType === 'amount' ? line.discount * from : null };
}

/**
 * The lines and Lump Sum Discount at rate `to`, from rate `from` (pure apart from the memo it returns). `recompute`
 * brings a line's computed amounts up to date (computeLineItem).
 */
export function convertAmounts(
    lines: readonly LineItem[],
    lumpSum: number,
    from: number,
    to: number,
    memo: ConversionMemo,
    recompute: (line: LineItem) => LineItem,
): { lines: LineItem[]; lumpSum: number; memo: ConversionMemo } {
    const next: ConversionMemo = { lines: new Map(), lumpSum: null };
    const converted = lines.map((line) => {
        const rupees = rupeesOf(line, from, memo);
        const rate = toCurrency(rupees.rate, to);
        const discount = rupees.discount === null ? line.discount : Math.min(toCurrency(rupees.discount, to), roundMoney(line.quantity * rate));
        next.lines.set(line.id, { rupees, rate, discount, discountType: line.discountType });
        return recompute({ ...line, rate, discount });
    });
    const lumpRupees = memo.lumpSum && memo.lumpSum.shown === lumpSum ? memo.lumpSum.rupees : lumpSum * from;
    const nextLumpSum = toCurrency(lumpRupees, to);
    next.lumpSum = { rupees: lumpRupees, shown: nextLumpSum };
    return { lines: converted, lumpSum: nextLumpSum, memo: next };
}

/**
 * A catalog product's MRP (rupees) as the Rate of `line` in a currency at `rate`, remembered (with the line's Discount)
 * so a later conversion starts from the MRP itself.
 */
export function rateFromRupees(line: Pick<LineItem, 'id' | 'discount' | 'discountType'>, mrp: number, rate: number, memo: ConversionMemo): number {
    const converted = toCurrency(mrp, rate);
    const discount = line.discountType === 'amount' ? line.discount * rate : null;
    memo.lines.set(line.id, { rupees: { rate: mrp, discount }, rate: converted, discount: line.discount, discountType: line.discountType });
    return converted;
}
