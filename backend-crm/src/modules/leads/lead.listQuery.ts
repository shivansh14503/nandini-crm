import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { andAll, booleanField, col, compileCriteria, escapeLike, inJsonList, likeContains, numberOf, optionsField, textField, type SqlFilterField } from '../shared/listQuery/criteriaSql.js';
import {
    accessScopeSql,
    fieldScalar,
    listCardSchema,
    listQueryBaseSchema,
    loadListQueryContext,
    MAX_EXPORT_ROWS,
    moduleFilterFields,
    orderBySql,
    type ListQueryContext,
    type ModuleTableShape,
} from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix, phoneSearch } from '../shared/searchTerms.js';
import { loadRatingConfig } from './lead.followUp.js';
import { toLeadDto, type LeadDto } from './lead.mapper.js';
import { leadInclude } from './lead.service.js';
import { CONVERTED_STATUS } from './lead.validator.js';

/**
 * Server-side Leads list (performance point 1, CRM-152): the list screen sends its Filter dialog criteria, quick
 * view pill, selected summary card, search, sort and page, and gets one page back, so it never downloads the whole
 * table. `/summary` returns the pill and card counts, `/export` every matching row (or the selected ones) for the
 * CSV. The semantics mirror what LeadsMasterView used to compute in the browser.
 *
 *   POST /api/leads/query    ListBody      → { data, total, page, limit }
 *   POST /api/leads/summary  SummaryBody   → LeadListSummary
 *   POST /api/leads/export   ExportBody    → { data, total, truncated }
 */

const L = 'l';
const FROM = Prisma.sql`[dbo].[Lead] AS [l]`;

