import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import type { TransactionClient } from '../../config/prisma.js';
import type { OpportunityLineItem, Prisma, QuotationLineItem } from '../../generated/prisma/client.js';
import { HttpError } from '../../utils/httpError.js';
import { decimalToNumber } from '../../utils/mappers.js';
import { optionalLongText, optionalText, requiredText } from '../../validators/common.js';
import { isActiveProductStatus } from '../products/product.validator.js';
import {
    DEFAULT_DISCOUNT_TYPE,
    isBlankLineItem,
    LINE_ITEM_DISCOUNT_TYPES,
    lineItemAmounts,
    lineItemTotals,
    normalizeTaxRate,
    roundMoney,
    toDiscountType,
    toRoundOff,
    type GstType,
    type LineItemAmounts,
    type LineItemDiscountType,
    type LineItemTotals,
    type LineItemTotalsOptions,
} from './lineItemMath.js';

export {
    customerStateOf,
    gstTypeFor,
    isBlankLineItem,
    lineItemAmounts,
    lineItemSummary,
    lineItemTotals,
    normalizeTaxRate,
    parseTaxRate,
    toDiscountType,
    toGstType,
    toRoundOff,
    DEFAULT_DISCOUNT_TYPE,
    GST_TYPES,
    LINE_ITEM_DISCOUNT_TYPES,
    LINE_ITEM_TAX_RATES,
} from './lineItemMath.js';
export type { GstType, LineItemAmounts, LineItemDiscountType, LineItemSummary, LineItemTaxRow, LineItemTotals, LineItemTotalsOptions } from './lineItemMath.js';

/**
 * Line items shared by opportunities and quotations (Jira CRM-111): one shape, one set of labels and one calculation
 * (lineItemMath.ts, mirrored by the frontend's CrmLineItemsSection), so client and server agree to the paisa.
 *
 * Fields: Product, Quantity, Rate (the product's MRP; typed only for products without one), Gross Amount
 * (Quantity × Rate), Discount (a percentage or an amount off the line, by `discountType`), Taxable Amount
 * (Gross − Discount), GST (the product's Tax Rate) and the optional Description and Note. Only Discount, Description and Note may be left empty. A line with nothing entered
 * is dropped (the form always shows one empty line). Quotations and opportunities both need at least one line.
 */

const MAX_LINE_ITEMS = 200;
const MAX_AMOUNT = 1e13;

const number = (field: string, max = MAX_AMOUNT) =>
    z.coerce
        .number({ error: `${field} must be a number.` })
        .refine(Number.isFinite, { message: `${field} must be a number.` })
        .refine((value) => value >= 0, { message: `${field} cannot be negative.` })
        .refine((value) => value <= max, { message: `${field} is too large.` });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Accepts lines in the format before CRM-111 too (imports, older clients, demo data): `amount` is the Rate, a
 * `direct` (per unit) discount becomes the amount it came to on the line (`amount` type), and `GST 18%` / `--None--`
 * become `18%` / `0%`. A missing `discountType` is a percentage. Derived values sent by the client are ignored.
 */
export function normalizeLineItemInput(value: unknown): unknown {
    if (!isRecord(value)) return value;
    const { amount, salePrice: _salePrice, taxAmount: _taxAmount, total: _total, grossAmount: _gross, discountAmount: _discountAmount, taxableAmount: _taxable, ...rest } = value;
    const rate = rest.rate ?? amount;
    let discount = rest.discount;
    let discountType = rest.discountType;
    if (discountType === 'direct') {
        discount = roundMoney((Number(discount) || 0) * (Number(rest.quantity) || 1));
        discountType = 'amount';
    }
    return {
        ...rest,
        discountType: discountType === undefined || discountType === null || discountType === '' ? DEFAULT_DISCOUNT_TYPE : discountType,
        rate: rate === '' || rate === null ? undefined : rate,
        discount: discount === '' || discount === null || discount === undefined ? 0 : discount,
        taxRate: typeof rest.taxRate === 'string' ? normalizeTaxRate(rest.taxRate) : rest.taxRate,
    };
}

