import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { normalizePlaceName } from '../../utils/cityMaster.js';
import { compareOrganizationNames } from '../../utils/organizationName.js';
import { parseStringArray } from '../../utils/mappers.js';
import { booleanQuery, csvQuery } from '../../validators/common.js';
import { organizationNameCandidates } from '../organizations/organization.listQuery.js';
import { opportunityDtoLabel } from '../opportunities/opportunity.listQuery.js';
import { accessLevel, buildAccessScopeWhere, type PermissionModule } from '../shared/accessControl.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';
import { businessToday } from '../../validators/notInPast.js';
import { OUT_OF_OFFICE_SELECT, outOfOfficeOf, type OutOfOfficeColumns, type OutOfOfficeDto } from '../preferences/preferences.dto.js';
import { ACTIVE_PRODUCT_STATUS } from '../products/product.validator.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { isListed, loadAssignScope, mayAssign } from '../assignment/assignmentPolicy.js';

/**
 * Data for the frontend's lookup modals and pickers (`LookupRecordMap`): compact projections of the big
 * entities (search + limit) and full lists of the small masters. Cached in Redis.
 *
 * Access (CRM-153): organizations, contacts and opportunities are the records the user may view in that module
 * (Admin › Roles, the same row scope as the module's list); a role without View there gets an empty list. Only a
 * user who sees every record (View = All) shares the cached unfiltered list. Products are the catalogue (no owner
 * column) and stay open to every signed-in user, as before. Lists that CRM writes change
 * (organizations, contacts, products, partner companies and their contacts, cities) are dropped by those writes
 * (`cache:lookups:<entity>*`, `cache:address-master:cities:*`) and read with `getOrSetGuarded`, so a list read while
 * a write commits is never cached; so does the user directory (company emails are edited on Admin › API Integrations).
 * Lists the CRM never writes (nature of calls, countries and states) only expire by TTL and use plain `getOrSet`.
 */

const ENTITY_TTL_SECONDS = 5 * 60;
const MASTER_TTL_SECONDS = 60 * 60;
const ADDRESS_MASTER_TTL_SECONDS = 24 * 60 * 60;

export const lookupQuerySchema = z.object({
    search: z.string().trim().max(100).optional().catch(undefined),
    limit: z.coerce.number().int().min(1).max(200).catch(50).default(50),
});

/** Live GSTIN / PAN duplicate check for the forms (see `findTaxIdHolders`). */
export const taxIdHoldersQuerySchema = z.object({
    owner: z.enum(['organization', 'partnerCompany', 'lead']),
    gstNumber: z.string().trim().max(15).optional(),
    panNumber: z.string().trim().max(10).optional(),
    excludeId: z.string().trim().max(64).optional(),
});

const withSearch =<T>(search: string | undefined, or: T[]) => (search ? { OR: or } : {});

// ── Users (CrmUser) ──────────────────────────────────────────────────────────

export interface CrmUserDto {
    id: string;
    name: string;
    username: string;
    department: string;
    role: string;
    email: string;
    status: 'Active' | 'Inactive';
    isGroupUser: boolean;
    onLeave: boolean;
    /** `/api/user-photos/<id>`, or null when the user has no profile photo. */
    photoUrl: string | null;
    /**
     * The user's out-of-office (My Profile › Notifications), null when unset or ended when the list was read. The
     * client decides whether it is active on the business day (the list is cached for minutes and loaded once).
     */
    outOfOffice: OutOfOfficeDto | null;
    /**
     * For the caller (assignment rules, SEC-07): whether they may pick this user as a record's Assigned To, and whether
     * their user pickers list this user. The list itself stays complete, so every stored username still shows a name.
     */
    assignable: boolean;
    listed: boolean;
}

export const usersQuerySchema = z.object({ includeInactive: booleanQuery });

/** A Users row as the user directory reads it. */
export interface CrmUserRow {
    id: number;
    username: string;
    fullName: string;
    department: string | null;
    role: string;
    email: string | null;
    isActive: boolean;
    isGroupUser: boolean;
    onLeave: boolean;
    photo: { id: string } | null;
    preference: OutOfOfficeColumns | null;
}

/** One user of the directory; `today` is the business day (`YYYY-MM-DD`) an ended out-of-office is dropped by. Pure. */
/** A user as every caller sees them; `lookupService.users` adds the caller's own `assignable` / `listed`. */
export type SharedCrmUserDto = Omit<CrmUserDto, 'assignable' | 'listed'>;

