import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { anyValue, booleanField, col, escapeLike, inJsonList, likeContains, numberField, optionsField, textField } from '../shared/listQuery/criteriaSql.js';
import type { AccessAction } from '../shared/accessControl.js';
import { createListQueries, labelRankSql, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { accessScopeSql, optionValuesByLabel, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix, phoneSearch } from '../shared/searchTerms.js';
import { clipLabel } from '../shared/opportunityLabel.js';
import { FIELD_MAX_LENGTH } from '../../config/fieldLimits.js';
import { CLOSED_STAGES } from './opportunity.followUp.js';
import { quoteSentSql } from '../quotations/quotation.stageRules.js';
import { toOpportunityDto, toOpportunityListDto, type OpportunityDto, type OpportunityListDto } from './opportunity.mapper.js';
import { opportunityInclude, opportunityListInclude } from './opportunity.service.js';

/**
 * Server-side Opportunities list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the
 * module's table, quick view pills and search box. The stage cards are the module's default scorecard, so the cards
 * count by `salesStage` through the engine's scorecard cards (no built-in buckets). The semantics mirror what
 * OpportunitiesMasterView used to compute in the browser.
 */

const O = 'o';

/** The Documentation section's document (1:1 child row, no soft delete): one of its columns as a scalar. */
const documentColumn = (column: 'documentNo' | 'documentDate') =>
    Prisma.sql`(SELECT TOP 1 ${col('d', column)} FROM [dbo].[Document] AS [d] WHERE [d].[opportunityId] = ${col(O, 'id')})`;

export const OPPORTUNITY_SHAPE: ModuleTableShape = {
    alias: O,
    columns: new Set(Object.values(Prisma.OpportunityScalarFieldEnum)),
    dayColumns: new Set(['nextFollowupDate', 'invoiceDate', 'documentDate']),
    bitColumns: new Set(['roundOff', 'isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Opportunity',
    specialSource: (key) => {
        if (key === 'productCategory') return { jsonArray: col(O, 'productCategoryJson') };
        if (key === 'documentNo' || key === 'documentDate') return { scalar: documentColumn(key) };
        return undefined;
    },
};

/** Filter key: the opportunity's contact person is exactly one of the values (`in`). */
export const OPPORTUNITY_CONTACT_FILTER = 'opportunityContact';

// ── Pills ────────────────────────────────────────────────────────────────────

/** Quick view pills of the Opportunities list (`'all'` = none). */
export const OPPORTUNITY_PILLS = ['open', 'followup_today', 'high_value', 'my_deals'] as const;
/** The High Value pill's threshold on the Grand Total (₹1L). */
export const HIGH_VALUE_MIN_GRAND_TOTAL = 100_000;

interface OpportunityExtra {
    /** Whether the app shows opportunity numbers (Document Series): the search box matches them only then. */
    showNumber: boolean;
}
type OpportunityParts = ListParts<OpportunityExtra>;

/** Closed Won / Closed Lost: system Sales Stage options (an admin can't remove them). */
const closedStages = () => Prisma.join([...CLOSED_STAGES]);

function pillSql(pill: string, user: AuthUser, parts: OpportunityParts): Prisma.Sql | null {
    switch (pill) {
        case 'open':
            return Prisma.sql`${col(O, 'salesStage')} NOT IN (${closedStages()})`;
        case 'followup_today':
            return Prisma.sql`${col(O, 'nextFollowupDate')} = CAST(${parts.ctx.today} AS DATE)`;
        case 'high_value':
            return Prisma.sql`${col(O, 'grandTotal')} >= ${HIGH_VALUE_MIN_GRAND_TOTAL}`;
        case 'my_deals':
            // Comma-separated assignees: the user is one of them (the list used `includes`).
            return Prisma.sql`${col(O, 'assignedTo')} LIKE ${likeContains(user.username)}`;
        default:
            return null;
    }
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * The search box: an opportunity number (`OPP-0042`, only while numbers are shown), else contains on the deal and
 * organization names, contact, contact number / email, sales stage, type, Lead Source (its label too), assignee,
 * product categories and (while shown) the number. A phone-like search also matches the stored forms of the number.
 */
export function searchSql(search: string, parts: Pick<OpportunityParts, 'configs' | 'extra'>): Prisma.Sql | null {
    const { showNumber } = parts.extra;
    const code = showNumber ? codeSearchPrefix(search, 'OPP') : null;
    if (code) return Prisma.sql`${col(O, 'opportunityCode')} LIKE ${`${escapeLike(code)}%`}`;

    const like = likeContains(search);
    const contains: Prisma.Sql[] = [];
    const phone = phoneSearch(search);
    if (phone?.kind === 'exact') contains.push(Prisma.sql`${col(O, 'contactNumber')} IN (${Prisma.join(phone.variants)})`);
    else if (phone) contains.push(Prisma.sql`${col(O, 'contactNumber')} LIKE ${likeContains(phone.digits)}`);

    const columns = ['opportunityName', 'organizationName', 'contact', 'contactNumber', 'contactEmail', 'salesStage', 'type', 'assignedTo', 'leadSource'];
    if (showNumber) columns.push('opportunityCode');
    contains.push(...columns.map((c) => Prisma.sql`${col(O, c)} LIKE ${like}`));
    // Product categories element by element (a LIKE on the JSON text would also match its quotes and commas).
    contains.push(anyValue({ jsonArray: col(O, 'productCategoryJson') }, (value) => Prisma.sql`${value} LIKE ${like}`));
    // Lead Source shows its label: match the options whose label contains the text.
    const sources = optionValuesByLabel(parts, 'opportunities', 'leadSource', search);
    if (sources.length) contains.push(inJsonList(col(O, 'leadSource'), sources));
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

// ── Derived columns (quotations, line items) ─────────────────────────────────

/**
 * The deal's live quotations the user may see (the browser worked these out from the quotations it could load), as
 * `EXISTS`, optionally narrowed to quotations that moved past Draft (Quote Sent).
 */
function quoteExistsSql(user: AuthUser, sentOnly: boolean): Prisma.Sql {
    const sent = sentOnly ? Prisma.sql` AND ${quoteSentSql(Prisma.raw('[q].[quoteStage]'))}` : Prisma.empty;
    return Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[Quotation] AS [q] WHERE [q].[opportunityId] = ${col(O, 'id')} AND [q].[isDeleted] = 0 AND ${accessScopeSql(user, 'quotations', 'q')}${sent})`;
}

/** Won (Closed Won) / Lost (Closed Lost) / Open (any other stage), as `outcomeOfStage` in the frontend. */
const outcomeSql = () => {
    const stage = Prisma.sql`LTRIM(RTRIM(${col(O, 'salesStage')}))`;
    return Prisma.sql`(CASE WHEN ${stage} = 'Closed Won' THEN 'Won' WHEN ${stage} = 'Closed Lost' THEN 'Lost' ELSE 'Open' END)`;
};

/** The derived Quote Created / Quote Sent flags (the columns, their filters and the CSV). */
type QuoteFlags = { quoteCreated: boolean; quoteSent: boolean };
/** List row (CRM-159, lean): the record without its line items (each line's product only), plus the quote flags. */
export type OpportunityListRow = OpportunityListDto & QuoteFlags;
/** Full row (CSV export, search hits, the related endpoint): the full record (line items included) plus the quote flags. */
export type OpportunityFullRow = OpportunityDto & QuoteFlags;

/**
 * Quote Created / Quote Sent of each id, over the live quotations `user` may see.
 *
 * `quoteSentSql` holds a subquery (the Draft option by its rule, CRM-239), and SQL Server refuses a subquery inside an
 * aggregate (error 130, "Cannot perform an aggregate function on an expression containing an aggregate or a
 * subquery"), so each quotation's flag is worked out in a derived table first and MAX runs over that column (CRM-251).
 */
export function quoteFlagsSql(ids: string[], user: AuthUser): Prisma.Sql {
    return Prisma.sql`
        SELECT [f].[opportunityId] AS [opportunityId], MAX([f].[sent]) AS [sent]
        FROM (
            SELECT [q].[opportunityId] AS [opportunityId], CASE WHEN ${quoteSentSql(Prisma.raw('[q].[quoteStage]'))} THEN 1 ELSE 0 END AS [sent]
            FROM [dbo].[Quotation] AS [q]
            WHERE [q].[isDeleted] = 0 AND ${inJsonList(Prisma.raw('[q].[opportunityId]'), ids)} AND ${accessScopeSql(user, 'quotations', 'q')}
        ) AS [f]
        GROUP BY [f].[opportunityId]`;
}

/** Quote Created / Quote Sent of each id, over the live quotations `user` may see. */
export async function quoteFlagsByOpportunity(ids: string[], user: AuthUser): Promise<Map<string, { created: boolean; sent: boolean }>> {
    const out = new Map<string, { created: boolean; sent: boolean }>();
    if (ids.length === 0) return out;
    const rows = await prisma.$queryRaw<{ opportunityId: string; sent: number }[]>(quoteFlagsSql(ids, user));
    for (const r of rows) out.set(r.opportunityId, { created: true, sent: Number(r.sent) === 1 });
    return out;
}

/** `rows` with each one's Quote Created / Quote Sent flags. */
async function withQuoteFlags<Dto extends { id: string }>(ids: string[], user: AuthUser, load: Promise<Dto[]>): Promise<(Dto & QuoteFlags)[]> {
    const [rows, flags] = await Promise.all([load, quoteFlagsByOpportunity(ids, user)]);
    return rows.map((dto) => {
        const f = flags.get(dto.id);
        return { ...dto, quoteCreated: f?.created ?? false, quoteSent: f?.sent ?? false };
    });
}

// ── Label (the pickers' text, frontend `opportunityLabel`) ──────────────────

/** How pickers show an opportunity: its name, else its product categories, else its organization (clipped to 200). */
export const opportunityDtoLabel = (o: Pick<OpportunityDto, 'opportunityName' | 'productCategory' | 'organizationName'>): string =>
    clipLabel(o.opportunityName || (o.productCategory ?? []).join(', ') || o.organizationName, FIELD_MAX_LENGTH.title);

/**
 * Opportunities that may carry the label `value` (a superset; `opportunityDtoLabel` confirms): the name, or for a
 * nameless one the organization or a product category list that holds the label's first category.
 */
export function opportunityLabelCandidateSql(value: string): Prisma.Sql {
    const firstCategory = value.split(', ')[0].replace(/…$/, '').trim();
    const nameless = Prisma.sql`NULLIF(LTRIM(RTRIM(ISNULL(${col(O, 'opportunityName')}, ''))), '') IS NULL`;
    const categories = firstCategory ? Prisma.sql` OR ${col(O, 'productCategoryJson')} LIKE ${likeContains(firstCategory)}` : Prisma.empty;
    return Prisma.sql`(${col(O, 'opportunityName')} = ${value} OR (${nameless} AND (${col(O, 'organizationName')} = ${value}${categories})))`;
}

/**
 * List rows for `ids` (in that order) with the quote flags: lean (CRM-159), each line's product only, no full line
 * items (the drawer loads the record by id). No access filter (the callers scope the ids).
 */
export function opportunityRowsByIds(ids: string[], user: AuthUser): Promise<OpportunityListRow[]> {
    const live = (chunk: string[]) => prisma.opportunity.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: opportunityListInclude });
    return withQuoteFlags(ids, user, loadRowsByIds(ids, live, toOpportunityListDto));
}

/**
 * Full rows for `ids` (line items included) with the quote flags: the CSV export, global search hits and the
 * related records endpoint's record (its Products tab reads the lines). No access filter (the callers scope the ids).
 */
export function opportunityFullRowsByIds(ids: string[], user: AuthUser): Promise<OpportunityFullRow[]> {
    const live = (chunk: string[]) => prisma.opportunity.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: opportunityInclude });
    return withQuoteFlags(ids, user, loadRowsByIds(ids, live, toOpportunityDto));
}

/** Card totals the form doesn't know: Commission Amount counts only while Commission is Yes (the other built-ins are columns). */
function amountExprFor(key: string): Prisma.Sql | null {
    if (key === 'builtin.commissionAmount') {
        return Prisma.sql`(CASE WHEN ${col(O, 'commission')} = 'Yes' THEN ISNULL(${col(O, 'commissionAmount')}, 0) ELSE 0 END)`;
    }
    return null;
}

const engine = createListQueries<OpportunityListRow, OpportunityExtra, OpportunityFullRow>({
    formModule: 'opportunities',
    permissionModule: 'opportunities',
    table: '[dbo].[Opportunity]',
    shape: OPPORTUNITY_SHAPE,
    pills: OPPORTUNITY_PILLS,
    pillSql,
    defaultGroupBy: 'salesStage',
    defaultSort: 'createdAt',
    searchSql: (search, parts) => searchSql(search, parts),
    // A record picker's search: the label that is or starts with the text first (CRM-496).
    searchRankSql: (search) => labelRankSql(col(O, 'opportunityName'), search),
    loadExtra: async () => ({ showNumber: (await shownNumberModules()).has('opportunity') }),
    amountExprFor,
    extendFields: (fields, parts) => {
        // Won / Lost / Open (filterFields.ts pseudo field; also what a product's usage counts link to).
        fields.set('outcome', optionsField('outcome', { scalar: outcomeSql() }));
        // The table's column filters (opportunityColumns.tsx).
        fields.set(
            'products',
            optionsField('products', {
                exists: (predicate) =>
                    Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[OpportunityLineItem] AS [li] WHERE [li].[opportunityId] = ${col(O, 'id')} AND ${predicate(Prisma.raw('[li].[productId]'))})`,
            }),
        );
        fields.set('quoteCreated', booleanField('quoteCreated', quoteExistsSql(parts.user, false)));
        fields.set('quoteSent', booleanField('quoteSent', quoteExistsSql(parts.user, true)));
        // The `subtotal` column shows Actual (Before Tax), not the Total Taxable Amount column of that name.
        fields.set('subtotal', numberField('subtotal', col(O, 'actualBeforeTax')));
        // The Opp Number column's filter (documentNumberColumn: text on the number).
        // An Opportunity Search popup tied to a form's contact person (CRM-563): that contact's opportunities only, by
        // exact (trimmed, case-insensitive) name, unlike a Contact filter, which matches contains.
        fields.set(OPPORTUNITY_CONTACT_FILTER, optionsField(OPPORTUNITY_CONTACT_FILTER, { scalar: col(O, 'contact') }));
        if (!fields.has('opportunityCode')) fields.set('opportunityCode', textField('opportunityCode', { scalar: col(O, 'opportunityCode') }));
    },
    rowsByIds: opportunityRowsByIds,
    fullRowsByIds: opportunityFullRowsByIds,
    resolver: {
        candidateSql: opportunityLabelCandidateSql,
        labelOf: opportunityDtoLabel,
    },
});

/** The list's `subtotal` column (and its sort key) is Actual (Before Tax): sort by that column. */
function withSortKey(body: unknown): unknown {
    if (body && typeof body === 'object' && (body as { sortBy?: unknown }).sortBy === 'subtotal') {
        return { ...(body as Record<string, unknown>), sortBy: 'actualBeforeTax' };
    }
    return body;
}

export const opportunityListQueries = {
    ...engine,
    // `action` passes through: a record picker's `/lookup` reads at the scope records open at (CRM-494).
    query: (body: unknown, user: AuthUser, action?: AccessAction) => engine.query(withSortKey(body), user, action),
    exportRows: (body: unknown, user: AuthUser) => engine.exportRows(withSortKey(body), user),
    ids: (body: unknown, user: AuthUser) => engine.ids(withSortKey(body), user),
};