export const lineItemInputSchema = z.preprocess(
    normalizeLineItemInput,
    z.object({
        id: z.string().optional(),
        productId: optionalText('Product', 50),
        productName: requiredText('Product', L.organizationName),
        quantity: number('Quantity', 1e6).refine((value) => value >= 1, { message: 'Quantity must be at least 1.' }),
        // Missing → 0 → "Rate is required." (a product without an MRP needs a typed Rate).
        rate: z.preprocess((value) => (value === undefined ? 0 : value), number('Rate').refine((value) => value > 0, { message: 'Rate is required.' })),
        discount: number('Discount').default(0),
        discountType: z.enum(LINE_ITEM_DISCOUNT_TYPES, { error: 'Discount type must be percentage or amount.' }).default(DEFAULT_DISCOUNT_TYPE),
        taxRate: z
            .string({ error: 'GST is required.' })
            .trim()
            .min(1, { message: 'GST is required.' })
            .max(20)
            .refine((value) => /\d\s*%/.test(value), { message: 'GST must be a rate such as 18%.' }),
        description: optionalLongText(),
        note: optionalLongText(),
        // Opportunity lines only (CRM-390): its format is checked by opportunity.tallySerials.ts, which lets a line keep
        // a serial saved before the 9-digit rule; quotations ignore it. Several serials are comma separated (CRM-443).
        tallySerialNo: optionalText('Tally Serial No', 1000),
        // grossAmount / discountAmount / taxableAmount are derived; client values are ignored.
    }).superRefine((item, ctx) => {
        if (item.discountType === 'percentage' && item.discount > 100) {
            ctx.addIssue({ code: 'custom', path: ['discount'], message: 'Discount cannot exceed 100%.' });
        } else if (item.discountType === 'amount' && item.discount > roundMoney(item.quantity * item.rate)) {
            ctx.addIssue({ code: 'custom', path: ['discount'], message: 'Discount cannot exceed the Gross Amount.' });
        }
    }),
);

export type LineItemInput = z.infer<typeof lineItemInputSchema>;

/** Drops the lines nothing was entered on (the empty line the form always shows) before validating the rest. */
const dropBlankLines = (value: unknown): unknown =>
    Array.isArray(value) ? value.filter((item) => !(isRecord(item) && isBlankLineItem(normalizeLineItemInput(item) as Record<string, unknown>))) : value;

const lineItemArray = z.array(lineItemInputSchema).max(MAX_LINE_ITEMS, { message: `At most ${MAX_LINE_ITEMS} line items are allowed.` });

/**
 * Opportunity line items as stored: may be empty (opportunities made by Convert Lead, imports, or saved before the
 * line was required). Create and form saves check requiredOpportunityLineItemsSchema on top.
 */
export const lineItemListSchema = z.preprocess(dropBlankLines, lineItemArray);

/** "At least one line item" message for a record (`quotation`, `opportunity`). */
export const lineItemsRequiredMessage = (record: string) => `At least one line item is required to save the ${record}.`;

/** Line items with at least one filled line (quotations; opportunities saved from their form). */
export const requiredLineItemList = (record: string) =>
    z.preprocess(dropBlankLines, lineItemArray.min(1, { message: lineItemsRequiredMessage(record) }));

/** Quotation line items: at least one. */
export const requiredLineItemListSchema = requiredLineItemList('quotation');

/** Rejects a save with no filled line item (blank lines are already dropped by the list schemas). */
export function assertHasLineItems(lineItems: readonly unknown[], record: string): void {
    if (lineItems.length > 0) return;
    const message = lineItemsRequiredMessage(record);
    throw HttpError.badRequest(message, [{ path: ['lineItems'], message }]);
}

export interface ComputedLineItem extends LineItemInput, LineItemAmounts {}

/** Per-line amounts and the document totals, exactly as the line items editor shows them. */
export function calculateLineItems(items: readonly LineItemInput[], options: LineItemTotalsOptions): { items: ComputedLineItem[]; totals: LineItemTotals } {
    return {
        items: items.map((item) => ({ ...item, ...lineItemAmounts(item) })),
        totals: lineItemTotals(items, options),
    };
}

/** The Summary Breakdown's Round Off checkbox: on unless sent false (`false`, 'false', 0). */
export const roundOffSchema = z.preprocess((value) => (value === undefined || value === null || value === '' ? true : toRoundOff(value)), z.boolean());