export function toCrmUserDto(user: CrmUserRow, today: string): SharedCrmUserDto {
    return {
        id: String(user.id),
        name: user.fullName || user.username,
        username: user.username,
        department: user.department ?? '',
        role: user.role,
        email: user.email ?? '',
        status: user.isActive ? 'Active' : 'Inactive',
        isGroupUser: user.isGroupUser,
        onLeave: user.onLeave,
        photoUrl: photoUrlOf(user.photo?.id),
        outOfOffice: outOfOfficeOf(user.preference, today),
    };
}

// ── Compact entity projections ───────────────────────────────────────────────

export interface OrganizationLookupDto {
    id: string;
    accountCode: string;
    organizationName: string;
    mailingName: string;
    tradeName: string;
    billingCity: string;
    billingState: string;
    customerType: string;
    accountStatus: string;
    gstNumber: string;
    assignedTo: string;
}

export interface ContactLookupDto {
    id: string;
    contactCode: string;
    name: string;
    organizationName: string;
    organizationId?: string;
    mobile: string;
    email: string;
    designation: string;
    assignedTo: string;
    /** 'Yes' when the contact left the organization (pickers don't offer them). */
    leftJob: string;
}

export interface ProductLookupDto {
    id: string;
    productCode: string;
    productName: string;
    productCategory: string;
    type: string;
    hsnCode: string;
    mrp: string;
    taxRate: string;
    description: string;
    status: string;
}

export interface OpportunityLookupDto {
    id: string;
    opportunityCode: string;
    opportunityName: string;
    /** How pickers show it (frontend `opportunityLabel`): name, else product categories, else organization. */
    label: string;
    productCategory: string[];
    organizationName: string;
    organizationId: string;
    contact: string;
    contactId: string;
    tallySerialNo: string;
    salesStage: string;
    assignedTo: string;
}

/** `match=name`: the search matches the record's label only (what a picker's suggestions show); default any column. */
const matchSchema = z.enum(['any', 'name']).catch('any').default('any');

export const organizationsLookupQuerySchema = lookupQuerySchema.extend({
    /** Customer Type(s), case-insensitive (`?customerType=Partner`, csv or repeated). */
    customerType: csvQuery,
    match: matchSchema,
    /**
     * After the names containing the search, organizations whose legal name is the same or similar (the browser's
     * `filterOrganizationOptions`: "abc private limited" also finds "ABC Pvt Ltd"). Implies `match=name`.
     */
    similar: booleanQuery,
});
export const contactsLookupQuerySchema = lookupQuerySchema.extend({
    organizationId: z.string().trim().max(50).optional(),
    /**
     * The organization's exact name (trimmed, case-insensitive). With `organizationId` too: the contacts linked by id
     * plus those tied to it by name only (no `organizationId`).
     */
    organizationName: z.string().trim().max(200).optional().catch(undefined),
    /** Leave out contacts who left their job (`leftJob = 'Yes'`), as the pickers do. */
    pickable: booleanQuery,
    match: matchSchema,
});
/**
 * Which contacts belong to the asked organization. With both an id and a name: the contacts linked to it by id, plus
 * the ones tied to it only by name (no `organizationId`, same name), as the forms' old browser fallback did. With
 * one of them, only that one ('=' on the name ignores trailing spaces and case through the collation).
 */
