import type { Prisma } from '../../generated/prisma/client.js';
import { parseStringArray } from '../../utils/mappers.js';
import { clipLabel } from '../shared/opportunityLabel.js';

/** What the records of a customer are called on its 360: the customer's own name says nothing there. */

const MOST = 120;

/** Lines read to name a deal or a quotation. */
export const NAMING_LINES = { select: { productName: true }, orderBy: { sortOrder: 'asc' }, take: 3 } as const satisfies Prisma.OpportunityLineItemFindManyArgs;

/** By its products, the first two; else by its product categories. Null when it has neither. */
export function dealTitle({ lineItems, productCategoryJson }: { lineItems: readonly { productName: string }[]; productCategoryJson: string | null }): string | null {
    const names = lineItems.length ? [...new Set(lineItems.map(({ productName }) => productName.trim()))].filter(Boolean) : parseStringArray(productCategoryJson);
    if (names.length === 0) return null;
    return clipLabel(names.length > 2 ? `${names.slice(0, 2).join(', ')} and more` : names.join(' and '), MOST);
}

export const NAMING_REQUIREMENT = { select: { text: true }, orderBy: { sortOrder: 'asc' }, take: 1 } as const satisfies Prisma.DevelopmentProjectRequirementFindManyArgs;

/** By its first requirement, as somebody wrote it. */
export const projectTitle = ({ requirements }: { requirements: readonly { text: string }[] }): string | null => firstLine(requirements[0]?.text, MOST);

/** The first line of a long text that says something, cut to `most` characters. */
export function firstLine(text: string | null | undefined, most: number): string | null {
    const line = (text ?? '').split(/\r?\n/).find((part) => part.trim());
    return line ? clipLabel(line.trim().replace(/\s+/g, ' '), most) : null;
}