/** Column values of the Summary Breakdown: the computed totals and what they were computed with. */
export function totalsData(totals: LineItemTotals, options: { lumpSumDiscount: number; roundOff: boolean; gstType: GstType | null }) {
    return { ...totals, lumpSumDiscount: options.lumpSumDiscount, roundOff: options.roundOff, gstType: options.gstType };
}

export const lumpSumTooLargeMessage = 'Lump Sum Discount cannot exceed the Total Taxable Amount.';

/** Rejects a Lump Sum Discount above the Total Taxable Amount (the lines' Taxable Amounts added up). */
export function assertLumpSumWithinTotal(items: readonly LineItemInput[], lumpSumDiscount: number): void {
    const subtotal = lineItemTotals(items).subtotal;
    if (roundMoney(lumpSumDiscount) > subtotal) {
        throw HttpError.badRequest(lumpSumTooLargeMessage, [{ path: ['lumpSumDiscount'], message: lumpSumTooLargeMessage }]);
    }
}

const TOTAL_FIELDS = ['totalAmount', 'totalDiscount', 'subtotal', 'actualBeforeTax', 'totalTax', 'roundOffAmount', 'grandTotal'] as const;

/**
 * Rejects a request whose explicitly sent totals disagree with the line items (a stale or tampered quote), to the
 * paisa. Only fields present in the request are compared; the stored values are always the computed ones.
 */
export function assertTotalsMatch(sent: Record<string, unknown>, computed: LineItemTotals): void {
    const mismatches = TOTAL_FIELDS.filter((field) => field in sent && sent[field] !== null && sent[field] !== undefined && sent[field] !== '')
        .filter((field) => Math.abs(roundMoney(Number(sent[field])) - computed[field]) >= 0.005)
        .map((field) => ({ message: `${field} should be ${computed[field]} for these line items.`, path: [field] }));
    if (mismatches.length > 0) {
        throw HttpError.badRequest('Totals do not match the line items. Refresh the totals and try again.', mismatches);
    }
}

export const inactiveProductMessage = (name: string) => `${name} is Inactive in the Product Catalog and can't be added to a line item.`;

export interface PreparedLineItems {
    /** The lines, with Rate and GST taken from the Product Catalog where the product sets them. */
    items: LineItemInput[];
    /** Product ids that exist (deleted products stay linked for history). */
    knownProductIds: Set<string>;
}

/**
 * How a newly linked product is priced on the record (CRM-291): its MRP (rupees) divided by `exchangeRate` (rupees for
 * one unit of the record's currency; 1 for INR and opportunities), and its Tax Rate only while `chargesGst`.
 */
export interface LinePricing {
    exchangeRate: number;
    chargesGst: boolean;
}

const RUPEE_PRICING: LinePricing = { exchangeRate: 1, chargesGst: true };

/** The Product Catalog columns `prepareLineItems` checks a line's product against. */
export const LINE_PRODUCT_SELECT = { id: true, status: true, isDeleted: true, productName: true, mrp: true, taxRate: true } as const;
export type LineProductRow = Prisma.ProductGetPayload<{ select: typeof LINE_PRODUCT_SELECT }>;

/**
 * Checks the lines' products and applies the catalog's pricing. An Inactive product can't be newly added: only lines
 * whose product is in `alreadyLinked` (the record's own saved lines, or the opportunity a quotation is made from) may
 * keep one. A newly linked product with an MRP sets the line's Rate, and one with a Tax Rate sets its GST (the form
 * shows both as not editable); lines already linked keep the values they were saved with. `pricing`: a quotation in
 * another currency converts the MRP and takes no GST.
 *
 * `readProducts` are product rows the caller already read in this transaction (an import row looks its product up
 * by code or name): when they cover every line's product, the catalog isn't read a second time.
 */