export function contactOrganizationWhere(organizationId?: string, organizationName?: string): Prisma.ContactWhereInput {
    if (organizationId && organizationName) return { OR: [{ organizationId }, { organizationId: null, organizationName }] };
    if (organizationId) return { organizationId };
    if (organizationName) return { organizationName };
    return {};
}
/** Most ids one `GET /lookups/products?ids=` takes. */
export const MAX_PRODUCT_LOOKUP_IDS = 100;
export const productsLookupQuerySchema = lookupQuerySchema.extend({
    productCategory: z.string().trim().max(100).optional(),
    /** Active products of any of these categories (csv): a line item's picker on a record with a Product Category (CRM-173). */
    productCategories: csvQuery,
    /** These products (csv, at most 100), whatever their status: labels / rates of the products already on a record. */
    // Its own list parser: the shared `csvQuery` stops at 50 items.
    ids: z
        .union([z.string(), z.array(z.string())])
        .transform((value) =>
            (Array.isArray(value) ? value : value.split(','))
                .map((id) => id.trim())
                .filter(Boolean)
                .slice(0, MAX_PRODUCT_LOOKUP_IDS),
        )
        .optional(),
    /** The product of this exact name (trimmed, case-insensitive), whatever its status. */
    name: z.string().trim().max(200).optional().catch(undefined),
    /** Search every live product, Active or Inactive (a list filter's options), instead of only what can be picked. */
    anyStatus: booleanQuery,
    match: matchSchema,
});
export const opportunitiesLookupQuerySchema = lookupQuerySchema.extend({
    organizationId: z.string().trim().max(50).optional(),
    /** Organization name contains (case-insensitive), as the opportunity picker's organization filter. */
    organizationName: z.string().trim().max(200).optional().catch(undefined),
    match: matchSchema,
});
export const partnerCompaniesQuerySchema = z.object({
    search: z.string().trim().max(100).optional().catch(undefined),
    limit: z.coerce.number().int().min(1).max(200).optional().catch(undefined),
});
export const partnerContactsQuerySchema = z.object({
    partnerCompany: z.string().trim().max(200).optional(),
    partnerCompanyId: z.string().trim().max(50).optional(),
    search: z.string().trim().max(100).optional().catch(undefined),
    limit: z.coerce.number().int().min(1).max(200).optional().catch(undefined),
});

/** Records of `module` the user may view, as a Prisma `where` part (AND it). */
const scopeOf = (user: AuthUser, module: PermissionModule) => buildAccessScopeWhere(user, 'assignedTo', module, 'view');
/** Whether the user sees every record of `module` (and so may share the cached unfiltered list). */
const seesAll = (user: AuthUser, module: PermissionModule) => accessLevel(user, module, 'view') === 'all';
export const addressMasterQuerySchema = z.object({
    country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, { message: 'country must be an ISO 3166-1 alpha-2 code.' }).optional(),
});

export const citiesQuerySchema = z.object({
    country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, { message: 'country must be an ISO 3166-1 alpha-2 code.' }),
    /** ISO 3166-2 code ('IN-DL'); narrows to that state's cities. */
    state: z.string().trim().toUpperCase().regex(/^[A-Z]{2}-[A-Z0-9]{1,6}$/).optional().catch(undefined),
    search: z.string().trim().max(100).optional().catch(undefined),
    limit: z.coerce.number().int().min(1).max(100).catch(20).default(20),
});

/** Biggest cities first (SQL Server sorts NULL populations last in DESC), then alphabetically. */
const BY_SIZE_THEN_NAME: Prisma.CityOrderByWithRelationInput[] = [{ population: 'desc' }, { searchName: 'asc' }];

/** One city of the list address forms pick from. */
export interface CityLookupDto {
    id: number;
    cityName: string;
    /** ISO 3166-2 code of the city's state ('' when unknown), so a pick can fill in an empty state. */
    subdivisionCode: string;
}

/**
 * Drops the cached user lists (pickers, assignee names). Call after a write to a user's name, photo or out-of-office
 * commits.
 */
export function invalidateUserLookupCaches(): Promise<void> {
    return cacheService.invalidatePattern(`${CACHE_KEYS.lookups('users')}:*`);
}

function toOrganizationLookupDto(o: Prisma.OrganizationGetPayload<object>): OrganizationLookupDto {
    return {
        id: o.id,
        accountCode: o.accountCode,
        organizationName: o.organizationName,
        mailingName: o.mailingName ?? '',
        tradeName: o.tradeName ?? '',
        billingCity: o.billingCity ?? '',
        billingState: o.billingState ?? '',
        customerType: o.customerType ?? '',
        accountStatus: o.accountStatus,
        gstNumber: o.gstNumber ?? '',
        assignedTo: o.assignedTo ?? '',
    };
}

