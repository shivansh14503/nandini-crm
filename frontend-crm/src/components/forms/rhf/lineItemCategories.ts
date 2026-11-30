'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { recordLookupService, type ProductLookupItem } from '@/services/recordLookup.service';
import { lineItemSummary, toGstType, toRoundOff, type GstType } from '@/lib/line-items';
import type { LineItem, LineItemsValues } from '@/types/lineItem.types';

/**
 * Line items follow the record's Product Category (CRM-173), on records that have both (opportunities):
 *
 * - The Product Catalog popup and the typed product suggestions offer only Active products of the selected categories.
 *   A product of another category needs its category added to Product Category first.
 * - A line change that leaves a category without a line (the Remove line ×, the Product field's clear ×, or picking
 *   a product of another category on the line) removes that category, the last one too (CRM-177). Typing over a
 *   product name removes nothing.
 * - Removing a category that still has lines asks first, then removes those lines with it.
 * - The server refuses a save that creates a mismatch (shared/lineItems.ts `assertLineItemsInCategories`); lines saved
 *   before the rule whose product was already outside the categories keep saving.
 *
 * - Saving with a selected category that no line holds drops that category (CRM-191, enforced by the server), and the
 *   form says which ones went (`removedCategoriesMessage`).
 *
 * Typed products (no catalog link) belong to no category and are never counted.
 */

/** The form field the line items follow (the same key and label everywhere: `productCategory`, "Product Category"). */
export const LINE_ITEM_CATEGORY_FIELD = 'productCategory';

const categoryKey = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

/** Dropdown values compare as the server does: trimmed, case-insensitive. */
export const sameCategory = (a: string | null | undefined, b: string | null | undefined) => categoryKey(a) !== '' && categoryKey(a) === categoryKey(b);

/** `category` is one of `categories`. */
export const hasCategory = (categories: readonly string[], category: string | null | undefined) => categories.some((c) => sameCategory(c, category));

const NO_PRODUCTS: ProductLookupItem[] = [];

/** The sorted, distinct product ids on these lines. */
export const lineProductIdsOf = (lines: readonly Pick<LineItem, 'productId'>[]) =>
    [...new Set(lines.map((line) => line.productId).filter((id): id is string => Boolean(id)))].sort();

/**
 * The catalog products on these lines (any status): their Rate / GST locks and their Product Category. One query
 * (CRM-153: no catalog download), shared by the line items editor and the Product Category field.
 */
export function useLineProducts(lines: readonly Pick<LineItem, 'productId'>[], enabled = true) {
    const ids = lineProductIdsOf(lines);
    const query = useQuery({
        queryKey: [...queryKeys.products.lists(), 'lookup-ids', ids] as const,
        queryFn: ({ signal }) => recordLookupService.products({ ids, limit: 100 }, signal),
        enabled: enabled && ids.length > 0,
        placeholderData: keepPreviousData,
    });
    return { products: query.data ?? NO_PRODUCTS, isFetching: query.isFetching };
}

/**
 * The categories a change of the lines left without a line (CRM-177): the categories of the products on the lines
 * `before` that no line holds `after`. `categoryOf` gives a product's catalog category (null / undefined: none or
 * unknown, which holds no category). Every such category goes, the last one too: Product Category's required check
 * then asks for one again.
 */
export function orphanedCategories(
    before: readonly Pick<LineItem, 'productId'>[],
    after: readonly Pick<LineItem, 'productId'>[],
    categoryOf: (productId: string) => string | null | undefined,
): string[] {
    const categoriesOf = (lines: readonly Pick<LineItem, 'productId'>[]) =>
        lines.map((line) => (line.productId ? categoryOf(line.productId) : null)).filter((c): c is string => Boolean(c?.trim()));
    const kept = categoriesOf(after);
    const lost: string[] = [];
    for (const category of categoriesOf(before)) {
        if (!hasCategory(kept, category) && !hasCategory(lost, category)) lost.push(category);
    }
    return lost;
}

/**
 * The message for the categories a save dropped because no line item holds them (CRM-191, the server's
 * `unusedProductCategories`): "Product Category 'AMC' was removed because no line item was added for it."
 */
export function removedCategoriesMessage(categories: readonly string[]): string {
    const quoted = categories.map((category) => `'${category}'`);
    if (quoted.length <= 1) return `Product Category ${quoted[0] ?? ''} was removed because no line item was added for it.`;
    const list = `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
    return `Product Categories ${list} were removed because no line items were added for them.`;
}

/** The categories in `before` that `after` no longer has. */
export const removedCategories = (before: readonly string[], after: readonly string[]) => before.filter((c) => !hasCategory(after, c));

/** The lines whose catalog product is of one of `categories` (`categoryOf` gives a line product's category). */
export function linesOfCategories<L extends Pick<LineItem, 'productId'>>(lines: readonly L[], categories: readonly string[], categoryOf: (productId: string) => string | null | undefined): L[] {
    return lines.filter((line) => Boolean(line.productId) && hasCategory(categories, categoryOf(line.productId!)));
}

/** The totals the editor writes with the lines (Summary Breakdown order). */
export const WRITTEN_LINE_TOTALS = ['totalAmount', 'totalDiscount', 'subtotal', 'actualBeforeTax', 'totalTax', 'roundOffAmount', 'grandTotal'] as const;

/** Lines with the totals they come to, as the editor writes them: every field to set on the form. */
export function lineItemsWithTotals(
    items: LineItem[],
    options: { lumpSumDiscount?: number; roundOff?: unknown; gstType?: unknown },
): Pick<LineItemsValues, 'lineItems' | 'gstType' | (typeof WRITTEN_LINE_TOTALS)[number]> {
    const gstType: GstType | null = toGstType(options.gstType);
    const summary = lineItemSummary(items, { lumpSumDiscount: options.lumpSumDiscount || 0, roundOff: toRoundOff(options.roundOff), gstType });
    return {
        lineItems: items,
        gstType,
        ...(Object.fromEntries(WRITTEN_LINE_TOTALS.map((key) => [key, summary[key]])) as Pick<LineItemsValues, (typeof WRITTEN_LINE_TOTALS)[number]>),
    };
}
