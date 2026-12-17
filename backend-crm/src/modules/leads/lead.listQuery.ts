import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { booleanField, col, escapeLike, likeContains, optionsField, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import type { ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { optionValuesByLabel } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix, phoneSearch } from '../shared/searchTerms.js';
import { loadRatingConfig } from './lead.followUp.js';
import { toLeadDto } from './lead.mapper.js';
import { leadInclude } from './lead.service.js';
import { CONVERTED_STATUS } from './lead.validator.js';

/**
 * Server-side Leads list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the module's
 * table, pills, built-in status cards and search box. The semantics mirror what LeadsMasterView used to compute in
 * the browser.
 */

const L = 'l';

const LEAD_SHAPE: ModuleTableShape = {
    alias: L,
    columns: new Set(Object.values(Prisma.LeadScalarFieldEnum)),
    dayColumns: new Set(['nextFollowupDate', 'ratingAgeingFrom']),
    bitColumns: new Set(['copyAddressFromLeft', 'isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Lead',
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

// ── Pills and cards ──────────────────────────────────────────────────────────

/** Quick view pills of the Leads list (`'all'` = none). */
export const LEAD_PILLS = ['hot', 'followup_today', 'overdue', 'my_leads'] as const;
/** Built-in status cards (until an admin saves a scorecard). Mirrors `getLeadStatusBucket` in the frontend. */
export const LEAD_STATUS_BUCKETS = ['new', 'in_process', 'converted', 'lost'] as const;

type LeadParts = ListParts<{ closingStatuses: Set<string> }>;

/**
 * Overdue: an open lead whose next follow-up has passed (a day without a time counts as its end of day, as
 * `isFollowUpExpired` does).
 */
function overdueSql(parts: LeadParts): Prisma.Sql {
    const date = col(L, 'nextFollowupDate');
    const closing = [...parts.extra.closingStatuses];
    const open = closing.length ? Prisma.sql`${col(L, 'status')} NOT IN (${Prisma.join(closing)})` : Prisma.sql`1 = 1`;
    // A blank time ('' converts to 00:00) counts as the end of the day, like a missing one.
    const time = Prisma.sql`ISNULL(TRY_CONVERT(TIME(0), NULLIF(LTRIM(RTRIM(${col(L, 'nextFollowupTime')})), '')), CAST('23:59' AS TIME(0)))`;
    return Prisma.sql`(${open} AND ${date} IS NOT NULL AND (${date} < CAST(${parts.ctx.today} AS DATE) OR (${date} = CAST(${parts.ctx.today} AS DATE) AND ${time} <= CAST(${parts.ctx.nowTime} AS TIME(0)))))`;
}

function pillSql(pill: string, user: AuthUser, parts: LeadParts): Prisma.Sql | null {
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
function statusBucketSql(bucket: string): Prisma.Sql | null {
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

/**
 * The search box: a lead code prefix, a phone number (or an all-digit lead number), else contains on the name, code, organization, phones,
 * emails, product categories, status, assignee and Lead Source (its label too).
 */
function searchSql(search: string, parts: LeadParts): Prisma.Sql | null {
    const code = codeSearchPrefix(search, 'LD');
    if (code) return Prisma.sql`${col(L, 'leadCode')} LIKE ${`${escapeLike(code)}%`}`;
    const phone = phoneSearch(search);
    if (phone) {
        const phones = [col(L, 'mobile'), col(L, 'otherPhone')];
        const matches =
            phone.kind === 'exact'
                ? phones.map((p) => Prisma.sql`${p} IN (${Prisma.join(phone.variants)})`)
                : phones.map((p) => Prisma.sql`${p} LIKE ${likeContains(phone.digits)}`);
        // An all-digit lead number (20261217-0001) reads like a phone number too.
        matches.push(Prisma.sql`${col(L, 'leadCode')} LIKE ${likeContains(search)}`);
        return Prisma.sql`(${Prisma.join(matches, ' OR ')})`;
    }
    const like = likeContains(search);
    const contains = ['leadCode', 'name', 'organizationName', 'mobile', 'otherPhone', 'status', 'assignedTo', 'productCategoryJson', 'leadSource'].map(
        (c) => Prisma.sql`${col(L, c)} LIKE ${like}`
    );
    contains.push(Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[EntityEmail] AS [e] WHERE [e].[leadId] = ${col(L, 'id')} AND [e].[email] LIKE ${like})`);
    // Lead Source shows its label: match the options whose label contains the text.
    const sources = optionValuesByLabel(parts, 'leads', 'leadSource', search);
    if (sources.length) contains.push(Prisma.sql`${col(L, 'leadSource')} IN (${Prisma.join(sources)})`);
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

export const leadListQueries = createListQueries({
    formModule: 'leads',
    permissionModule: 'leads',
    table: '[dbo].[Lead]',
    shape: LEAD_SHAPE,
    pills: LEAD_PILLS,
    pillSql,
    buckets: LEAD_STATUS_BUCKETS,
    bucketSql: statusBucketSql,
    defaultGroupBy: 'status',
    searchSql,
    loadExtra: async () => ({ closingStatuses: (await loadRatingConfig(prisma)).closingStatuses }),
    extendFields: (fields) => {
        // Leads extras (filterFields.ts pseudoFields / the Rating column's filter spec).
        fields.set('converted', booleanField('converted', Prisma.sql`${col(L, 'status')} = ${CONVERTED_STATUS}`));
        if (!fields.has('rating')) fields.set('rating', optionsField('rating', { scalar: col(L, 'rating') }));
        // The Lead Number column's filter (documentNumberColumn: text on the number).
        if (!fields.has('leadCode')) fields.set('leadCode', textField('leadCode', { scalar: col(L, 'leadCode') }));
    },
    rowsByIds: (ids) =>
        loadRowsByIds(ids, (chunk) => prisma.lead.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: leadInclude }), toLeadDto),
});
