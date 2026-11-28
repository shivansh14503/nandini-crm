import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { col, likeContains, numberOf, safeJson } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { DEFAULT_PARTNER_COUNTRY, toPartnerCompanyDto } from './partnerCompany.mapper.js';

/**
 * Server-side Partner Companies list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the
 * module's table, quick view tabs and search box. The semantics mirror what PartnerCompaniesMasterView used to
 * compute in the browser from the list DTO (partnerCompany.mapper.ts): an empty country reads as India, the billing
 * city falls back to the legacy `city` column, and emails live in the `emailAddressJson` array.
 */

const PC = 'pc';

/** The DTO's billing / shipping country: an empty one reads as the default ('IN'). */
const countryCode = (column: string) => Prisma.sql`COALESCE(NULLIF(${col(PC, column)}, ''), ${DEFAULT_PARTNER_COUNTRY})`;
/** The DTO's billing city (`billingCity ?? city`). */
const billingCityExpr = Prisma.sql`COALESCE(${col(PC, 'billingCity')}, ${col(PC, 'city')})`;
/** Every stored email address (the JSON list; the `email` column covers older rows without one). */
const anyEmail = (predicate: (value: Prisma.Sql) => Prisma.Sql) =>
    Prisma.sql`(EXISTS (SELECT 1 FROM OPENJSON(${safeJson(col(PC, 'emailAddressJson'))}) WITH ([email] NVARCHAR(320) '$.email') AS [pe] WHERE ${predicate(Prisma.raw('[pe].[email]'))}) OR ${predicate(col(PC, 'email'))})`;

export const PARTNER_COMPANY_SHAPE: ModuleTableShape = {
    alias: PC,
    columns: new Set(Object.values(Prisma.PartnerCompanyScalarFieldEnum)),
    dayColumns: new Set(),
    bitColumns: new Set(['isActive', 'copyAddressFromBilling', 'isDeleted']),
    customDataColumn: 'customDataJson',
    specialSource: (key) => {
        switch (key) {
            case 'emailAddress':
                return { exists: anyEmail };
            case 'billingCity':
                return { scalar: billingCityExpr };
            case 'billingCountry':
            case 'shippingCountry':
                return { scalar: countryCode(key) };
            // The DTO's street falls back to the other street column (the mapper writes both).
            case 'billingAddress':
                return { scalar: Prisma.sql`COALESCE(${col(PC, 'billingAddress')}, ${col(PC, 'billingStreet')})` };
            case 'shippingAddress':
                return { scalar: Prisma.sql`COALESCE(${col(PC, 'shippingAddress')}, ${col(PC, 'shippingStreet')})` };
            default:
                return undefined;
        }
    },
};

// ── Tabs ─────────────────────────────────────────────────────────────────────

/** Quick view tabs of the Partner Companies list (`'all'` = none). */
export const PARTNER_COMPANY_PILLS = ['mine', 'recently_added'] as const;

/** "Recently Added": created in the last 7 × 24 hours (a rolling window, as the list always counted it). */
export const RECENT_WINDOW_MS = 7 * 86_400_000;

type PartnerParts = ListParts<unknown>;

function pillSql(pill: string, user: AuthUser): Prisma.Sql | null {
    switch (pill) {
        case 'mine':
            return Prisma.sql`${col(PC, 'assignedTo')} = ${user.username}`;
        case 'recently_added':
            return Prisma.sql`${col(PC, 'createdAt')} >= ${new Date(Date.now() - RECENT_WINDOW_MS)}`;
        default:
            return null;
    }
}

// ── Search & sort ────────────────────────────────────────────────────────────

/** ISO2 codes whose country name contains `search` (case-insensitive). */
export function countryCodesByName(countryNames: ReadonlyMap<string, string>, search: string): string[] {
    const q = search.toLowerCase();
    return [...countryNames].filter(([, name]) => name.toLowerCase().includes(q)).map(([code]) => code);
}

/** Usernames whose full name contains `search` (case-insensitive). The first alias is the full name. */
export function usernamesByName(userAliases: ReadonlyMap<string, string[]>, search: string): string[] {
    const q = search.toLowerCase();
    return [...userAliases].filter(([, names]) => (names[0] ?? '').toLowerCase().includes(q)).map(([username]) => username);
}

const knownCountry = (code: Prisma.Sql) => Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[Country] AS [ctry] WHERE [ctry].[iso2Code] = ${code})`;

/**
 * The search box: contains on the name, nature, office phone, email addresses, city, principal company and
 * assignee (username or full name), plus the billing country by name (an unknown code by its stored text), as the
 * list showed them.
 */
function searchSql(search: string, parts: PartnerParts): Prisma.Sql | null {
    const like = likeContains(search);
    const contains: Prisma.Sql[] = ['partnerName', 'natureOfPartner', 'officePhone', 'principalCompany', 'assignedTo'].map(
        (c) => Prisma.sql`${col(PC, c)} LIKE ${like}`,
    );
    contains.push(Prisma.sql`${billingCityExpr} LIKE ${like}`);
    contains.push(anyEmail((value) => Prisma.sql`${value} LIKE ${like}`));
    const country = countryCode('billingCountry');
    const codes = countryCodesByName(parts.ctx.countryNames, search);
    if (codes.length) contains.push(Prisma.sql`${country} IN (${Prisma.join(codes)})`);
    contains.push(Prisma.sql`(${country} LIKE ${like} AND NOT ${knownCountry(country)})`);
    const users = usernamesByName(parts.ctx.userAliases, search);
    if (users.length) contains.push(Prisma.sql`${col(PC, 'assignedTo')} IN (${Prisma.join(users)})`);
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/**
 * Sort keys that sort by what the column shows: the city, the country's name and the assignee's full name; custom
 * number / amount fields sort by their numeric value (not as text).
 */
function sortExprFor(sortBy: string, parts: PartnerParts): Prisma.Sql | null {
    switch (sortBy) {
        case 'city':
            return billingCityExpr;
        case 'billingCountry': {
            const code = countryCode('billingCountry');
            return Prisma.sql`ISNULL((SELECT TOP 1 [ctry].[countryName] FROM [dbo].[Country] AS [ctry] WHERE [ctry].[iso2Code] = ${code}), ${code})`;
        }
        case 'assignedTo': {
            const username = col(PC, 'assignedTo');
            return Prisma.sql`ISNULL((SELECT TOP 1 NULLIF([u].[fullName], '') FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${username}), ${username})`;
        }
        default: {
            const field = (parts.configs.fieldsByModule['partner-companies'] ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
            const scalar = field && !field.isSystem && NUMBER_TYPES.has(field.fieldType) ? fieldScalar(PARTNER_COMPANY_SHAPE, field) : null;
            return scalar ? numberOf(scalar) : null;
        }
    }
}

export const partnerCompanyListQueries = createListQueries({
    formModule: 'partner-companies',
    permissionModule: 'partnerCompanies',
    table: '[dbo].[PartnerCompany]',
    shape: PARTNER_COMPANY_SHAPE,
    pills: PARTNER_COMPANY_PILLS,
    pillSql,
    defaultGroupBy: 'natureOfPartner',
    defaultSort: 'partnerName',
    sortExprFor,
    searchSql,
    // The same rows (and DTO) as GET /api/partner-companies.
    rowsByIds: (ids) =>
        loadRowsByIds(ids, (chunk) => prisma.partnerCompany.findMany({ where: { id: { in: chunk }, isDeleted: false } }), toPartnerCompanyDto),
});
