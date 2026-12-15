import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { col, escapeLike, likeContains, numberOf, optionsField, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, labelRankSql, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { accessScopeSql, fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { toProductDto, type ProductDto } from './product.mapper.js';
import { loadProductUsage, usageOf } from './product.usage.js';

/**
 * Server-side Products list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the table,
 * its quick view pills (one per Status option, one per active Product Type option, Recently Added), the Usage
 * column filter and the search box. The semantics mirror what ProductsMasterView used to compute in the browser.
 *
 * Products have no row-level access (no owner column): every user with Products › View sees every product. Only
 * the Usage values depend on the viewer: they count the opportunities the viewer may see.
 */

const P = 'p';

const PRODUCT_SHAPE: ModuleTableShape = {
    alias: P,
    columns: new Set(Object.values(Prisma.ProductScalarFieldEnum)),
    dayColumns: new Set(),
    bitColumns: new Set(['isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Product',
};

// ── Pills ────────────────────────────────────────────────────────────────────

/** Dropdown categories the dynamic pills follow (Admin › Dropdown Manager). */
export const PRODUCT_TYPE_CATEGORY = 'product_type';
export const PRODUCT_STATUS_CATEGORY = 'product_status';
export const PRODUCT_TYPE_PILL_PREFIX = 'type:';
export const PRODUCT_STATUS_PILL_PREFIX = 'status:';
/** The fixed view (the dropdown pills come and go with the options). */
export const RECENTLY_ADDED_PILL = 'recently_added';
/** Recently Added: created in the last 7 × 24 hours (rolling, as the browser counted it). */
export const RECENTLY_ADDED_DAYS = 7;

type ProductParts = ListParts<{ showNumber: boolean }>;

/** Active option values of a dropdown category, in admin order (as `useDropdownPillOptions` lists them). */
export function activeOptionValues(configs: Pick<FormConfigsPayload, 'categories'>, categoryKey: string): string[] {
    const category = configs.categories.find((c) => c.key === categoryKey);
    if (!category) return [];
    return [...category.options]
        .filter((o) => o.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((o) => o.value);
}

/** Every pill key of the list right now: one per Status option, one per active Product Type option, Recently Added. */
export function productPills(configs: Pick<FormConfigsPayload, 'categories'>): string[] {
    return [
        ...activeOptionValues(configs, PRODUCT_STATUS_CATEGORY).map((v) => `${PRODUCT_STATUS_PILL_PREFIX}${v}`),
        ...activeOptionValues(configs, PRODUCT_TYPE_CATEGORY).map((v) => `${PRODUCT_TYPE_PILL_PREFIX}${v}`),
        RECENTLY_ADDED_PILL,
    ];
}

/** Start of the Recently Added window for a given instant. */
export const recentlyAddedCutoff = (now: number = Date.now()) => new Date(now - RECENTLY_ADDED_DAYS * 86_400_000);

function pillSql(pill: string): Prisma.Sql | null {
    if (pill === RECENTLY_ADDED_PILL) return Prisma.sql`${col(P, 'createdAt')} >= ${recentlyAddedCutoff()}`;
    // Equality under the column's (case-insensitive) collation, like `sameOption`. Status is NOT NULL ('Active').
    if (pill.startsWith(PRODUCT_STATUS_PILL_PREFIX)) return Prisma.sql`${col(P, 'status')} = ${pill.slice(PRODUCT_STATUS_PILL_PREFIX.length)}`;
    if (pill.startsWith(PRODUCT_TYPE_PILL_PREFIX)) return Prisma.sql`${col(P, 'type')} = ${pill.slice(PRODUCT_TYPE_PILL_PREFIX.length)}`;
    return null;
}

// ── Usage (the Usage column's Used / Unused filter) ─────────────────────────

/**
 * 'Used' when a live opportunity the viewer may see has a line item with the product, else 'Unused' (mirrors
 * `loadProductUsage` / `usageStatusOf`).
 */
export function productUsageStatusExpr(user: AuthUser): Prisma.Sql {
    return Prisma.sql`(CASE WHEN EXISTS (SELECT 1 FROM [dbo].[OpportunityLineItem] AS [li] JOIN [dbo].[Opportunity] AS [o] ON [o].[id] = [li].[opportunityId] WHERE [li].[productId] = ${col(P, 'id')} AND [o].[isDeleted] = 0 AND ${accessScopeSql(user, 'opportunities', 'o')}) THEN 'Used' ELSE 'Unused' END)`;
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * The search box: a product code (`PRD-0012`) matches codes starting with it; anything else is contains on the
 * name, category, manufacturer, HSN code, and the product number while numbers are shown.
 */
function searchSql(search: string, parts: ProductParts): Prisma.Sql | null {
    // The number fast path only while numbers are shown (the browser searched the number only then).
    const code = parts.extra.showNumber ? codeSearchPrefix(search, 'PRD') : null;
    if (code) return Prisma.sql`${col(P, 'productCode')} LIKE ${`${escapeLike(code)}%`}`;
    const like = likeContains(search);
    const columns = ['productName', 'productCategory', 'manufacturer', 'hsnCode'];
    if (parts.extra.showNumber) columns.push('productCode');
    return Prisma.sql`(${Prisma.join(
        columns.map((c) => Prisma.sql`${col(P, c)} LIKE ${like}`),
        ' OR ',
    )})`;
}

// ── Sort ─────────────────────────────────────────────────────────────────────

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** Custom number / amount fields sort by their value, not their text (built-in Decimal columns already do). */
function sortExprFor(sortBy: string, parts: ProductParts): Prisma.Sql | null {
    const field = (parts.configs.fieldsByModule.products ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
    if (!field || field.isSystem || !NUMBER_TYPES.has(field.fieldType)) return null;
    const scalar = fieldScalar(PRODUCT_SHAPE, field);
    return scalar ? numberOf(scalar) : null;
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** List rows (as GET /api/products returns them): the DTO plus the viewer's usage counts. */
export async function productRowsByIds(ids: string[], user: AuthUser): Promise<ProductDto[]> {
    const [rows, usage] = await Promise.all([
        loadRowsByIds(ids, (chunk) => prisma.product.findMany({ where: { id: { in: chunk }, isDeleted: false } }), toProductDto),
        loadProductUsage(ids, user),
    ]);
    return rows.map((row) => ({ ...row, usage: usageOf(usage, row.id) }));
}

export const productListQueries = createListQueries<ProductDto, { showNumber: boolean }>({
    formModule: 'products',
    permissionModule: 'products',
    table: '[dbo].[Product]',
    shape: PRODUCT_SHAPE,
    pills: (parts) => productPills(parts.configs),
    pillSql,
    // No built-in cards: the cards only exist once an admin saves a scorecard (by its dropdown field).
    defaultGroupBy: 'status',
    defaultSort: 'productName',
    sortExprFor,
    searchSql,
    // A record picker's search: the label that is or starts with the text first (CRM-496).
    searchRankSql: (search) => labelRankSql(col(P, 'productName'), search),
    loadExtra: async () => ({ showNumber: (await shownNumberModules()).has('product') }),
    extendFields: (fields, parts) => {
        // The Usage column's filter (Used / Unused over the opportunities the viewer may see).
        fields.set('usage', optionsField('usage', { scalar: productUsageStatusExpr(parts.user) }));
        // The Product No. column's filter (documentNumberColumn: text on the number).
        if (!fields.has('productCode')) fields.set('productCode', textField('productCode', { scalar: col(P, 'productCode') }));
    },
    // No owner column: every product is visible to anyone with Products › View.
    accessSql: () => Prisma.sql`1 = 1`,
    rowsByIds: productRowsByIds,
    // A line item's typed product name: the catalog product of that exact name (any status; the caller narrows).
    resolver: {
        candidateSql: (value) => Prisma.sql`${col(P, 'productName')} = ${value}`,
        labelOf: (row) => row.productName,
    },
});