const LEAD_SHAPE: ModuleTableShape = {
    alias: L,
    columns: new Set(Object.values(Prisma.LeadScalarFieldEnum)),
    dayColumns: new Set(['nextFollowupDate', 'ratingAgeingFrom']),
    bitColumns: new Set(['copyAddressFromLeft', 'isDeleted']),
    customDataColumn: 'customDataJson',
    specialSource: (key) => {
        if (key === 'productCategory') return { jsonArray: col(L, 'productCategoryJson') };
        if (key === 'emailAddress') {
            return {
                exists: (predicate) =>
                    Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[EntityEmail] AS [e] WHERE [e].[leadId] = ${col(L, 'id')} AND ${predicate(Prisma.raw('[e].[email]'))})`,
            };
        }
        return undefined;
    },
};

// ── Request bodies ───────────────────────────────────────────────────────────

/** Quick view pills of the Leads list (`'all'` = none). */
export const LEAD_PILLS = ['all', 'hot', 'followup_today', 'overdue', 'my_leads'] as const;
export type LeadPill = (typeof LEAD_PILLS)[number];
/** Built-in status cards (until an admin saves a scorecard). Mirrors `getLeadStatusBucket` in the frontend. */
export const LEAD_STATUS_BUCKETS = ['all', 'new', 'in_process', 'converted', 'lost'] as const;

const viewSchema = z.object({
    pill: z.enum(LEAD_PILLS).catch('all').default('all'),
    /** Built-in status card. Ignored when `card` is given. */
    statusBucket: z.enum(LEAD_STATUS_BUCKETS).catch('all').default('all'),
    /** A scorecard card: records whose field holds this value. */
    card: listCardSchema.nullish(),
});

export const leadListBodySchema = listQueryBaseSchema.merge(viewSchema);
export const leadExportBodySchema = leadListBodySchema.extend({
    /** Export only these records (the selection), in the list's order. */
    ids: z.array(z.string().min(1).max(64)).max(MAX_EXPORT_ROWS).optional(),
});
export const leadSummaryBodySchema = listQueryBaseSchema.pick({ criteria: true }).extend({
    pill: z.enum(LEAD_PILLS).catch('all').default('all'),
    /** Field the cards count by (`status` for the built-in cards, else the scorecard's dropdown field). */
    groupBy: z.string().min(1).max(100).default('status'),
    /** Amount / number field the cards total (scorecard currency field). */
    sumBy: z.string().min(1).max(100).nullish(),
});

export interface LeadListSummary {
    /** The field the groups are by (echoed, so the screen never reads one grouping as another). */
    groupBy: string;
    /** Records left by the Filter dialog (what the pills count). */
    total: number;
    pills: Record<Exclude<LeadPill, 'all'>, number>;
    /** Records in the active pill, by their `groupBy` value ('' = empty), with the `sumBy` total. */
    groups: { value: string; count: number; amount: number }[];
    /** Records in the active pill (what the "All" card counts). */
    groupTotal: number;
    groupTotalAmount: number;
}

// ── Predicates ───────────────────────────────────────────────────────────────

interface LeadQueryParts {
    configs: FormConfigsPayload;
    ctx: ListQueryContext;
    fields: Map<string, SqlFilterField>;
    closingStatuses: Set<string>;
}

async function loadParts(): Promise<LeadQueryParts> {
    const [configs, ctx, rating] = await Promise.all([formConfigService.getAllConfigs(true), loadListQueryContext(), loadRatingConfig(prisma)]);
    const fields = moduleFilterFields('leads', LEAD_SHAPE, configs, ctx);
    // Leads extras (filterFields.ts pseudoFields / the Rating column's filter spec).
    fields.set('converted', booleanField('converted', Prisma.sql`${col(L, 'status')} = ${CONVERTED_STATUS}`));
    if (!fields.has('rating')) fields.set('rating', optionsField('rating', { scalar: col(L, 'rating') }));
    // The Lead Number column's filter (documentNumberColumn: text on the number).
    if (!fields.has('leadCode')) fields.set('leadCode', textField('leadCode', { scalar: col(L, 'leadCode') }));
    return { configs, ctx, fields, closingStatuses: rating.closingStatuses };
}

/** Not deleted, visible to the user, and kept by the Filter dialog: what the pills count. */
function baseWhere(user: AuthUser, parts: LeadQueryParts, criteria: z.infer<typeof listQueryBaseSchema>['criteria']): Prisma.Sql {
    return andAll([Prisma.sql`${col(L, 'isDeleted')} = 0`, accessScopeSql(user, 'leads', L), ...compileCriteria(criteria, parts.fields, parts.ctx)]);
}

/**
 * Overdue: an open lead whose next follow-up has passed (a day without a time counts as its end of day, as
 * `isFollowUpExpired` does).
 */
function overdueSql(parts: LeadQueryParts): Prisma.Sql {
    const date = col(L, 'nextFollowupDate');
    const closing = [...parts.closingStatuses];
    const open = closing.length ? Prisma.sql`${col(L, 'status')} NOT IN (${Prisma.join(closing)})` : Prisma.sql`1 = 1`;
    // A blank time ('' converts to 00:00) counts as the end of the day, like a missing one.
    const time = Prisma.sql`ISNULL(TRY_CONVERT(TIME(0), NULLIF(LTRIM(RTRIM(${col(L, 'nextFollowupTime')})), '')), CAST('23:59' AS TIME(0)))`;
    return Prisma.sql`(${open} AND ${date} IS NOT NULL AND (${date} < CAST(${parts.ctx.today} AS DATE) OR (${date} = CAST(${parts.ctx.today} AS DATE) AND ${time} <= CAST(${parts.ctx.nowTime} AS TIME(0)))))`;
}

function pillSql(pill: LeadPill, user: AuthUser, parts: LeadQueryParts): Prisma.Sql | null {
    switch (pill) {
        case 'hot':
            return Prisma.sql`${col(L, 'rating')} = 'Hot'`;
        case 'followup_today':
            return Prisma.sql`${col(L, 'nextFollowupDate')} = CAST(${parts.ctx.today} AS DATE)`;
        case 'overdue':
            return overdueSql(parts);
        case 'my_leads':
            // Comma-separated assignees: the user is one of them (the list used `includes`).
            return Prisma.sql`${col(L, 'assignedTo')} LIKE ${likeContains(user.username)}`;
        default:
            return null;
    }
}

/**
 * Mirrors `getLeadStatusBucket`: New, Converted, anything with Lost / Unqualified, else In Process. Case-sensitive
 * (as the browser's bucketing of the card counts is), so a card lists exactly the leads it counts.
 */
function statusBucketSql(bucket: (typeof LEAD_STATUS_BUCKETS)[number]): Prisma.Sql | null {
    const status = Prisma.sql`ISNULL(NULLIF(LTRIM(RTRIM(${col(L, 'status')})), ''), 'New') COLLATE Latin1_General_CS_AS`;
    const lost = Prisma.sql`(${status} LIKE '%Lost%' OR ${status} LIKE '%Unqualified%')`;
    switch (bucket) {
        case 'new':
            return Prisma.sql`${status} = 'New'`;
        case 'converted':
            return Prisma.sql`${status} = ${CONVERTED_STATUS}`;
        case 'lost':
            return Prisma.sql`(${status} NOT IN ('New', ${CONVERTED_STATUS}) AND ${lost})`;
        case 'in_process':
            return Prisma.sql`(${status} NOT IN ('New', ${CONVERTED_STATUS}) AND NOT ${lost})`;
        default:
            return null;
    }
}

/** A field's value as text for grouping / card matching (null when the field has no single value). */
function groupExpr(parts: LeadQueryParts, fieldKey: string): Prisma.Sql | null {
    const field = (parts.configs.fieldsByModule.leads ?? []).find((f) => f.fieldKey === fieldKey && !f.isDeleted);
    const expr = field ? fieldScalar(LEAD_SHAPE, field) : LEAD_SHAPE.columns.has(fieldKey) ? col(L, fieldKey) : null;
    return expr ? Prisma.sql`ISNULL(CAST(${expr} AS NVARCHAR(400)), '')` : null;
}

function cardSql(view: z.infer<typeof viewSchema>, parts: LeadQueryParts): Prisma.Sql | null {
    if (view.card) {
        const expr = groupExpr(parts, view.card.fieldKey);
        return expr ? Prisma.sql`${expr} = ${view.card.value}` : null;
    }
    return statusBucketSql(view.statusBucket);
}

/**
 * The search box: a lead code prefix, a phone number, else contains on the name, code, organization, phones,
 * emails, product categories, status, assignee and Lead Source (its label too).
 */
function searchSql(search: string | undefined, parts: LeadQueryParts): Prisma.Sql | null {
    if (!search) return null;
    const code = codeSearchPrefix(search, 'LD');
    if (code) return Prisma.sql`${col(L, 'leadCode')} LIKE ${`${escapeLike(code)}%`}`;
    const phone = phoneSearch(search);
    if (phone) {
        const phones = [col(L, 'mobile'), col(L, 'otherPhone')];
        if (phone.kind === 'exact') {
            const list = Prisma.join(phone.variants);
            return Prisma.sql`(${Prisma.join(phones.map((p) => Prisma.sql`${p} IN (${list})`), ' OR ')})`;
        }
        return Prisma.sql`(${Prisma.join(phones.map((p) => Prisma.sql`${p} LIKE ${likeContains(phone.digits)}`), ' OR ')})`;
    }
    const like = likeContains(search);
    const contains = ['leadCode', 'name', 'organizationName', 'mobile', 'otherPhone', 'status', 'assignedTo', 'productCategoryJson', 'leadSource'].map(
        (c) => Prisma.sql`${col(L, c)} LIKE ${like}`
    );
    contains.push(Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[EntityEmail] AS [e] WHERE [e].[leadId] = ${col(L, 'id')} AND [e].[email] LIKE ${like})`);
    // Lead Source shows its label: match the options whose label contains the text.
    const sourceField = (parts.configs.fieldsByModule.leads ?? []).find((f) => f.fieldKey === 'leadSource');
    const category = sourceField?.dropdownCategoryKey ? parts.configs.categories.find((c) => c.key === sourceField.dropdownCategoryKey) : undefined;
    const q = search.toLowerCase();
    const sources = (category?.options ?? []).filter((o) => (o.label || '').toLowerCase().includes(q)).map((o) => o.value);
    if (sources.length) contains.push(Prisma.sql`${col(L, 'leadSource')} IN (${Prisma.join(sources)})`);
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

function rowsWhere(user: AuthUser, parts: LeadQueryParts, body: z.infer<typeof leadListBodySchema>): Prisma.Sql {
    return andAll(
        [baseWhere(user, parts, body.criteria), pillSql(body.pill, user, parts), cardSql(body, parts), searchSql(body.search, parts)].filter(
            (p): p is Prisma.Sql => Boolean(p)
        )
    );
}

// ── Queries ──────────────────────────────────────────────────────────────────

/** Full list rows for `ids`, in that order (chunked under SQL Server's parameter limit). */
async function rowsByIds(ids: string[]): Promise<LeadDto[]> {
    const byId = new Map<string, LeadDto>();
    for (let i = 0; i < ids.length; i += 1000) {
        const chunk = ids.slice(i, i + 1000);
        const rows = await prisma.lead.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: leadInclude });
        for (const row of rows) byId.set(row.id, toLeadDto(row));
    }
    return ids.map((id) => byId.get(id)).filter((r): r is LeadDto => Boolean(r));
}

