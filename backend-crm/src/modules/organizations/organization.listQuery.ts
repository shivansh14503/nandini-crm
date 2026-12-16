import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { canonicalizeOrgName } from '../../utils/organizationName.js';
import { andAll, col, escapeLike, likeContains, numberOf, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, labelRankSql, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { organizationPillOptions } from './organization.listPills.js';
import { toOrganizationDto, type OrganizationDto } from './organization.mapper.js';
import { nameSearchTerms, organizationListInclude, viewerFlags } from './organization.service.js';

/**
 * Server-side Organizations list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the
 * module's table, quick view pills and search box. The semantics mirror what OrganizationsMasterView used to compute
 * in the browser. There are no built-in cards: the summary only counts by an admin's scorecard field.
 */

const O = 'o';

const ORGANIZATION_SHAPE: ModuleTableShape = {
    alias: O,
    columns: new Set(Object.values(Prisma.OrganizationScalarFieldEnum)),
    dayColumns: new Set(),
    bitColumns: new Set(['accountVerified', 'activeAmc', 'activeCloud', 'copyAddressFromBilling', 'isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Organization',
};

/** Quick view pills of the Organizations list (`'all'` = none). */
export const ORGANIZATION_PILLS = ['recent', 'my', 'distributor', 'enduser'] as const;

export interface OrganizationListExtra {
    /** The viewer's recently viewed organizations (Redis; empty without it). */
    recentIds: string[];
    /** Organization numbers are shown (Admin › Document Series), so the search box matches them too. */
    showNumber: boolean;
}

type OrganizationParts = ListParts<OrganizationListExtra>;

function pillSql(pill: string, user: AuthUser, parts: OrganizationParts): Prisma.Sql | null {
    const { extra } = parts;
    // The Distributor / End User pills follow their dropdown options; a removed option hides the pill ("All").
    const options = pill === 'distributor' || pill === 'enduser' ? organizationPillOptions(parts.configs) : {};
    switch (pill) {
        case 'recent':
            // A plain IN (at most 20 ids): the summary counts pills inside SUM(CASE …), where a subquery
            // (OPENJSON) isn't allowed.
            return extra.recentIds.length ? Prisma.sql`${col(O, 'id')} IN (${Prisma.join(extra.recentIds)})` : Prisma.sql`1 = 0`;
        case 'my':
            // `isMyAccount`: the assignee, else (no assignee) the creator, is the viewer.
            return Prisma.sql`ISNULL(${col(O, 'assignedTo')}, ${col(O, 'createdBy')}) = ${user.username}`;
        case 'distributor':
            return options.distributor === undefined ? null : Prisma.sql`${col(O, 'natureOfBusiness')} = ${options.distributor}`;
        case 'enduser':
            return options.endUser === undefined ? null : Prisma.sql`${col(O, 'customerType')} = ${options.endUser}`;
        default:
            return null;
    }
}

/** Columns the search box matches with `contains` (the old in-browser search plus the old GET list's). */
export const ORGANIZATION_SEARCH_COLUMNS = [
    'organizationName',
    'natureOfBusiness',
    'customerType',
    'billingCity',
    'billingState',
    'billingStreet',
    'billingAddress',
    'gstNumber',
] as const;

/**
 * The search box: an organization number (`ORG-0042`) is a prefix match on the number; anything else is contains on
 * the name, nature of business, customer type, billing street / address, city, state and GST Number, plus the number
 * while numbers are shown.
 */
function searchSql(search: string, parts: OrganizationParts): Prisma.Sql | null {
    const code = codeSearchPrefix(search, 'ORG');
    if (code) return Prisma.sql`${col(O, 'accountCode')} LIKE ${`${escapeLike(code)}%`}`;
    const like = likeContains(search);
    const columns: string[] = [...ORGANIZATION_SEARCH_COLUMNS];
    if (parts.extra.showNumber) columns.push('accountCode');
    return Prisma.sql`(${Prisma.join(
        columns.map((c) => Prisma.sql`${col(O, c)} LIKE ${like}`),
        ' OR ',
    )})`;
}

/** Custom number / amount / percentage fields (stored as JSON text) sort by their value, not as text. */
const NUMBER_FIELD_TYPES = new Set(['number', 'amount', 'percentage']);

function sortExprFor(sortBy: string, parts: OrganizationParts): Prisma.Sql | null {
    const field = (parts.configs.fieldsByModule.organizations ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
    if (!field || field.isSystem || !NUMBER_FIELD_TYPES.has(field.fieldType)) return null;
    const scalar = fieldScalar(ORGANIZATION_SHAPE, field);
    return scalar ? numberOf(scalar) : null;
}

/** Upper bound on organizations read for an in-code name comparison (as organization.service.ts's candidates). */
const NAME_CANDIDATE_LIMIT = 300;

/**
 * Organizations `where` keeps (written against `[o]`) whose legal name contains one of the distinctive words of
 * `name` (`nameSearchTerms`): the candidates of a canonical / similar name comparison done in code. Newest first.
 */
export async function organizationNameCandidates(name: string, where: Prisma.Sql): Promise<{ id: string; organizationName: string }[]> {
    const terms = nameSearchTerms(name);
    if (terms.length === 0) return [];
    // Each term against the name as stored and with its spaces / punctuation taken out, so text typed without them
    // ("omlogistics", "mr.princeyadav", "r.k.marble") still finds "OM LOGISTICS…", "MR.PRINCE YADAV", "R.K. MARBLE…"
    // the way the browser's comparison over every name did.
    const compact = ["' '", "'.'", "'&'", "'-'", "','", "'/'", "''''", "'('", "')'"].reduce<Prisma.Sql>(
        (expr, ch) => Prisma.sql`REPLACE(${expr}, ${Prisma.raw(ch)}, '')`,
        col(O, 'organizationName'),
    );
    const like = Prisma.join(
        terms.map((t) => Prisma.sql`${col(O, 'organizationName')} LIKE ${likeContains(t)} OR ${compact} LIKE ${likeContains(t)}`),
        ' OR ',
    );
    return prisma.$queryRaw<{ id: string; organizationName: string }[]>(Prisma.sql`
        SELECT TOP (${NAME_CANDIDATE_LIMIT}) ${col(O, 'id')} AS [id], ${col(O, 'organizationName')} AS [organizationName]
        FROM [dbo].[Organization] AS [o] WHERE ${andAll([where, Prisma.sql`(${like})`])}
        ORDER BY ${col(O, 'createdAt')} DESC, ${col(O, 'id')} ASC`);
}

/**
 * Ids of the organizations `where` keeps whose legal name is `name` written differently ("ABC Private Limited" →
 * "ABC Pvt Ltd": equal `canonicalizeOrgName`), newest first. The pickers' second try after an exact name.
 */
export async function sameCanonicalOrganizationIds(name: string, where: Prisma.Sql, limit: number): Promise<string[]> {
    const canonical = canonicalizeOrgName(name);
    if (!canonical) return [];
    const candidates = await organizationNameCandidates(name, where);
    return candidates
        .filter((c) => canonicalizeOrgName(c.organizationName) === canonical)
        .map((c) => c.id)
        .slice(0, limit);
}

async function rowsByIds(ids: string[], user: AuthUser): Promise<OrganizationDto[]> {
    const flagsFor = await viewerFlags(user);
    return loadRowsByIds(
        ids,
        (chunk) => prisma.organization.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: organizationListInclude }),
        (row) => toOrganizationDto(row, flagsFor(row)),
    );
}

export const organizationListQueries = createListQueries<OrganizationDto, OrganizationListExtra>({
    formModule: 'organizations',
    permissionModule: 'organizations',
    table: '[dbo].[Organization]',
    shape: ORGANIZATION_SHAPE,
    pills: ORGANIZATION_PILLS,
    pillSql,
    defaultGroupBy: 'accountStatus',
    defaultSort: 'createdAt',
    sortExprFor,
    searchSql: (search, parts) => searchSql(search, parts),
    // A record picker's search: the label that is or starts with the text first (CRM-496).
    searchRankSql: (search) => labelRankSql(col(O, 'organizationName'), search),
    loadExtra: async (user) => {
        const [recentIds, shown] = await Promise.all([recentViewsService.list(user.id, 'organizations'), shownNumberModules()]);
        return { recentIds, showNumber: shown.has('organization') };
    },
    extendFields: (fields) => {
        // The Organization No. column's filter (documentNumberColumn: text on the number).
        if (!fields.has('accountCode')) fields.set('accountCode', textField('accountCode', { scalar: col(O, 'accountCode') }));
    },
    rowsByIds,
    // Organization pickers write the legal name; a typed name in another spelling finds the same organization.
    resolver: {
        candidateSql: (value) => Prisma.sql`${col(O, 'organizationName')} = ${value}`,
        labelOf: (row) => row.organizationName,
        fallback: (value, { where }, limit) => sameCanonicalOrganizationIds(value, where, limit),
    },
});