/** Every user (or the active ones) as the pickers show them, cached for all callers; the per-caller flags come after. */
function cachedUsers(includeInactive: boolean | undefined): Promise<SharedCrmUserDto[]> {
    // Guarded: My Profile edits change a user's name, photo and out-of-office (invalidateUserLookupCaches), and Admin › API
    // Integrations › People changes users' emails (users/userEmail.service.ts drops `cache:lookups:users*`), so a
    // list read while either write commits is not cached. Sign-in only sets lastLoginAt.
    return cacheService.getOrSetGuarded(CACHE_KEYS.lookups(`users:${includeInactive ? 'all' : 'active'}`), ENTITY_TTL_SECONDS, async () => {
        const rows = await prisma.user.findMany({
            where: includeInactive ? {} : { isActive: true },
            orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
            // Only the photo's id (for its URL), never the bytes; the out-of-office columns of the user's preferences.
            include: { photo: { select: { id: true } }, preference: { select: OUT_OF_OFFICE_SELECT } },
        });
        const today = businessToday();
        return rows.map((user) => toCrmUserDto(user, today));
    });
}

export const lookupService = {
    /** The user directory without the caller's flags (names for server-side rendering, e.g. merge fields). */
    async directory(query: unknown): Promise<SharedCrmUserDto[]> {
        return cachedUsers(usersQuerySchema.parse(query ?? {}).includeInactive);
    },

    async users(query: unknown, user: AuthUser): Promise<CrmUserDto[]> {
        const { includeInactive } = usersQuerySchema.parse(query ?? {});
        const [rows, scope] = await Promise.all([cachedUsers(includeInactive), loadAssignScope(user, { lenient: true })]);
        return rows.map((row) => ({ ...row, assignable: mayAssign(scope, row.username), listed: isListed(scope, row.username) }));
    },

    async organizations(query: unknown, user: AuthUser): Promise<OrganizationLookupDto[]> {
        const { search, limit, customerType, match, similar } = organizationsLookupQuerySchema.parse(query ?? {});
        const nameOnly = match === 'name' || Boolean(similar);
        const where: Prisma.OrganizationWhereInput = {
            isDeleted: false,
            AND: [
                scopeOf(user, 'organizations'),
                customerType?.length ? { customerType: { in: customerType } } : {},
                search
                    ? nameOnly
                        ? { organizationName: { contains: search } }
                        : {
                              OR: [
                                  { organizationName: { contains: search } },
                                  { accountCode: { contains: search } },
                                  { tradeName: { contains: search } },
                                  { gstNumber: { contains: search } },
                                  { billingCity: { contains: search } },
                              ],
                          }
                    : {},
            ],
        };
        const load = async () => {
            const rows = await prisma.organization.findMany({ where, orderBy: { organizationName: 'asc' }, take: limit });
            if (!similar || !search || rows.length >= limit) return rows.map(toOrganizationLookupDto);
            // Then the same / similar legal names that don't contain the text, closest first.
            const scope = Prisma.sql`[o].[isDeleted] = 0 AND ${accessScopeSql(user, 'organizations', 'o')}${
                customerType?.length ? Prisma.sql` AND [o].[customerType] IN (${Prisma.join(customerType)})` : Prisma.empty
            }`;
            const have = new Set(rows.map((r) => r.id));
            const q = search.toLowerCase();
            const close = (await organizationNameCandidates(search, scope))
                .filter((c) => !have.has(c.id) && !c.organizationName.toLowerCase().includes(q))
                .map((c) => ({ id: c.id, ...compareOrganizationNames(search, c.organizationName) }))
                .filter((c) => c.matchKind !== 'none')
                .sort((a, b) => b.score - a.score)
                .slice(0, limit - rows.length);
            const extra = close.length ? await prisma.organization.findMany({ where: { id: { in: close.map((c) => c.id) } } }) : [];
            const byId = new Map(extra.map((r) => [r.id, r]));
            return [...rows, ...close.map((c) => byId.get(c.id)).filter((r): r is NonNullable<typeof r> => Boolean(r))].map(toOrganizationLookupDto);
        };
        // Only the unfiltered list of a user who sees every organization is cached; searches are cheap and too varied.
        const cacheable = !search && !customerType?.length && seesAll(user, 'organizations');
        return cacheable ? cacheService.getOrSetGuarded(CACHE_KEYS.lookups(`organizations:${limit}`), ENTITY_TTL_SECONDS, load) : load();
    },

    async contacts(query: unknown, user: AuthUser): Promise<ContactLookupDto[]> {
        const { search, limit, organizationId, organizationName, pickable, match } = contactsLookupQuerySchema.parse(query ?? {});
        const load = async () => {
            const where: Prisma.ContactWhereInput = {
                isDeleted: false,
                AND: [
                    scopeOf(user, 'contacts'),
                    contactOrganizationWhere(organizationId, organizationName),
                    pickable ? { NOT: { leftJob: 'Yes' } } : {},
                    search
                        ? match === 'name'
                            ? { name: { contains: search } }
                            : {
                                  OR: [
                                      { name: { contains: search } },
                                      { contactCode: { contains: search } },
                                      { mobile: { contains: search } },
                                      { organizationName: { contains: search } },
                                      { emailAddress: { some: { email: { contains: search } } } },
                                  ],
                              }
                        : {},
                ],
            };
            const rows = await prisma.contact.findMany({
                where,
                include: { emailAddress: { orderBy: { sortOrder: 'asc' } } },
                orderBy: { name: 'asc' },
                take: limit,
            });
            return rows.map((c) => ({
                id: c.id,
                contactCode: c.contactCode,
                name: c.name,
                organizationName: c.organizationName,
                organizationId: c.organizationId ?? undefined,
                mobile: c.mobile,
                email: (c.emailAddress.find((e) => e.isPrimary) ?? c.emailAddress[0])?.email ?? '',
                designation: c.designation ?? '',
                assignedTo: c.assignedTo,
                leftJob: c.leftJob ?? 'No',
            }));
        };
        const cacheable = !search && !organizationId && !organizationName && !pickable && seesAll(user, 'contacts');
        return cacheable ? cacheService.getOrSetGuarded(CACHE_KEYS.lookups(`contacts:${limit}`), ENTITY_TTL_SECONDS, load) : load();
    },

    /** Opportunities the user may view (never cached: always narrowed by the user's scope or a search). */
    async opportunities(query: unknown, user: AuthUser): Promise<OpportunityLookupDto[]> {
        const { search, limit, organizationId, organizationName, match } = opportunitiesLookupQuerySchema.parse(query ?? {});
        const nameless: Prisma.OpportunityWhereInput = { OR: [{ opportunityName: null }, { opportunityName: '' }] };
        const where: Prisma.OpportunityWhereInput = {
            isDeleted: false,
            AND: [
                scopeOf(user, 'opportunities'),
                organizationId ? { organizationId } : {},
                organizationName ? { organizationName: { contains: organizationName } } : {},
                search
                    ? match === 'name'
                        ? {
                              // The label: the name, else (nameless) the product categories or the organization.
                              OR: [
                                  { opportunityName: { contains: search } },
                                  { AND: [nameless, { OR: [{ productCategoryJson: { contains: search } }, { organizationName: { contains: search } }] }] },
                              ],
                          }
                        : {
                              OR: [
                                  { opportunityName: { contains: search } },
                                  { opportunityCode: { contains: search } },
                                  { organizationName: { contains: search } },
                                  { contact: { contains: search } },
                                  { productCategoryJson: { contains: search } },
                              ],
                          }
                    : {},
            ],
        };
        const rows = await prisma.opportunity.findMany({
            where,
            select: {
                id: true,
                opportunityCode: true,
                opportunityName: true,
                productCategoryJson: true,
                organizationName: true,
                organizationId: true,
                contact: true,
                contactId: true,
                tallySerialNo: true,
                salesStage: true,
                assignedTo: true,
            },
            // Newest first, as the opportunity list (and so the old in-browser suggestions) ordered them.
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            take: limit,
        });
        return rows.map((o) => {
            const productCategory = parseStringArray(o.productCategoryJson);
            const opportunityName = o.opportunityName ?? '';
            return {
                id: o.id,
                opportunityCode: o.opportunityCode,
                opportunityName,
                label: opportunityDtoLabel({ opportunityName, productCategory, organizationName: o.organizationName ?? '' }),
                productCategory,
                organizationName: o.organizationName ?? '',
                organizationId: o.organizationId ?? '',
                contact: o.contact ?? '',
                contactId: o.contactId ?? '',
                tallySerialNo: o.tallySerialNo ?? '',
                salesStage: o.salesStage ?? '',
                assignedTo: o.assignedTo ?? '',
            };
        });
    },

    async products(query: unknown): Promise<ProductLookupDto[]> {
        const { search, limit, productCategory, productCategories, ids, name, match, anyStatus } = productsLookupQuerySchema.parse(query ?? {});
        // Products already on a record (ids), a typed name or `anyStatus`: any status. Otherwise only what can be picked.
        const byKey = Boolean(ids?.length || name || anyStatus);
        const load = async () => {
            const where: Prisma.ProductWhereInput = {
                isDeleted: false,
                // Only Active products can be picked (line items keep an inactive product they already have).
                ...(byKey ? {} : { status: ACTIVE_PRODUCT_STATUS }),
                ...(ids?.length ? { id: { in: ids } } : {}),
                ...(name ? { productName: name } : {}),
                ...(productCategory ? { productCategory } : {}),
                ...(productCategories?.length ? { productCategory: { in: productCategories } } : {}),
                ...withSearch(
                    search,
                    match === 'name'
                        ? [{ productName: { contains: search } }]
                        : [
                              { productName: { contains: search } },
                              { productCode: { contains: search } },
                              { productCategory: { contains: search } },
                              { hsnCode: { contains: search } },
                          ],
                ),
            };
            const rows = await prisma.product.findMany({
                where,
                orderBy: { productName: 'asc' },
                // Every asked-for id comes back (at most 100), whatever `limit` says.
                take: ids?.length ? Math.max(limit, ids.length) : limit,
            });
            return rows.map((p) => ({
                id: p.id,
                productCode: p.productCode,
                productName: p.productName,
                productCategory: p.productCategory ?? '',
                type: p.type ?? '',
                hsnCode: p.hsnCode ?? '',
                mrp: p.mrp?.toString() ?? '',
                taxRate: p.taxRate ?? '',
                description: p.description ?? '',
                status: p.status,
            }));
        };
        return search || productCategory || productCategories?.length || byKey ? load() : cacheService.getOrSetGuarded(CACHE_KEYS.lookups(`products:${limit}`), ENTITY_TTL_SECONDS, load);
    },

    /** `NatureOfCallItem[]` (active entries). */
    async natureOfCalls() {
        // Plain getOrSet: a seeded master with no write path in the CRM, so only its TTL (and the seed) drops it.
        return cacheService.getOrSet(CACHE_KEYS.lookups('nature-of-calls'), MASTER_TTL_SECONDS, () =>
            prisma.natureOfCall.findMany({
                where: { isActive: true },
                select: { id: true, name: true, priority: true },
                orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            }),
        );
    },

    /**
     * `PartnerCompany[]` (active). `?search` (partner name contains, case-insensitive) and `?limit` narrow it; without
     * them the whole (small, cached) master, as before.
     */
    async partnerCompanies(query?: unknown) {
        const { search, limit } = partnerCompaniesQuerySchema.parse(query ?? {});
        const all = await this.allPartnerCompanies();
        const q = search?.toLowerCase();
        const matched = q ? all.filter((p) => p.partnerName.toLowerCase().includes(q)) : all;
        return limit ? matched.slice(0, limit) : matched;
    },

    /** The cached active partner companies. */
    async allPartnerCompanies() {
        return cacheService.getOrSetGuarded(CACHE_KEYS.lookups('partner-companies'), MASTER_TTL_SECONDS, async () => {
            const rows = await prisma.partnerCompany.findMany({ where: { isActive: true, isDeleted: false }, orderBy: { partnerName: 'asc' } });
            return rows.map((p) => ({
                id: p.id,
                partnerName: p.partnerName,
                natureOfPartner: p.natureOfPartner ?? '',
                officePhone: p.officePhone ?? '',
                email: p.email ?? '',
                city: p.city ?? '',
                billingCountry: p.billingCountry ?? '',
                assignedTo: p.assignedTo ?? '',
                createdAt: p.createdAt.toISOString(),
            }));
        });
    },

    /**
     * `PartnerCompanyContact[]` (active), optionally for one partner company (by name or id), `?search` (name, mobile
     * or email contains, case-insensitive) and `?limit`.
     */
    async partnerContacts(query: unknown) {
        const { partnerCompany, partnerCompanyId, search, limit } = partnerContactsQuerySchema.parse(query ?? {});
        // v2 key: the rows gained partnerCompanyId (an older cached list without it is never read).
        const all = await cacheService.getOrSetGuarded(CACHE_KEYS.lookups('partner-contacts:v2'), MASTER_TTL_SECONDS, async () => {
            const rows = await prisma.partnerCompanyContact.findMany({
                where: { isActive: true, partnerCompany: { isActive: true, isDeleted: false } },
                include: { partnerCompany: { select: { partnerName: true } } },
                orderBy: { name: 'asc' },
            });
            return rows.map((c) => ({
                id: c.id,
                name: c.name,
                designation: c.designation ?? '',
                partnerCompany: c.partnerCompany.partnerName,
                partnerCompanyId: c.partnerCompanyId,
                mobile: c.mobile ?? '',
                officePhone: c.officePhone ?? undefined,
                email: c.email ?? '',
                location: c.location ?? '',
            }));
        });
        const target = partnerCompany?.toLowerCase();
        const q = search?.toLowerCase();
        const matched = all.filter(
            (c) =>
                (!target || c.partnerCompany.toLowerCase() === target) &&
                (!partnerCompanyId || c.partnerCompanyId === partnerCompanyId) &&
                (!q || [c.name, c.mobile, c.email].some((v) => (v ?? '').toLowerCase().includes(q))),
        );
        return limit ? matched.slice(0, limit) : matched;
    },

    /** ISO 3166 countries and subdivisions (`CountryMasterItem` / `StateRegionMasterItem`); `?country=IN` narrows subdivisions. */
    async addressMaster(query: unknown) {
        const { country } = addressMasterQuerySchema.parse(query ?? {});
        const key = country ? `${CACHE_KEYS.addressMaster}:${country}` : CACHE_KEYS.addressMaster;
        // Plain getOrSet: ISO countries and subdivisions are seeded reference data the CRM never writes (only cities
        // are edited, under their own keys), so only the TTL expires these.
        return cacheService.getOrSet(key, ADDRESS_MASTER_TTL_SECONDS, async () => {
            const [countries, subdivisions] = await Promise.all([
                prisma.country.findMany({ orderBy: { countryName: 'asc' } }),
                prisma.subdivision.findMany({
                    where: country ? { countryIso2: country } : {},
                    include: { country: { select: { countryName: true } } },
                    orderBy: [{ countryIso2: 'asc' }, { subdivisionName: 'asc' }],
                }),
            ]);
            return {
                countries: countries.map((c) => ({ countryName: c.countryName, iso2Code: c.iso2Code, iso3Code: c.iso3Code, numericCode: c.numericCode })),
                subdivisions: subdivisions.map((s) => ({
                    countryName: s.country.countryName,
                    countryIso2: s.countryIso2,
                    subdivisionCode: s.subdivisionCode,
                    subdivisionName: s.subdivisionName,
                    subdivisionType: s.subdivisionType,
                })),
            };
        });
    },

    /**
     * The cities address forms offer for a country (and optionally a state), diacritic/case-insensitive: names starting with the
     * search come first, then names containing it, each biggest first. Without a search, a state's biggest cities
     * (cached); a country-wide list without a search is empty.
     */
    async cities(query: unknown): Promise<CityLookupDto[]> {
        const { country, state, search, limit } = citiesQuerySchema.parse(query ?? {});
        const term = normalizePlaceName(search);
        if (!term && !state) return [];

        // Cities an admin removed stay in the table (hidden) but are never offered.
        const scope: Prisma.CityWhereInput = { isHidden: false, ...(state ? { subdivisionCode: state } : { countryIso2: country }) };
        const select = { id: true, cityName: true, subdivisionCode: true } as const;
        const toDto = (rows: { id: number; cityName: string; subdivisionCode: string | null }[]) =>
            rows.map((c) => ({ id: c.id, cityName: c.cityName, subdivisionCode: c.subdivisionCode ?? '' }));

        if (!term) {
            return cacheService.getOrSetGuarded(`${CACHE_KEYS.addressMaster}:cities:${state}:${limit}`, ADDRESS_MASTER_TTL_SECONDS, async () =>
                toDto(await prisma.city.findMany({ where: scope, select, orderBy: BY_SIZE_THEN_NAME, take: limit })),
            );
        }

        // Prefix matches use the (scope, searchName) index; the contains pass only runs when they don't fill the list.
        const prefix = await prisma.city.findMany({
            where: { ...scope, searchName: { startsWith: term } },
            select,
            orderBy: BY_SIZE_THEN_NAME,
            take: limit,
        });
        if (prefix.length >= limit) return toDto(prefix);
        const contains = await prisma.city.findMany({
            where: { ...scope, searchName: { contains: term }, NOT: { searchName: { startsWith: term } } },
            select,
            orderBy: BY_SIZE_THEN_NAME,
            take: limit - prefix.length,
        });
        return toDto([...prefix, ...contains]);
    },
};
