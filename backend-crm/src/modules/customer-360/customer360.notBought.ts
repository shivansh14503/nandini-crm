import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { parseStringArray } from '../../utils/mappers.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { labelsOf, optionsOf, type Configs } from '../dashboards/screens/screen.context.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { ACTIVE_PRODUCT_STATUS } from '../products/product.validator.js';
import { loadQuoteStageConfig } from '../quotations/quotation.stageRules.js';
import { canAccessRecord } from '../shared/accessControl.js';
import { safeJson } from '../shared/listQuery/criteriaSql.js';
import { openQuotations } from './customer360.pending.js';
import { ofCustomer, opens, type Customer } from './customer360.scope.js';
import type { NotBought360 } from './customer360.types.js';

/**
 * What similar customers bought and this one didn't. A purchase is a Product Category, as TallyPrime Silver isn't missing for who
 * has TallyPrime Gold: one a deal was won for, or whose product they have a contract for (by its Contract Title, or by name).
 * It is counted over all records; the viewer is told how many customers there are, never which.
 */

/** Fewer similar customers than this say nothing: then it is all customers. */
const LEAST_SIMILAR = 5;
/** What a single customer bought is no hint. */
const LEAST_BUYERS = 2;
const MARKET_MS = 5 * 60_000;

const key = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

/** `[organizationId]`, `[category]`: who bought what, of one customer or of all. A pair may come twice. */
function purchases(only?: string): Prisma.Sql {
    const whose = only === undefined ? Prisma.sql`IS NOT NULL` : Prisma.sql`= ${only}`;
    return Prisma.sql`
        SELECT [o].[organizationId], LTRIM(RTRIM([j].[value])) COLLATE DATABASE_DEFAULT AS [category]
        FROM [dbo].[Opportunity] AS [o] CROSS APPLY OPENJSON(${safeJson(Prisma.raw('[o].[productCategoryJson]'))}) AS [j]
        WHERE [o].[isDeleted] = 0 AND [o].[salesStage] = ${CLOSED_WON_STAGE} AND [o].[organizationId] ${whose}
        UNION ALL
        SELECT [c].[organizationId], [p].[productCategory]
        FROM [dbo].[Contract] AS [c] JOIN [dbo].[Product] AS [p] ON [c].[contractTitle] IN ([p].[contractTitle], [p].[productName], [p].[productCategory]) AND [p].[isDeleted] = 0 AND [p].[productCategory] IS NOT NULL
        WHERE [c].[isDeleted] = 0 AND [c].[organizationId] ${whose}`;
}

/** A group of customers: how many of them bought anything, and how many bought from each category. */
export interface Buyers {
    customers: number;
    of: ReadonlyMap<string, number>;
}

export interface Market {
    all: Buyers;
    /** By Nature of Business. */
    natures: ReadonlyMap<string, Buyers>;
    /** The categories with a product that is still sold. */
    sold: ReadonlySet<string>;
}

interface MarketRow {
    nature: string | null;
    category: string | null;
    /** The row is of all customers, or of all categories. */
    anyNature: number;
    anyCategory: number;
    customers: number;
}

/** The rows of the database as groups (pure). Customers without a Nature of Business are in `all` only. */
export function marketOf(rows: readonly MarketRow[], sold: readonly (string | null)[]): Market {
    const buyers = (its: readonly MarketRow[]): Buyers => ({
        customers: its.find(({ anyCategory }) => anyCategory)?.customers ?? 0,
        of: new Map(its.filter(({ anyCategory }) => !anyCategory).map(({ category, customers }) => [key(category), customers])),
    });
    const natures = Map.groupBy(
        rows.filter(({ nature }) => nature),
        ({ nature }) => key(nature),
    );
    return { all: buyers(rows.filter(({ anyNature }) => anyNature)), natures: new Map([...natures].map(([nature, its]) => [nature, buyers(its)])), sold: new Set(sold.map(key)) };
}

