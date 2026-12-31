import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { MAX_PAGE_SIZE } from '../../utils/pagination.js';
import { clockAt, dayOfSql, labelsOf, loadConfigs, type Clock } from '../dashboards/screens/screen.context.js';
import { joinParts, presentRows, withState } from '../dashboards/screens/screen.rows.js';
import { findRows, RECORDS_PAGE } from '../dashboards/screens/screen.sets.js';
import type { RecordsDto } from '../dashboards/screens/screen.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { canDo } from '../shared/accessControl.js';
import { col } from '../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';
import { loadRecord, relatedContextOf, relatedWhere, type RelatedContext } from './related.service.js';

/**
 * The opportunities an organization has for one product (CRM-764): what a press on a product of its Products tab lists, in
 * the shape of the dashboard's records panel (`POST /api/dashboards/records`), so both show in the same drawer.
 */

export const productOpportunitiesQuerySchema = z
    .object({
        /** The catalogue product; empty for a typed one, which goes by its name alone. */
        productId: z.string().trim().max(64).default(''),
        productName: z.string().trim().max(200).default(''),
        page: z.coerce.number().int().min(1).catch(1).default(1),
        limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).catch(RECORDS_PAGE).default(RECORDS_PAGE),
    })
    .refine(({ productId, productName }) => productId || productName, { message: 'Pick a product.', path: ['productId'] });

type Product = Pick<z.infer<typeof productOpportunitiesQuerySchema>, 'productId' | 'productName'>;

/**
 * The organization's opportunities, at any stage, with a line of the product, as far as `user` may open them. A line is the
 * product's by its id or its name, as the Products tab matches them (`composeProductRow`). Pure; exported for tests.
 */
export function productOpportunitiesSql(ctx: RelatedContext, { productId, productName }: Product, user: AuthUser, clock: Clock): Prisma.Sql {
    const isProduct = Prisma.join(
        [...(productId ? [Prisma.sql`[li].[productId] = ${productId}`] : []), ...(productName ? [Prisma.sql`LTRIM(RTRIM([li].[productName])) = ${productName}`] : [])],
        ' OR ',
    );
    return Prisma.sql`
        SELECT [o].[id], [o].[createdAt] AS [at], ${dayOfSql(col('o', 'createdAt'), clock)} AS [day], [o].[grandTotal] AS [amount]
        FROM [dbo].[Opportunity] AS [o]
        WHERE [o].[isDeleted] = 0 AND ${relatedWhere('opportunities', ctx, user) ?? Prisma.sql`1 = 0`} AND ${accessScopeSql(user, 'opportunities', 'o')}
            AND EXISTS (SELECT 1 FROM [dbo].[OpportunityLineItem] AS [li] WHERE [li].[opportunityId] = [o].[id] AND (${isProduct}))`;
}

/** One page of them, the newest first. 404 for an organization the user can't open, 403 for a role that opens no opportunities. */
export async function productOpportunities(organizationId: unknown, query: unknown, user: AuthUser, now = new Date()): Promise<RecordsDto> {
    const { page, limit, ...product } = productOpportunitiesQuerySchema.parse(query ?? {});
    if (!canDo(user, 'opportunities', 'view')) throw HttpError.forbidden('Your role doesn’t open opportunities.');
    const id = z.string().trim().min(1).max(64).parse(organizationId);
    const ctx = relatedContextOf('organization', await loadRecord('organization', id, user));
    const clock = clockAt(now);
    const { count, amount, found } = await findRows(productOpportunitiesSql(ctx, product, user, clock), { days: null, where: [], page, limit }, 'newest');
    const ids = found.map((row) => row.id);
    const lineOf = [...(product.productId ? [{ productId: product.productId }] : []), ...(product.productName ? [{ productName: product.productName }] : [])];
    const [rows, details, shown, configs] = await Promise.all([
        presentRows('opportunities', ids, { user, clock, records: {} }),
        prisma.opportunity.findMany({
            where: { id: { in: ids } },
            select: { id: true, opportunityCode: true, salesStage: true, lineItems: { where: { OR: lineOf }, select: { quantity: true } } },
        }),
        shownNumberModules(),
        loadConfigs(),
    ]);
    const stageOf = labelsOf(configs, 'opportunities', 'salesStage');
    const detailsOf = new Map(details.map((deal) => [deal.id, deal]));
    const atOf = new Map(found.map((row) => [row.id, row.at]));
    return {
        asOf: now.toISOString(),
        count,
        amount,
        money: true,
        page,
        limit,
        // They are all of one organization: a row is named by its number and stage instead.
        rows: rows.map((row) => {
            const deal = detailsOf.get(row.id);
            const stage = stageOf(deal?.salesStage);
            const number = shown.has('opportunity') ? deal?.opportunityCode?.trim() : '';
            const quantity = deal?.lineItems.reduce((sum, line) => sum + Number(line.quantity), 0) ?? 0;
            const named = { ...row, title: number || stage || row.title, detail: joinParts(number ? stage : null, quantity ? `Qty ${Math.round(quantity * 100) / 100}` : null) || null };
            return withState(named, { state: null, tone: 'plain', at: atOf.get(row.id)?.toISOString() ?? null });
        }),
    };
}