export async function prepareLineItems(
    tx: TransactionClient,
    items: readonly LineItemInput[],
    alreadyLinked: ReadonlySet<string> = new Set(),
    readProducts: readonly LineProductRow[] = [],
    pricing: LinePricing = RUPEE_PRICING,
): Promise<PreparedLineItems> {
    const ids = [...new Set(items.map((item) => item.productId).filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) return { items: [...items], knownProductIds: new Set() };
    const covered = ids.every((id) => readProducts.some((row) => row.id === id));
    const found = covered
        ? readProducts.filter((row) => ids.includes(row.id))
        : await tx.product.findMany({ where: { id: { in: ids } }, select: LINE_PRODUCT_SELECT });
    const inactive = new Map(found.filter((row) => !row.isDeleted && !isActiveProductStatus(row.status) && !alreadyLinked.has(row.id)).map((row) => [row.id, row.productName]));
    const issues = items.flatMap((item, index) => {
        const name = item.productId ? inactive.get(item.productId) : undefined;
        return name ? [{ message: inactiveProductMessage(name), path: ['lineItems', String(index), 'productName'] }] : [];
    });
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);

    const catalog = new Map(found.filter((row) => !row.isDeleted && !alreadyLinked.has(row.id)).map((row) => [row.id, row]));
    const priced = items.map((item) => {
        const product = item.productId ? catalog.get(item.productId) : undefined;
        if (!product) return item;
        const mrp = product.mrp ? decimalToNumber(product.mrp) : 0;
        const taxRate = pricing.chargesGst ? normalizeTaxRate(product.taxRate) : '';
        return { ...item, ...(mrp > 0 ? { rate: roundMoney(mrp / pricing.exchangeRate) } : {}), ...(taxRate ? { taxRate } : {}) };
    });
    return { items: priced, knownProductIds: new Set(found.map((row) => row.id)) };
}

const categoryKey = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

export const productOutsideCategoriesMessage = (name: string, category: string) =>
    `${name} is in Product Category ${category}, which isn't selected. Add ${category} to Product Category first.`;
export const productWithoutCategoryMessage = (name: string) =>
    `${name} has no Product Category in the Product Catalog, so it can't be added. Give it a category in the Product Catalog first.`;

/** The record's Product Category values: what this save sends and what it was saved with (none on a create). */
export interface LineItemCategoryRule {
    selected: readonly string[];
    before?: readonly string[];
}

/**
 * Line items follow the record's Product Category (CRM-173): every line's catalog product must be in one of the
 * selected categories. The save may not create a mismatch: a newly linked product outside them is refused, and so is
 * a category removed while its lines stay. A line the record already had whose product was outside its saved
 * categories (saved before the rule, or the product moved category in the catalog since) keeps saving, so older
 * records stay editable. Typed products (no catalog link) and deleted catalog products are not checked.
 */
export async function assertLineItemsInCategories(
    tx: TransactionClient,
    items: readonly Pick<LineItemInput, 'productId'>[],
    rule: LineItemCategoryRule,
    alreadyLinked: ReadonlySet<string> = new Set(),
): Promise<void> {
    const ids = [...new Set(items.map((item) => item.productId).filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) return;
    const found = await tx.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, isDeleted: true, productName: true, productCategory: true },
    });
    const selected = new Set(rule.selected.map(categoryKey).filter(Boolean));
    const before = new Set((rule.before ?? []).map(categoryKey).filter(Boolean));
    const refused = new Map<string, string>();
    for (const product of found) {
        if (product.isDeleted) continue;
        const category = categoryKey(product.productCategory);
        if (category && selected.has(category)) continue;
        // Already on the record and already outside its saved categories: a mismatch this save didn't create.
        if (alreadyLinked.has(product.id) && !(category && before.has(category))) continue;
        const shown = product.productCategory?.trim() ?? '';
        refused.set(product.id, shown ? productOutsideCategoriesMessage(product.productName, shown) : productWithoutCategoryMessage(product.productName));
    }
    const issues = items.flatMap((item, index) => {
        const message = item.productId ? refused.get(item.productId) : undefined;
        return message ? [{ message, path: ['lineItems', String(index), 'productName'] }] : [];
    });
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
}

/**
 * The selected Product Categories no line item holds (CRM-191): saving a record with a category whose lines were never
 * added drops that category, and the caller tells the user which ones went. A line holds the category of its catalog
 * product (deleted products keep theirs); typed products (no catalog link) hold none, as in the form's CRM-177 rule.
 *
 * Nothing is dropped when there are no lines (the "at least one line item" check refuses that save instead) or when
 * no line holds any selected category (only typed products, or lines saved before CRM-173): dropping every category
 * would leave the required Product Category empty.
 */