/** Everybody's purchases, the same for every customer and viewer. */
const market = sharedRead<Market>(MARKET_MS);
async function readMarket(): Promise<Market> {
    const [rows, sold] = await Promise.all([
        prisma.$queryRaw<MarketRow[]>(Prisma.sql`
            SELECT [b].[nature], [b].[category], GROUPING([b].[nature]) AS [anyNature], GROUPING([b].[category]) AS [anyCategory], COUNT(DISTINCT [b].[organizationId]) AS [customers]
            FROM (
                SELECT [a].[organizationId], [a].[category], NULLIF(LTRIM(RTRIM([g].[natureOfBusiness])), '') AS [nature]
                FROM (${purchases()}) AS [a] JOIN [dbo].[Organization] AS [g] ON [g].[id] = [a].[organizationId] AND [g].[isDeleted] = 0
                WHERE [a].[category] <> ''
            ) AS [b]
            GROUP BY GROUPING SETS (([b].[nature], [b].[category]), ([b].[nature]), ([b].[category]), ())`),
        prisma.product.findMany({ where: { isDeleted: false, status: ACTIVE_PRODUCT_STATUS, productCategory: { not: null } }, select: { productCategory: true }, distinct: ['productCategory'] }),
    ]);
    return marketOf(
        rows,
        sold.map(({ productCategory }) => productCategory),
    );
}

type Offered = NotBought360['products'][number]['offered'];

export interface NotBoughtRead {
    /** The customer's Nature of Business. */
    nature: string | null;
    bought: ReadonlySet<string>;
    /** What is on an open quotation or deal, by category. */
    offered: ReadonlyMap<string, Offered>;
    /** The Product Categories there are to pick. */
    categories: readonly { value: string; label: string }[];
}

/** What to offer the customer (pure); null when nothing can be said. */
export function notBoughtOf({ nature, bought, offered, categories }: NotBoughtRead, { all, natures, sold }: Market): NotBought360 | null {
    // They are one of the buyers themselves, though not of what they didn't buy.
    const others = ({ customers }: Buyers) => customers - Number(bought.size > 0);
    const alike = natures.get(key(nature));
    const similar = alike !== undefined && others(alike) >= LEAST_SIMILAR;
    const group = similar ? alike : all;
    if (others(group) < LEAST_SIMILAR) return null;
    const products = categories
        .filter(({ value }) => !bought.has(key(value)) && sold.has(key(value)))
        .map(({ value, label }) => ({ category: value, label, customers: group.of.get(key(value)) ?? 0, offered: offered.get(key(value)) ?? null }))
        .filter(({ customers }) => customers >= LEAST_BUYERS)
        .sort((a, b) => b.customers - a.customers || a.label.localeCompare(b.label));
    return products.length ? { nature: similar ? nature : null, customers: others(group), products } : null;
}

/** What the customer has on an open quotation or deal, whoever may open it: nobody should offer it again. The latest of each. */
async function offeredTo(customer: Customer): Promise<Map<string, Offered>> {
    const { user, clock } = customer;
    const select = { id: true, productCategoryJson: true, assignedTo: true, createdBy: true } as const;
    const config = await loadQuoteStageConfig(prisma);
    const [quotations, deals] = await Promise.all([
        prisma.quotation.findMany({ where: { AND: [ofCustomer(customer), openQuotations(config, clock.day)] }, select, orderBy: { createdAt: 'asc' } }),
        prisma.opportunity.findMany({ where: { ...ofCustomer(customer), salesStage: { notIn: [...CLOSED_SALES_STAGES] } }, select, orderBy: { createdAt: 'asc' } }),
    ]);
    const on = (as: 'quotation' | 'deal', module: 'quotations' | 'opportunities', rows: typeof deals) =>
        rows.flatMap((row) => parseStringArray(row.productCategoryJson).map((category) => [key(category), { as, record: canAccessRecord(user, row, module) ? { module, id: row.id } : null }] as const));
    return new Map([...on('deal', 'opportunities', deals), ...on('quotation', 'quotations', quotations)]);
}

/** For who opens deals: it is what the next one could be about. */
export async function loadNotBought(customer: Customer, configs: Configs): Promise<NotBought360 | null> {
    if (!opens(customer, 'opportunities')) return null;
    const [everybody, own, offered] = await Promise.all([market('', readMarket), prisma.$queryRaw<{ category: string }[]>(Prisma.sql`SELECT DISTINCT [b].[category] FROM (${purchases(customer.id)}) AS [b] WHERE [b].[category] <> ''`), offeredTo(customer)]);
    const { natureOfBusiness } = customer;
    const found = notBoughtOf({ nature: natureOfBusiness, bought: new Set(own.map(({ category }) => key(category))), offered, categories: optionsOf(configs, 'opportunities', 'productCategory') }, everybody);
    return found && { ...found, nature: found.nature && labelsOf(configs, 'organizations', 'natureOfBusiness')(found.nature) };
}
