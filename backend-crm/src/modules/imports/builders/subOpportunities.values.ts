import type { LineBilling, ParentLine, RequestedLine } from '../../sub-opportunities/subOpportunity.billing.js';
import { HttpError } from '../../../utils/httpError.js';
import { numberCell } from './quotations.values.js';

/** Pure cell readers of the sub-opportunities import (builders/subOpportunities.ts). */

/** Import-only cells of a sub-opportunity row: its opportunity and the one line it bills. */
export const SUB_OPPORTUNITY_LINE_KEYS = { product: 'lineProduct', quantity: 'lineQuantity', amount: 'lineAmount' } as const;

export type SubOpportunityLineCells = Record<keyof typeof SUB_OPPORTUNITY_LINE_KEYS, string>;

const nameKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();

const refuse = (message: string): never => {
    throw HttpError.badRequest(message, [{ path: ['lineItems'], message }]);
};

/** Reads the line cells of a row; a Quantity or Amount without its Product is refused. */
export function subOpportunityLineCells(values: Record<string, string>): SubOpportunityLineCells {
    const read = (key: string) => (values[key] ?? '').trim();
    const cells = { product: read(SUB_OPPORTUNITY_LINE_KEYS.product), quantity: read(SUB_OPPORTUNITY_LINE_KEYS.quantity), amount: read(SUB_OPPORTUNITY_LINE_KEYS.amount) };
    if (!cells.product && (cells.quantity || cells.amount)) refuse('Product is required when the row has a Quantity or an Amount.');
    return cells;
}

/** `Quantity` / `Amount` as a number above 0, or undefined when blank. */
function part(label: string, cell: string): number | undefined {
    const text = numberCell(cell);
    if (text === undefined) return undefined;
    const value = Number(text);
    return Number.isFinite(value) && value > 0 ? value : refuse(`${label} must be a number above 0.`);
}

/**
 * The line a row bills: the opportunity's line of that product (its name, any case), by quantity, or by amount for a
 * Service; a blank Quantity / Amount bills what is left of the line. No Product: undefined, every line still left.
 */
export function requestedLineOf(
    cells: SubOpportunityLineCells,
    lines: readonly Pick<ParentLine, 'id' | 'productName'>[],
    billing: ReadonlyMap<string, Pick<LineBilling, 'billBy' | 'left'>>,
): RequestedLine[] | undefined {
    if (!cells.product) return undefined;
    const named = lines.filter((line) => nameKey(line.productName) === nameKey(cells.product));
    // The same product on two lines: the one with something left to bill.
    const open = named.filter((line) => (billing.get(line.id)?.left ?? 0) > 0);
    if (named.length === 0) refuse(`Product '${cells.product}' is not on this opportunity.`);
    if (open.length === 0) refuse(`Nothing is left to bill of '${cells.product}' on this opportunity.`);
    if (open.length > 1) refuse(`'${cells.product}' is on ${open.length} lines of this opportunity: make its sub-opportunity from the opportunity instead.`);
    const line = open[0];
    const { billBy, left } = billing.get(line.id)!;
    if (billBy === 'amount') {
        if (cells.quantity) refuse(`'${cells.product}' is a service, billed by amount: fill Amount instead of Quantity.`);
        return [{ parentLineItemId: line.id, amount: part('Amount', cells.amount) ?? left }];
    }
    if (cells.amount) refuse(`'${cells.product}' is billed by quantity: fill Quantity instead of Amount.`);
    return [{ parentLineItemId: line.id, quantity: part('Quantity', cells.quantity) ?? left }];
}