export async function unusedProductCategories(
    tx: Pick<TransactionClient, 'product'>,
    categories: readonly string[],
    items: readonly Pick<LineItemInput, 'productId'>[],
): Promise<string[]> {
    if (categories.length === 0 || items.length === 0) return [];
    const ids = [...new Set(items.map((item) => item.productId).filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) return [];
    const found = await tx.product.findMany({ where: { id: { in: ids } }, select: { productCategory: true } });
    const held = new Set(found.map((row) => categoryKey(row.productCategory)).filter(Boolean));
    const unused = categories.filter((category) => !held.has(categoryKey(category)));
    return unused.length === categories.length ? [] : unused;
}

/** `prepareLineItems` for callers that only need the existing product ids. */
export async function resolveProductIds(tx: TransactionClient, items: readonly LineItemInput[], alreadyLinked: ReadonlySet<string> = new Set()): Promise<Set<string>> {
    return (await prepareLineItems(tx, items, alreadyLinked)).knownProductIds;
}

/** Product ids already on saved line items (kept by `prepareLineItems` even when the product is now Inactive). */
export const linkedProductIds = (rows: readonly { productId: string | null }[]): Set<string> =>
    new Set(rows.map((row) => row.productId).filter((id): id is string => Boolean(id)));

/** Column values for a line item row (parent FK added by the caller). */
export function toLineItemData(item: ComputedLineItem, index: number, knownProductIds: Set<string>) {
    return {
        productId: item.productId && knownProductIds.has(item.productId) ? item.productId : null,
        productName: item.productName,
        quantity: item.quantity,
        rate: item.rate,
        grossAmount: item.grossAmount,
        discount: item.discount,
        discountType: item.discountType,
        discountAmount: item.discountAmount,
        taxRate: item.taxRate,
        taxableAmount: item.taxableAmount,
        description: item.description ?? null,
        note: item.note ?? null,
        sortOrder: index,
    };
}

/** `LineItem` DTO (frontend-crm/src/types/lineItem.types.ts), the same on opportunities and quotations. */
export interface LineItemDto {
    /** Opportunity lines only (CRM-390). */
    tallySerialNo?: string;
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    rate: number;
    grossAmount: number;
    discount: number;
    discountType: LineItemDiscountType;
    discountAmount: number;
    taxRate: string;
    taxableAmount: number;
    description: string;
    note: string;
}

export function toLineItemDtos(rows: readonly (OpportunityLineItem | QuotationLineItem)[] | undefined): LineItemDto[] {
    return [...(rows ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((row) => ({
            id: row.id,
            productId: row.productId ?? '',
            productName: row.productName,
            quantity: decimalToNumber(row.quantity),
            rate: decimalToNumber(row.rate),
            grossAmount: decimalToNumber(row.grossAmount),
            discount: decimalToNumber(row.discount),
            discountType: toDiscountType(row.discountType),
            discountAmount: decimalToNumber(row.discountAmount),
            taxRate: row.taxRate,
            taxableAmount: decimalToNumber(row.taxableAmount),
            description: row.description ?? '',
            note: row.note ?? '',
            ...('tallySerialNo' in row ? { tallySerialNo: row.tallySerialNo ?? '' } : {}),
        }));
}

export const lineItemsInclude = { orderBy: { sortOrder: 'asc' } } as const;

/**
 * All a list row carries of its line items (CRM-159, lean list responses): each line's catalogue product, in line
 * order. The full lines come with the record (`GET /:id`) and the CSV export.
 */
export interface LineItemProductDto {
    productId: string;
    productName: string;
}

/** Loads just the columns `toLineItemProducts` reads. */
export const lineItemProductsInclude = { select: { productId: true, productName: true }, orderBy: { sortOrder: 'asc' } } as const;

export function toLineItemProducts(rows: readonly { productId: string | null; productName: string }[] | undefined): LineItemProductDto[] {
    return (rows ?? []).map((row) => ({ productId: row.productId ?? '', productName: row.productName }));
}

/**
 * The lines follow the Product Category (CRM-173, quotations CRM-253) while it is on the form: an admin may hide it in
 * the Form Builder (it is a soft field), and then nothing on the form could change it.
 */
export function followsProductCategory(config: { fields: readonly { fieldKey: string; isDeleted?: boolean; isActive: boolean; isVisibleInForm: boolean }[] }): boolean {
    const field = config.fields.find((f) => f.fieldKey === 'productCategory');
    return !field || (!field.isDeleted && field.isActive && field.isVisibleInForm);
}
