import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { accessLevel, ownersFor, type AccessAction } from '../shared/accessControl.js';
import { col, escapeLike, inJsonList, likeContains } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds } from '../shared/listQuery/listEngine.js';
import type { ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { toSubOpportunityListDto, type ParentSummaryRow, type SubOpportunityListDto } from './subOpportunity.mapper.js';
import { PARENT_SUMMARY_SELECT } from './subOpportunity.service.js';

/**
 * Sub-opportunities on the shared list engine (Jira CRM-476): what the report builder reads (its rows, conditions,
 * groupings, totals and the paths to and from opportunities). The Sub-opportunities page keeps its own simple list.
 *
 * A row spans the SubOpportunity and its parent Opportunity: access, the live flag and the owner are the parent's
 * (as `buildAccessScopeWhere` applied inside `opportunity` in the service), so the engine reads one derived table.
 * Its fields are the fixed list of form-configs/virtualForms.ts.
 */

const S = 'so';

/** One row per sub-opportunity with its parent's owner columns; deleted when it or its parent is. */
export const SUB_OPPORTUNITY_LIST_TABLE = `(SELECT
    s.id, s.subOpportunityCode, s.opportunityId, s.sequence, s.status, s.invoiceNo, s.invoiceDate, s.invoicedAt, s.invoicedBy,
    s.cancellationReason, s.cancelledAt, s.cancelledBy, s.productCategoryJson, s.lumpSumDiscount, s.totalAmount, s.totalDiscount,
    s.subtotal, s.actualBeforeTax, s.gstType, s.totalTax, s.roundOff, s.roundOffAmount, s.grandTotal,
    s.createdBy, s.updatedBy, s.createdAt, s.updatedAt,
    CAST(CASE WHEN s.isDeleted = 1 OR o.isDeleted = 1 THEN 1 ELSE 0 END AS BIT) AS isDeleted,
    o.assignedTo, o.createdBy AS oppCreatedBy, o.opportunityCode, o.opportunityName, o.organizationName,
    CAST(NULL AS NVARCHAR(MAX)) AS customDataJson
FROM [dbo].[SubOpportunity] AS s
JOIN [dbo].[Opportunity] AS o ON o.id = s.opportunityId)`;

export const SUB_OPPORTUNITY_SHAPE: ModuleTableShape = {
    alias: S,
    columns: new Set([
        'id',
        'subOpportunityCode',
        'opportunityId',
        'sequence',
        'status',
        'invoiceNo',
        'invoiceDate',
        'invoicedAt',
        'invoicedBy',
        'cancellationReason',
        'cancelledAt',
        'cancelledBy',
        'productCategoryJson',
        'lumpSumDiscount',
        'totalAmount',
        'totalDiscount',
        'subtotal',
        'actualBeforeTax',
        'gstType',
        'totalTax',
        'roundOff',
        'roundOffAmount',
        'grandTotal',
        'createdBy',
        'updatedBy',
        'createdAt',
        'updatedAt',
        'isDeleted',
        'assignedTo',
        'oppCreatedBy',
        'opportunityCode',
        'opportunityName',
        'organizationName',
        'customDataJson',
    ]),
    dayColumns: new Set(['invoiceDate']),
    bitColumns: new Set(['isDeleted', 'roundOff']),
    // No custom fields: always NULL.
    customDataColumn: 'customDataJson',
    customValueEntity: null,
};

/** The parent opportunity's access (its owner or creator) under Opportunities, never the sub-opportunity's creator. */
export function subOpportunityAccessSql(user: AuthUser, action: AccessAction = 'view'): Prisma.Sql {
    const owners = ownersFor(user, accessLevel(user, 'opportunities', action));
    if (owners === null) return Prisma.sql`1 = 1`;
    if (owners.length === 0) return Prisma.sql`1 = 0`;
    const owner = col(S, 'assignedTo');
    const creator = col(S, 'oppCreatedBy');
    if (owners.length <= 100) {
        const list = Prisma.join(owners);
        return Prisma.sql`(${owner} IN (${list}) OR ${creator} IN (${list}))`;
    }
    return Prisma.sql`(${inJsonList(owner, owners)} OR ${inJsonList(creator, owners)})`;
}

const SEARCH_COLUMNS = ['subOpportunityCode', 'invoiceNo', 'opportunityCode', 'opportunityName', 'organizationName'];

/** The search box: a number prefix (`OPP-0042-S1`), else contains on the number, Invoice No and the parent's number, name and organization. */
function searchSql(search: string): Prisma.Sql {
    if (/^OPP-\d+-S\d*$/i.test(search.trim())) return Prisma.sql`${col(S, 'subOpportunityCode')} LIKE ${`${escapeLike(search.trim())}%`}`;
    const like = likeContains(search);
    return Prisma.sql`(${Prisma.join(
        SEARCH_COLUMNS.map((c) => Prisma.sql`${col(S, c)} LIKE ${like}`),
        ' OR ',
    )})`;
}

/** List rows for `ids`, in that order (live ones whose parent is live). */
export function subOpportunityRowsByIds(ids: string[]): Promise<SubOpportunityListDto[]> {
    return loadRowsByIds(
        ids,
        (chunk) =>
            prisma.subOpportunity.findMany({
                where: { id: { in: chunk }, isDeleted: false, opportunity: { isDeleted: false } },
                include: { opportunity: { select: PARENT_SUMMARY_SELECT } },
            }),
        (row) => toSubOpportunityListDto(row, row.opportunity as ParentSummaryRow),
    );
}

export const subOpportunityListQueries = createListQueries<SubOpportunityListDto>({
    formModule: 'sub-opportunities',
    permissionModule: 'opportunities',
    table: SUB_OPPORTUNITY_LIST_TABLE,
    shape: SUB_OPPORTUNITY_SHAPE,
    pills: [],
    defaultGroupBy: 'status',
    defaultSort: 'createdAt',
    searchSql: (search) => searchSql(search),
    accessSql: subOpportunityAccessSql,
    rowsByIds: (ids) => subOpportunityRowsByIds(ids),
});