const toNumber = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export const leadListQueries = {
    /** One page of the list. */
    async query(body: unknown, user: AuthUser): Promise<PaginatedResult<LeadDto>> {
        const input = leadListBodySchema.parse(body ?? {});
        const parts = await loadParts();
        const where = rowsWhere(user, parts, input);
        const order = orderBySql(LEAD_SHAPE, parts.configs, 'leads', input.sortBy, input.sortOrder);
        const skip = (input.page - 1) * input.limit;
        const [countRows, idRows] = await Promise.all([
            prisma.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT COUNT(*) AS [total] FROM ${FROM} WHERE ${where}`),
            prisma.$queryRaw<{ id: string }[]>(
                Prisma.sql`SELECT ${col(L, 'id')} AS [id] FROM ${FROM} WHERE ${where} ORDER BY ${order} OFFSET ${skip} ROWS FETCH NEXT ${input.limit} ROWS ONLY`
            ),
        ]);
        return { data: await rowsByIds(idRows.map((r) => r.id)), total: toNumber(countRows[0]?.total), page: input.page, limit: input.limit };
    },

    /** Pill counts (over the filtered records) and card counts (over the active pill). */
    async summary(body: unknown, user: AuthUser): Promise<LeadListSummary> {
        const input = leadSummaryBodySchema.parse(body ?? {});
        const parts = await loadParts();
        const base = baseWhere(user, parts, input.criteria);
        const count = (pred: Prisma.Sql | null) => Prisma.sql`SUM(CASE WHEN ${pred ?? Prisma.sql`1 = 0`} THEN 1 ELSE 0 END)`;
        const pillsQuery = prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
            SELECT COUNT(*) AS [total],
                ${count(pillSql('hot', user, parts))} AS [hot],
                ${count(pillSql('followup_today', user, parts))} AS [followup_today],
                ${count(pillSql('overdue', user, parts))} AS [overdue],
                ${count(pillSql('my_leads', user, parts))} AS [my_leads]
            FROM ${FROM} WHERE ${base}`);

        const groupBy = groupExpr(parts, input.groupBy) ?? groupExpr(parts, 'status')!;
        const sumField = input.sumBy ? (parts.configs.fieldsByModule.leads ?? []).find((f) => f.fieldKey === input.sumBy && !f.isDeleted) : undefined;
        const sumScalar = sumField ? fieldScalar(LEAD_SHAPE, sumField) : null;
        const amount = sumScalar ? numberOf(sumScalar) : Prisma.sql`CAST(0 AS DECIMAL(19, 4))`;
        const pill = pillSql(input.pill, user, parts);
        const inPill = pill ? Prisma.sql`${base} AND ${pill}` : base;
        // Grouped through a derived table: SQL Server won't match a parameterized GROUP BY expression to the SELECT's.
        const groupsQuery = prisma.$queryRaw<{ value: string; count: number; amount: unknown }[]>(Prisma.sql`
            SELECT [t].[value], COUNT(*) AS [count], SUM(ISNULL([t].[amount], 0)) AS [amount]
            FROM (SELECT ${groupBy} AS [value], ${amount} AS [amount] FROM ${FROM} WHERE ${inPill}) AS [t]
            GROUP BY [t].[value]`);

        const [[pills], groups] = await Promise.all([pillsQuery, groupsQuery]);
        const rows = groups.map((g) => ({ value: g.value ?? '', count: toNumber(g.count), amount: toNumber(g.amount) }));
        return {
            groupBy: groupExpr(parts, input.groupBy) ? input.groupBy : 'status',
            total: toNumber(pills?.total),
            pills: {
                hot: toNumber(pills?.hot),
                followup_today: toNumber(pills?.followup_today),
                overdue: toNumber(pills?.overdue),
                my_leads: toNumber(pills?.my_leads),
            },
            groups: rows,
            groupTotal: rows.reduce((n, g) => n + g.count, 0),
            groupTotalAmount: rows.reduce((n, g) => n + g.amount, 0),
        };
    },

    /** Every matching record (up to MAX_EXPORT_ROWS), or just `ids`, in the list's order, for the CSV export. */
    async exportRows(body: unknown, user: AuthUser): Promise<{ data: LeadDto[]; total: number; truncated: boolean }> {
        const input = leadExportBodySchema.parse(body ?? {});
        const parts = await loadParts();
        const order = orderBySql(LEAD_SHAPE, parts.configs, 'leads', input.sortBy, input.sortOrder);
        if (input.ids) {
            // The selection may span pages and views: only the access scope limits it. One query (the ids as one
            // JSON parameter), in the list's order.
            if (input.ids.length === 0) return { data: [], total: 0, truncated: false };
            const scoped = andAll([Prisma.sql`${col(L, 'isDeleted')} = 0`, accessScopeSql(user, 'leads', L), inJsonList(col(L, 'id'), input.ids)]);
            const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${col(L, 'id')} AS [id] FROM ${FROM} WHERE ${scoped} ORDER BY ${order}`);
            const data = await rowsByIds(rows.map((r) => r.id));
            return { data, total: data.length, truncated: false };
        }
        const where = rowsWhere(user, parts, input);
        const [countRows, idRows] = await Promise.all([
            prisma.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT COUNT(*) AS [total] FROM ${FROM} WHERE ${where}`),
            prisma.$queryRaw<{ id: string }[]>(
                Prisma.sql`SELECT ${col(L, 'id')} AS [id] FROM ${FROM} WHERE ${where} ORDER BY ${order} OFFSET 0 ROWS FETCH NEXT ${MAX_EXPORT_ROWS} ROWS ONLY`
            ),
        ]);
        const total = toNumber(countRows[0]?.total);
        return { data: await rowsByIds(idRows.map((r) => r.id)), total, truncated: total > idRows.length };
    },

    /** Ids of every matching record (up to MAX_EXPORT_ROWS), for "Select all matching". */
    async ids(body: unknown, user: AuthUser): Promise<{ ids: string[]; total: number; truncated: boolean }> {
        const input = leadListBodySchema.parse(body ?? {});
        const parts = await loadParts();
        const where = rowsWhere(user, parts, input);
        const order = orderBySql(LEAD_SHAPE, parts.configs, 'leads', input.sortBy, input.sortOrder);
        const [countRows, rows] = await Promise.all([
            prisma.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT COUNT(*) AS [total] FROM ${FROM} WHERE ${where}`),
            prisma.$queryRaw<{ id: string }[]>(
                Prisma.sql`SELECT ${col(L, 'id')} AS [id] FROM ${FROM} WHERE ${where} ORDER BY ${order} OFFSET 0 ROWS FETCH NEXT ${MAX_EXPORT_ROWS} ROWS ONLY`
            ),
        ]);
        const total = toNumber(countRows[0]?.total);
        return { ids: rows.map((r) => r.id), total, truncated: total > rows.length };
    },
};
