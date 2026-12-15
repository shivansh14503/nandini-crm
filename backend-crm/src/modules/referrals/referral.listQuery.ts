import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { col, likeContains, numberOf } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, labelRankSql, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { phoneSearch } from '../shared/searchTerms.js';
import { toReferralDto } from './referral.mapper.js';
import { referralInclude } from './referral.service.js';
import { ACTIVE_REFERRAL_STATUS } from './referral.validator.js';

/**
 * Server-side Referrals list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the module's
 * table, pills and search box. The semantics mirror what ReferralsMasterView used to compute in the browser. There are
 * no built-in cards (cards appear only once an admin saves a scorecard).
 */

const R = 'r';

/**
 * The status as the DTO shows it (`toStatus` in referral.mapper.ts): blank → Active, "Active" (any case / padding, by
 * the database's case-insensitive collation) → Active, anything else → Inactive. Pills, the Filter dialog, sorting,
 * card grouping and the search all read this, so a legacy blank or lower-case value counts the way the list shows it.
 */
export const referralStatusSql = (): Prisma.Sql => {
    const status = col(R, 'status');
    return Prisma.sql`(CASE WHEN NULLIF(LTRIM(RTRIM(${status})), '') IS NULL OR LTRIM(RTRIM(${status})) = ${ACTIVE_REFERRAL_STATUS} THEN ${ACTIVE_REFERRAL_STATUS} ELSE 'Inactive' END)`;
};

/** The referral's email addresses (child rows) matching a predicate. */
const emailExists = (predicate: (email: Prisma.Sql) => Prisma.Sql): Prisma.Sql =>
    Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[EntityEmail] AS [e] WHERE [e].[referralId] = ${col(R, 'id')} AND ${predicate(Prisma.raw('[e].[email]'))})`;

export const REFERRAL_SHAPE: ModuleTableShape = {
    alias: R,
    columns: new Set(Object.values(Prisma.ReferralScalarFieldEnum)),
    dayColumns: new Set(),
    bitColumns: new Set(['isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Referral',
    specialSource: (key) => {
        if (key === 'status') return { scalar: referralStatusSql() };
        if (key === 'emailAddress') return { exists: emailExists };
        return undefined;
    },
};

// ── Pills ────────────────────────────────────────────────────────────────────

/** Quick view pills of the Referrals list (`'all'` = none). Status is the fixed system dropdown (Active / Inactive). */
export const REFERRAL_PILLS = ['active', 'inactive', 'my_referrals'] as const;

export function referralPillSql(pill: string, user: AuthUser): Prisma.Sql | null {
    switch (pill) {
        case 'active':
            return Prisma.sql`${referralStatusSql()} = ${ACTIVE_REFERRAL_STATUS}`;
        case 'inactive':
            return Prisma.sql`${referralStatusSql()} <> ${ACTIVE_REFERRAL_STATUS}`;
        case 'my_referrals':
            // A referral has one assignee (not a comma-separated list): an exact match.
            return Prisma.sql`${col(R, 'assignedTo')} = ${user.username}`;
        default:
            return null;
    }
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * The search box: contains (case-insensitive) on the name, company, phones, designation, status (as shown) and any
 * email address, as the browser matched. A phone-shaped search also finds the number however it is stored (the GET
 * list's phone match), on top of the plain contains. Referrals have no record number, so there is no code prefix.
 */
export function referralSearchSql(search: string): Prisma.Sql | null {
    const q = search.trim();
    if (!q) return null;
    const like = likeContains(q);
    const parts = ['name', 'companyName', 'mobile', 'officePhone', 'designation'].map((c) => Prisma.sql`${col(R, c)} LIKE ${like}`);
    parts.push(Prisma.sql`${referralStatusSql()} LIKE ${like}`);
    parts.push(emailExists((email) => Prisma.sql`${email} LIKE ${like}`));
    const phone = phoneSearch(q);
    if (phone) {
        const phones = [col(R, 'mobile'), col(R, 'officePhone')];
        if (phone.kind === 'exact') {
            const list = Prisma.join(phone.variants);
            for (const p of phones) parts.push(Prisma.sql`${p} IN (${list})`);
        } else {
            for (const p of phones) parts.push(Prisma.sql`${p} LIKE ${likeContains(phone.digits)}`);
        }
    }
    return Prisma.sql`(${Prisma.join(parts, ' OR ')})`;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** Custom number / amount / percentage fields sort by their numeric value (stored as JSON text); the rest by default. */
function sortExprFor(sortBy: string, parts: ListParts): Prisma.Sql | null {
    const field = (parts.configs.fieldsByModule.referrals ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
    const scalar = field && !field.isSystem && NUMBER_TYPES.has(field.fieldType) ? fieldScalar(REFERRAL_SHAPE, field) : null;
    return scalar ? numberOf(scalar) : null;
}

export const referralListQueries = createListQueries({
    formModule: 'referrals',
    permissionModule: 'referrals',
    table: '[dbo].[Referral]',
    shape: REFERRAL_SHAPE,
    pills: REFERRAL_PILLS,
    pillSql: (pill, user) => referralPillSql(pill, user),
    defaultGroupBy: 'status',
    defaultSort: 'createdAt',
    sortExprFor,
    searchSql: (search) => referralSearchSql(search),
    // A record picker's search: the label that is or starts with the text first (CRM-496).
    searchRankSql: (search) => labelRankSql(col(R, 'name'), search),
    rowsByIds: (ids) =>
        loadRowsByIds(ids, (chunk) => prisma.referral.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: referralInclude }), toReferralDto),
    // Referral pickers offer Active referrals only (useActiveReferrals), so only those resolve.
    resolver: {
        candidateSql: (value) => Prisma.sql`${col(R, 'name')} = ${value} AND ${referralStatusSql()} = ${ACTIVE_REFERRAL_STATUS}`,
        labelOf: (row) => row.name,
    },
});
