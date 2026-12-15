import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { col, escapeLike, inJsonList, likeContains, numberOf, optionsField, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, labelRankSql, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { accessScopeSql, fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix, phoneSearch } from '../shared/searchTerms.js';
import { toContactDto, type ContactDto } from './contact.mapper.js';
import { contactInclude } from './contact.service.js';

/**
 * Server-side Contacts list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the module's
 * table, quick view pills and search box. The semantics mirror what ContactsMasterView used to compute in the
 * browser, including the derived Location column (the linked organization's billing "City, State").
 */

const C = 'c';

const CONTACT_SHAPE: ModuleTableShape = {
    alias: C,
    columns: new Set(Object.values(Prisma.ContactScalarFieldEnum)),
    dayColumns: new Set(),
    bitColumns: new Set(['isPrimaryContact', 'doNotCall', 'isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Contact',
    specialSource: (key) => {
        if (key === 'communicationType') return { jsonArray: col(C, 'communicationTypeJson') };
        if (key === 'emailAddress') return { exists: anyEmail };
        return undefined;
    },
};

/** Any of the contact's email addresses (child rows) satisfies `predicate`. */
const anyEmail = (predicate: (value: Prisma.Sql) => Prisma.Sql) =>
    Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[EntityEmail] AS [e] WHERE [e].[contactId] = ${col(C, 'id')} AND ${predicate(Prisma.raw('[e].[email]'))})`;

/** A text column's value, NULL when it is empty (`filter(Boolean)` in the browser; a blank of spaces still counts). */
const nonEmpty = (expr: Prisma.Sql) => Prisma.sql`CASE WHEN DATALENGTH(${expr}) > 0 THEN ${expr} END`;

/**
 * A value of the contact's organization: matched by id, else by trimmed name (the oldest organization wins a name
 * tie, as the browser's Map did over the newest-first list). Only organizations the user may view count, as the
 * browser only knew those. '' when none matches. `value` is written against `[o]` and must not be NULL.
 */
function contactOrganizationValueExpr(user: AuthUser, value: Prisma.Sql): Prisma.Sql {
    const orgId = col(C, 'organizationId');
    const visible = Prisma.sql`[o].[isDeleted] = 0 AND ${accessScopeSql(user, 'organizations', 'o')}`;
    // Two seekable lookups (primary key, then the name index) instead of one OR that scans every organization.
    // '=' ignores trailing spaces; organization names are stored trimmed, so only the contact's side is trimmed.
    return Prisma.sql`ISNULL(
        (SELECT TOP 1 ${value} FROM [dbo].[Organization] AS [o] WHERE [o].[id] = ${orgId} AND ${visible}),
        ISNULL((SELECT TOP 1 ${value} FROM [dbo].[Organization] AS [o]
            WHERE [o].[organizationName] = LTRIM(RTRIM(${col(C, 'organizationName')})) AND ${visible}
            ORDER BY [o].[createdAt] ASC, [o].[id] DESC), ''))`;
}

/** The Location column (`useContactLocation`): the billing "City, State" of the contact's organization. */
export function contactLocationExpr(user: AuthUser): Prisma.Sql {
    return contactOrganizationValueExpr(
        user,
        Prisma.sql`CONCAT_WS(', ', ${nonEmpty(Prisma.raw('[o].[billingCity]'))}, ${nonEmpty(Prisma.raw('[o].[billingState]'))})`,
    );
}

/**
 * The Customer Type of the contact's organization (the Contact Search popup's Customer Type column, CRM-153), by the
 * same matching as the Location.
 */
export function contactCustomerTypeExpr(user: AuthUser): Prisma.Sql {
    return contactOrganizationValueExpr(user, Prisma.sql`ISNULL([o].[customerType], '')`);
}

// ── Pills ────────────────────────────────────────────────────────────────────

/** Quick view pills of the Contacts list (`'all'` = none). */
export const CONTACT_PILLS = ['primary', 'my_contacts', 'recently_added'] as const;

/** "Recently Added": created in the last 7 × 24 hours (a rolling window, as the list always counted it). */
export const RECENT_WINDOW_MS = 7 * 86_400_000;

export type ContactParts = ListParts<{ showNumber: boolean }>;

export function pillSql(pill: string, user: AuthUser): Prisma.Sql | null {
    switch (pill) {
        case 'primary':
            return Prisma.sql`${col(C, 'isPrimaryContact')} = 1`;
        case 'my_contacts':
            // One assignee per contact.
            return user.username ? Prisma.sql`${col(C, 'assignedTo')} = ${user.username}` : Prisma.sql`1 = 0`;
        case 'recently_added':
            return Prisma.sql`${col(C, 'createdAt')} >= ${new Date(Date.now() - RECENT_WINDOW_MS)}`;
        default:
            return null;
    }
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * The search box: a contact code prefix (`CON-12`) matches the code only. Anything else matches contains on the
 * name, organization, mobile, office phone, job title, every email address and (when numbers are shown) the code; a
 * phone number also matches its stored forms on the mobile / office phone.
 */
export function searchSql(search: string, parts: ContactParts): Prisma.Sql | null {
    const code = codeSearchPrefix(search, 'CON');
    if (code) return Prisma.sql`${col(C, 'contactCode')} LIKE ${`${escapeLike(code)}%`}`;
    const like = likeContains(search);
    const columns = ['name', 'organizationName', 'mobile', 'officePhone', 'designation'];
    if (parts.extra.showNumber) columns.push('contactCode');
    const contains = columns.map((c) => Prisma.sql`${col(C, c)} LIKE ${like}`);
    contains.push(anyEmail((value) => Prisma.sql`${value} LIKE ${like}`));
    const phone = phoneSearch(search);
    if (phone) {
        for (const p of [col(C, 'mobile'), col(C, 'officePhone')]) {
            contains.push(phone.kind === 'exact' ? Prisma.sql`${p} IN (${Prisma.join(phone.variants)})` : Prisma.sql`${p} LIKE ${likeContains(phone.digits)}`);
        }
    }
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

// ── Sort ─────────────────────────────────────────────────────────────────────

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/**
 * Custom number / amount fields sort by their value, not their text (built-in columns use the default rules). The
 * derived Location and Customer Type columns sort by their value.
 */
export function sortExprFor(sortBy: string, parts: Pick<ContactParts, 'configs' | 'user'>): Prisma.Sql | null {
    if (sortBy === 'location') return contactLocationExpr(parts.user);
    if (sortBy === 'organizationCustomerType') return contactCustomerTypeExpr(parts.user);
    const field = (parts.configs.fieldsByModule.contacts ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
    if (!field || field.isSystem || !NUMBER_TYPES.has(field.fieldType)) return null;
    const scalar = fieldScalar(CONTACT_SHAPE, field);
    return scalar ? numberOf(scalar) : null;
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/**
 * A list row: the contact DTO plus its server-computed Location and its organization's Customer Type (see
 * `contactLocationExpr`, `contactCustomerTypeExpr`).
 */
export type ContactListRow = ContactDto & { location: string; organizationCustomerType: string };

/** List rows for `ids` (in that order), with the derived columns; no access filter (the callers scope the ids). */
export async function contactRowsByIds(ids: string[], user: AuthUser): Promise<ContactListRow[]> {
    const derived = new Map<string, { location: string; organizationCustomerType: string }>();
    const rows = await loadRowsByIds(
        ids,
        async (chunk) => {
            const [found, located] = await Promise.all([
                prisma.contact.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: contactInclude }),
                prisma.$queryRaw<{ id: string; location: string | null; customerType: string | null }[]>(
                    Prisma.sql`SELECT ${col(C, 'id')} AS [id], ${contactLocationExpr(user)} AS [location], ${contactCustomerTypeExpr(user)} AS [customerType]
                        FROM [dbo].[Contact] AS [c] WHERE ${inJsonList(col(C, 'id'), chunk)}`,
                ),
            ]);
            for (const r of located) derived.set(r.id, { location: r.location ?? '', organizationCustomerType: r.customerType ?? '' });
            return found;
        },
        toContactDto,
    );
    return rows.map((r) => ({ ...r, location: '', organizationCustomerType: '', ...derived.get(r.id) }));
}

/** Filter key: the contact's organization is exactly one of the values (`in`). */
export const CONTACT_ORGANIZATION_FILTER = 'contactOrganization';

export const contactListQueries = createListQueries<ContactListRow, { showNumber: boolean }>({
    formModule: 'contacts',
    permissionModule: 'contacts',
    table: '[dbo].[Contact]',
    shape: CONTACT_SHAPE,
    pills: CONTACT_PILLS,
    pillSql,
    // No built-in cards: the cards only exist once an admin saves a scorecard (by its dropdown field).
    defaultGroupBy: 'designation',
    defaultSort: 'createdAt',
    sortExprFor,
    searchSql,
    // A record picker's search: the label that is or starts with the text first (CRM-496).
    searchRankSql: (search) => labelRankSql(col(C, 'name'), search),
    loadExtra: async () => ({ showNumber: (await shownNumberModules()).has('contact') }),
    extendFields: (fields, parts) => {
        // The Contact No. column's filter (documentNumberColumn: text on the number).
        if (!fields.has('contactCode')) fields.set('contactCode', textField('contactCode', { scalar: col(C, 'contactCode') }));
        // The Location column's filter (text on the organization's billing City, State).
        fields.set('location', textField('location', { scalar: contactLocationExpr(parts.user) }));
        // The Contact Search popup's Customer Type filter (the organization's, CRM-153).
        fields.set('organizationCustomerType', optionsField('organizationCustomerType', { scalar: contactCustomerTypeExpr(parts.user) }));
        // A Contact Search popup tied to a form's organization (CRM-244): that organization's contacts only, by exact
        // (trimmed, case-insensitive) name, unlike the popup's Organization Name filter, which matches contains.
        fields.set(CONTACT_ORGANIZATION_FILTER, optionsField(CONTACT_ORGANIZATION_FILTER, { scalar: col(C, 'organizationName') }));
    },
    rowsByIds: contactRowsByIds,
    // Contact pickers write the name; a name shared with someone who left resolves to the contact still in the job.
    resolver: {
        candidateSql: (value) => Prisma.sql`${col(C, 'name')} = ${value}`,
        labelOf: (row) => row.name,
        orderSql: () => Prisma.sql`CASE WHEN ${col(C, 'leftJob')} = 'Yes' THEN 1 ELSE 0 END`,
    },
});
