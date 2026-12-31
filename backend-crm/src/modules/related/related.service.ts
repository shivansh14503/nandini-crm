import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { contactListQueries } from '../contacts/contact.listQuery.js';
import { contractListQueries } from '../contracts/contract.listQuery.js';
import { leadListQueries } from '../leads/lead.listQuery.js';
import { opportunityListQueries } from '../opportunities/opportunity.listQuery.js';
import { organizationListQueries } from '../organizations/organization.listQuery.js';
import { productListQueries, productRowsByIds } from '../products/product.listQuery.js';
import { ACTIVE_PRODUCT_STATUS, INACTIVE_PRODUCT_STATUS, isActiveProductStatus } from '../products/product.validator.js';
import type { ProductDto } from '../products/product.mapper.js';
import { quotationListQueries } from '../quotations/quotation.listQuery.js';
import { referralListQueries } from '../referrals/referral.listQuery.js';
import { subOpportunityListQueries } from '../sub-opportunities/subOpportunity.listQuery.js';
import { subOpportunityService } from '../sub-opportunities/subOpportunity.service.js';
import { ticketListQueries } from '../tickets/ticket.listQuery.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { canDo, type AccessAction, type PermissionModule } from '../shared/accessControl.js';
import { col, inJsonList } from '../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';
import { MAX_ROWS_BY_IDS } from '../shared/listQuery/listEngine.js';
import { MAX_PAGE_SIZE, MAX_SEARCH_LENGTH } from '../../utils/pagination.js';

/**
 * The Related tab of a record drawer (frontend `relatedModules.config.tsx`, CRM-153): for one record, how many records
 * of each related module are linked to it, and those records page by page, without the browser downloading whole
 * tables to match them.
 *
 * The matching mirrors what the drawer showed: `useRelatedDatasets` loaded each module's GET list narrowed by the
 * record's link (organizationId, contactId, opportunityId, a line item's productId) when it had one, and
 * `resolveRelatedRecordsForModule` then matched those rows (links first, else the legacy name fallbacks). Both steps
 * are reproduced here as one SQL predicate per module, so the badge counts and rows stay the same. Every related
 * module is limited to the records the user may view there (its list's row scope); a module the role can't view
 * counts 0 (`allowed: false`), as its 403 did.
 */

export const RELATED_ENTITY_TYPES = ['organization', 'contact', 'lead', 'opportunity', 'sub-opportunity', 'product', 'quotation', 'ticket', 'contract', 'referral'] as const;
export type RelatedEntityType = (typeof RELATED_ENTITY_TYPES)[number];

export const RELATED_MODULES = ['contacts', 'opportunities', 'sub_opportunities', 'quotations', 'leads', 'organizations', 'member_organizations', 'customers', 'products', 'tickets', 'contracts'] as const;
export type RelatedModuleKey = (typeof RELATED_MODULES)[number];

/** The related modules each entity's Related tab lists (`getRelatedModulesForEntity`; activities / history have their own endpoints). */
export const RELATED_MODULES_OF: Record<RelatedEntityType, readonly RelatedModuleKey[]> = {
    // Member Organizations: the organizations whose Member Of is this one (CRM-303). Customers: the organizations its
    // converted leads named it as Partner Company for (CRM-659).
    organization: ['tickets', 'contacts', 'contracts', 'leads', 'opportunities', 'member_organizations', 'customers', 'products', 'quotations'],
    // Leads: the leads whose conversion created or linked this contact / opportunity (CRM-493).
    contact: ['tickets', 'contracts', 'organizations', 'opportunities', 'quotations', 'leads'],
    // A lead lists what Convert Lead created or linked for it (CRM-386).
    lead: ['organizations', 'contacts', 'opportunities'],
    // Sub-opportunities: the parts it is billed in (CRM-621).
    opportunity: ['quotations', 'sub_opportunities', 'contracts', 'contacts', 'organizations', 'products', 'leads'],
    // A sub-opportunity (CRM-660): its own organization, contact (the parent's details) and the products on its own
    // lines; the quotations, contracts and leads of its parent opportunity, as it has none of its own.
    'sub-opportunity': ['quotations', 'contracts', 'contacts', 'organizations', 'products', 'leads'],
    quotation: ['products', 'opportunities', 'organizations', 'contacts'],
    ticket: ['organizations', 'contacts'],
    contract: ['organizations', 'contacts', 'opportunities'],
    product: ['quotations', 'opportunities', 'organizations'],
    // Customers: the organizations its converted leads named it Referred By for (CRM-659).
    referral: ['customers'],
};

type AnyQueries = {
    alias: string;
    permissionModule: PermissionModule;
    rows: (body: unknown, user: AuthUser) => Promise<unknown[]>;
    fullRows: (body: unknown, user: AuthUser, action?: AccessAction) => Promise<unknown[]>;
    pageWhere: (where: Prisma.Sql, body: unknown, user: AuthUser) => Promise<PaginatedResult<unknown>>;
    countWhere: (where: Prisma.Sql, user: AuthUser) => Promise<number>;
};

const ENTITY_QUERIES: Record<RelatedEntityType, AnyQueries> = {
    organization: organizationListQueries,
    contact: contactListQueries,
    lead: leadListQueries,
    opportunity: opportunityListQueries,
    'sub-opportunity': subOpportunityListQueries,
    product: productListQueries,
    quotation: quotationListQueries,
    ticket: ticketListQueries,
    contract: contractListQueries,
    referral: referralListQueries,
};

const MODULE_QUERIES: Record<Exclude<RelatedModuleKey, 'products'>, AnyQueries> = {
    contacts: contactListQueries,
    opportunities: opportunityListQueries,
    sub_opportunities: subOpportunityListQueries,
    quotations: quotationListQueries,
    leads: leadListQueries,
    organizations: organizationListQueries,
    member_organizations: organizationListQueries,
    customers: organizationListQueries,
    tickets: ticketListQueries,
    contracts: contractListQueries,
};

// ── The record's links (`extractEntityContext`) ─────────────────────────────

interface LineItemRef {
    id?: string;
    productId?: string;
    productName?: string;
    [key: string]: unknown;
}

/** What the matching reads from the record (names lowercased and trimmed, as the browser compared them). */
export interface RelatedContext {
    entityType: RelatedEntityType;
    recordId: string;
    title: string;
    orgId: string;
    orgName: string;
    contactId: string;
    contactName: string;
    oppId: string;
    oppCode: string;
    productId: string;
    productName: string;
    lineItems: LineItemRef[];
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const lower = (v: unknown) => str(v).trim().toLowerCase();

/** Server twin of the drawer's `extractEntityContext` (entity type known, no parent title override). Pure. */
export function relatedContextOf(entityType: RelatedEntityType, record: Record<string, unknown>): RelatedContext {
    const recordId = str(record.id).trim();
    // A lead links only to the organization, contact and opportunity its conversion created or picked (CRM-386):
    // by id, never by a name it shares with other records.
    if (entityType === 'lead') {
        return {
            entityType,
            recordId,
            title: str(record.organizationName || record.name).trim(),
            orgId: str(record.convertedOrganizationId).trim(),
            orgName: '',
            contactId: str(record.convertedContactId).trim(),
            contactName: '',
            oppId: str(record.convertedOpportunityId).trim(),
            oppCode: '',
            productId: '',
            productName: '',
            lineItems: [],
        };
    }
    // A referral links only to the leads that name it as Referred By (CRM-659).
    if (entityType === 'referral') {
        return {
            entityType,
            recordId,
            title: str(record.name).trim(),
            orgId: '',
            orgName: '',
            contactId: '',
            contactName: '',
            oppId: '',
            oppCode: '',
            productId: '',
            productName: '',
            lineItems: [],
        };
    }
    // A sub-opportunity (CRM-660): the organization and contact of the details it shows (its parent's, frozen once
    // Closed Won), its own lines, and its parent opportunity, whose quotations, contracts and leads it lists.
    if (entityType === 'sub-opportunity') {
        const details = record.details && typeof record.details === 'object' ? (record.details as Record<string, unknown>) : {};
        return {
            entityType,
            recordId,
            title: str(details.organizationName || record.subOpportunityCode).trim(),
            orgId: str(record.organizationId).trim(),
            orgName: lower(details.organizationName),
            contactId: str(record.contactId).trim(),
            contactName: lower(details.contact),
            oppId: str(record.opportunityId).trim(),
            oppCode: lower(record.opportunityCode),
            productId: '',
            productName: '',
            lineItems: Array.isArray(record.lineItems) ? (record.lineItems as LineItemRef[]) : [],
        };
    }
    const title = str(record.organizationName || record.name || record.productName || record.quotationCode || record.opportunityCode).trim();
    const isOrg = entityType === 'organization';
    const isContact = entityType === 'contact';
    const isOpp = entityType === 'opportunity';
    const isProduct = entityType === 'product';
    const orgName = lower(record.organizationName || (isOrg ? title : ''));
    return {
        entityType,
        recordId,
        title,
        orgId: str(record.organizationId || (isOrg ? recordId : '')).trim(),
        orgName: orgName || title.toLowerCase(),
        contactId: str(record.contactId || (isContact ? recordId : '')).trim(),
        contactName: lower(record.contact || (isContact ? record.name || title : '')),
        oppId: str(record.opportunityId || (isOpp ? recordId : '')).trim(),
        oppCode: lower(record.opportunityCode),
        productId: isProduct ? recordId : '',
        productName: lower(record.productName || (isProduct ? title : '')),
        lineItems: Array.isArray(record.lineItems) ? (record.lineItems as LineItemRef[]) : [],
    };
}

// ── Predicates ───────────────────────────────────────────────────────────────

const NONE = Prisma.sql`1 = 0`;
/** A text column equal to an already lowercased, trimmed value (the collation is case-insensitive). */
const sameText = (a: string, column: string, value: string) => (value ? Prisma.sql`LTRIM(RTRIM(${col(a, column)})) = ${value}` : null);
const sameId = (a: string, column: string, value: string) => (value ? Prisma.sql`${col(a, column)} = ${value}` : null);

/** A line item of the record (`table` keyed by `fk`) holds the product (the GET lists' `productId` filter). */
const hasLineItemProduct = (a: string, table: 'OpportunityLineItem' | 'QuotationLineItem', fk: 'opportunityId' | 'quotationId', productId: string) =>
    Prisma.sql`EXISTS (SELECT 1 FROM ${Prisma.raw(`[dbo].[${table}]`)} AS [li] WHERE ${Prisma.raw(`[li].[${fk}]`)} = ${col(a, 'id')} AND [li].[productId] = ${productId})`;

/**
 * Which records of `module` are related to the record, as SQL against the module's alias (live and access are added
 * by the engine). Null when the drawer doesn't list that module for this entity. Exported for tests.
 */
export function relatedWhere(module: Exclude<RelatedModuleKey, 'products'>, ctx: RelatedContext, user: AuthUser): Prisma.Sql | null {
    const e = ctx.entityType;
    if (!RELATED_MODULES_OF[e].includes(module)) return null;
    if (e === 'lead') {
        // The converted lead's own records (CRM-386); nothing before it is converted.
        const id = module === 'organizations' ? ctx.orgId : module === 'contacts' ? ctx.contactId : ctx.oppId;
        return sameId(module === 'contacts' ? 'c' : 'o', 'id', id) ?? NONE;
    }
    switch (module) {
        case 'contacts': {
            const a = 'c';
            // An organization lists its contacts. Any other record only the contact it is linked to, never the rest of
            // its organization's (CRM-591); a record saved without the link finds it by name within its organization.
            if (e === 'organization') return sameId(a, 'organizationId', ctx.orgId) ?? sameText(a, 'organizationName', ctx.orgName) ?? NONE;
            const byId = sameId(a, 'id', ctx.contactId);
            if (byId) return byId;
            const byName = sameText(a, 'name', ctx.contactName);
            if (!byName) return NONE;
            const inOrg = sameId(a, 'organizationId', ctx.orgId) ?? sameText(a, 'organizationName', ctx.orgName);
            return inOrg ? Prisma.sql`(${byName} AND ${inOrg})` : byName;
        }
        case 'opportunities': {
            const a = 'o';
            if (e === 'contact') return ctx.contactId ? Prisma.sql`${col(a, 'contactId')} = ${ctx.contactId}` : NONE;
            if (e === 'product') return ctx.productId ? hasLineItemProduct(a, 'OpportunityLineItem', 'opportunityId', ctx.productId) : NONE;
            // A quotation or contract belongs to one opportunity: only that one, never the organization's others
            // (CRM-590). A quotation saved without the link still finds it by its number.
            if (e === 'quotation' || e === 'contract') {
                return sameId(a, 'id', ctx.oppId) ?? (e === 'quotation' ? sameText(a, 'opportunityCode', ctx.oppCode) : null) ?? NONE;
            }
            if (ctx.orgId) return Prisma.sql`${col(a, 'organizationId')} = ${ctx.orgId}`;
            return sameText(a, 'organizationName', ctx.orgName) ?? NONE;
        }
        case 'quotations': {
            const a = 'q';
            if (e === 'opportunity') return ctx.recordId ? Prisma.sql`${col(a, 'opportunityId')} = ${ctx.recordId}` : NONE;
            // A sub-opportunity's: its parent opportunity's (none are made from a sub-opportunity).
            if (e === 'sub-opportunity') return sameId(a, 'opportunityId', ctx.oppId) ?? NONE;
            if (e === 'contact') return ctx.contactId ? Prisma.sql`${col(a, 'contactId')} = ${ctx.contactId}` : NONE;
            if (e === 'product') return ctx.productId ? hasLineItemProduct(a, 'QuotationLineItem', 'quotationId', ctx.productId) : NONE;
            return ctx.orgId ? Prisma.sql`${col(a, 'organizationId')} = ${ctx.orgId}` : NONE;
        }
        case 'leads': {
            const a = 'l';
            // A contact's / opportunity's leads: the converted leads that created or linked it (CRM-493), by id only.
            if (e === 'contact') return sameId(a, 'convertedContactId', ctx.recordId) ?? NONE;
            if (e === 'opportunity') return sameId(a, 'convertedOpportunityId', ctx.recordId) ?? NONE;
            // A sub-opportunity's: the leads of its parent opportunity.
            if (e === 'sub-opportunity') return sameId(a, 'convertedOpportunityId', ctx.oppId) ?? NONE;
            // An organization's: the leads converted into it, never unconverted leads that only share its name (CRM-591).
            return sameId(a, 'convertedOrganizationId', ctx.recordId) ?? NONE;
        }
        case 'organizations': {
            const a = 'o';
            if (e === 'product') {
                if (!ctx.productId) return NONE;
                // Organizations of the quotations and opportunities with the product that the user may see.
                const quotes = Prisma.sql`FROM [dbo].[Quotation] AS [q] WHERE [q].[isDeleted] = 0 AND ${accessScopeSql(user, 'quotations', 'q')}
                    AND EXISTS (SELECT 1 FROM [dbo].[QuotationLineItem] AS [li] WHERE [li].[quotationId] = [q].[id] AND [li].[productId] = ${ctx.productId})`;
                const opps = Prisma.sql`FROM [dbo].[Opportunity] AS [op] WHERE [op].[isDeleted] = 0 AND ${accessScopeSql(user, 'opportunities', 'op')}
                    AND EXISTS (SELECT 1 FROM [dbo].[OpportunityLineItem] AS [li] WHERE [li].[opportunityId] = [op].[id] AND [li].[productId] = ${ctx.productId})`;
                const name = Prisma.sql`LTRIM(RTRIM(${col(a, 'organizationName')}))`;
                return Prisma.sql`(${col(a, 'id')} IN (SELECT [q].[organizationId] ${quotes})
                    OR ${col(a, 'id')} IN (SELECT [op].[organizationId] ${opps})
                    OR ${name} IN (SELECT LTRIM(RTRIM([q].[organizationName])) ${quotes})
                    OR ${name} IN (SELECT LTRIM(RTRIM([op].[organizationName])) ${opps}))`;
            }
            // The organization the record is linked to, never others with the same name (CRM-591); by name only for a
            // record saved without the link.
            return sameId(a, 'id', ctx.orgId) ?? sameText(a, 'organizationName', ctx.orgName) ?? NONE;
        }
        case 'sub_opportunities':
            // The opportunity's sub-opportunities, any status (CRM-621).
            return sameId('so', 'opportunityId', ctx.recordId) ?? NONE;
        case 'member_organizations':
            // The organizations whose Member Of (Parent Corporation) is linked to this one (CRM-303).
            return sameId('o', 'parentOrganizationId', ctx.recordId) ?? NONE;
        case 'customers': {
            // The customers a partner or a referral gave us (CRM-659). An organization's own Partner Company / Referred
            // By (CRM-657) decides when it is set (CRM-663); one without it counts through the live converted leads
            // converted into it, whether the conversion created the organization or linked one.
            if (!ctx.recordId) return NONE;
            const converted = Prisma.sql`SELECT [l].[convertedOrganizationId] FROM [dbo].[Lead] AS [l]
                WHERE [l].[isDeleted] = 0 AND [l].[convertedOrganizationId] IS NOT NULL`;
            // A referral's: Referred By (Lead Source CA / Reference) linked to it, by id.
            if (e === 'referral') {
                return Prisma.sql`(${col('o', 'referredById')} = ${ctx.recordId}
                    OR (${col('o', 'referredById')} IS NULL AND ${col('o', 'id')} IN (${converted} AND [l].[referredById] = ${ctx.recordId})))`;
            }
            // A partner organization's: Partner Company (stored as the partner's name) is this one, never the partner
            // itself.
            if (!ctx.orgName) return NONE;
            const own = Prisma.sql`LTRIM(RTRIM(ISNULL(${col('o', 'partnerCompany')}, N'')))`;
            return Prisma.sql`(${col('o', 'id')} <> ${ctx.recordId} AND (${own} = ${ctx.orgName}
                OR (${own} = N'' AND ${col('o', 'id')} IN (${converted} AND LTRIM(RTRIM([l].[partnerCompany])) = ${ctx.orgName}))))`;
        }
        case 'tickets': {
            const a = 't';
            if (e === 'contact') return ctx.contactId ? Prisma.sql`${col(a, 'contactId')} = ${ctx.contactId}` : NONE;
            return ctx.orgId ? Prisma.sql`${col(a, 'organizationId')} = ${ctx.orgId}` : NONE;
        }
        case 'contracts': {
            const a = 'ct';
            if (e === 'opportunity') return ctx.recordId ? Prisma.sql`${col(a, 'opportunityId')} = ${ctx.recordId}` : NONE;
            // A sub-opportunity's: its parent opportunity's (none are made from a sub-opportunity).
            if (e === 'sub-opportunity') return sameId(a, 'opportunityId', ctx.oppId) ?? NONE;
            if (e === 'contact') return ctx.contactId ? Prisma.sql`${col(a, 'contactId')} = ${ctx.contactId}` : NONE;
            return ctx.orgId ? Prisma.sql`${col(a, 'organizationId')} = ${ctx.orgId}` : NONE;
        }
    }
}

// ── Products ─────────────────────────────────────────────────────────────────

/** Most rows the Products tab lists. */
const MAX_PRODUCT_ROWS = 500;

/** A Products tab row: the catalogue product the record's line items carry (CRM-446). */
export type RelatedProductRow = Record<string, unknown> & { id: string; productId: string; productName: string; serialNumber: string; status: string };

/**
 * One Products tab row (CRM-446): the catalogue product (matched by id, else by name) a line item carries, never the
 * line item's own values (quantity, amounts, Tally Serial No: those stay on the record's Line Items). Its number is
 * `serialNumber`; a typed product without a catalogue match keeps its name and counts as Active. Pure.
 */
export function composeProductRow(li: LineItemRef, product: ProductDto | undefined): RelatedProductRow {
    const productId = str(product?.id);
    return {
        ...(product ?? {}),
        id: productId || `typed:${lower(li.productName)}`,
        productId,
        productName: str(product?.productName || li.productName || '-'),
        serialNumber: str(product?.productCode || '-'),
        status: !product || isActiveProductStatus(product.status) ? ACTIVE_PRODUCT_STATUS : INACTIVE_PRODUCT_STATUS,
    };
}

/** The line items whose products the Products tab lists: the record's own, or (an organization) those of its Closed Won opportunities (CRM-394). */
async function productLineItems(ctx: RelatedContext, user: AuthUser): Promise<LineItemRef[]> {
    if (ctx.lineItems.length > 0) return ctx.lineItems;
    if (ctx.entityType !== 'organization' || !ctx.orgId || !canDo(user, 'opportunities', 'view')) return [];
    // The organization's Closed Won opportunities the user may see, newest first.
    const found = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT TOP (${MAX_ROWS_BY_IDS}) [o].[id] FROM [dbo].[Opportunity] AS [o]
        WHERE [o].[isDeleted] = 0 AND [o].[organizationId] = ${ctx.orgId} AND LTRIM(RTRIM([o].[salesStage])) = ${CLOSED_WON_STAGE}
          AND ${accessScopeSql(user, 'opportunities', 'o')}
        ORDER BY [o].[createdAt] DESC, [o].[id] ASC`);
    // Full rows: list rows leave the line items out (CRM-159).
    const won = await opportunityListQueries.fullRows({ ids: found.map((r) => r.id) }, user, 'view');
    return won.flatMap((o) => (o.lineItems ?? []) as unknown as LineItemRef[]);
}

/** The Products tab rows of the record: each catalogue product its line items carry, once, in line order (CRM-446). */
async function productRows(ctx: RelatedContext, user: AuthUser): Promise<RelatedProductRow[]> {
    const items = await productLineItems(ctx, user);
    if (items.length === 0) return [];
    // The catalogue (only for a role that may view Products, as the drawer's product list needed).
    let catalog: ProductDto[] = [];
    if (canDo(user, 'products', 'view')) {
        const ids = [...new Set(items.map((li) => str(li.productId)).filter(Boolean))];
        const names = [...new Set(items.map((li) => lower(li.productName)).filter(Boolean))];
        const where = [ids.length ? inJsonList(Prisma.raw('[p].[id]'), ids) : null, names.length ? inJsonList(Prisma.sql`LTRIM(RTRIM([p].[productName]))`, names) : null].filter(
            (p): p is Prisma.Sql => Boolean(p),
        );
        if (where.length) {
            // Catalogue order (by name), as the drawer's product list was sorted, so a name shared by two products resolves the same way.
            const found = await prisma.$queryRaw<{ id: string }[]>(
                Prisma.sql`SELECT [p].[id] FROM [dbo].[Product] AS [p] WHERE [p].[isDeleted] = 0 AND (${Prisma.join(where, ' OR ')}) ORDER BY [p].[productName] ASC, [p].[id] ASC`,
            );
            catalog = await productRowsByIds(
                found.map((r) => r.id),
                user,
            );
        }
    }
    const productFor = (li: LineItemRef) => catalog.find((p) => p.id === li.productId || lower(p.productName) === lower(li.productName));
    const seen = new Map<string, RelatedProductRow>();
    for (const li of items) {
        if (seen.size >= MAX_PRODUCT_ROWS) break;
        if (!str(li.productId) && !lower(li.productName)) continue;
        const row = composeProductRow(li, productFor(li));
        if (!seen.has(row.id)) seen.set(row.id, row);
    }
    return [...seen.values()];
}

// ── Service ──────────────────────────────────────────────────────────────────

export const relatedParamsSchema = z.object({
    entityType: z.enum(RELATED_ENTITY_TYPES),
    id: z.string().trim().min(1).max(64),
});

export const relatedSummaryQuerySchema = z.object({
    /** Only these modules (csv); default every module the entity's Related tab lists. */
    modules: z
        .string()
        .optional()
        .transform((v) => (v ? v.split(',').map((m) => m.trim()) : undefined))
        .pipe(z.array(z.enum(RELATED_MODULES)).optional()),
    /** First rows of each module (0 = counts only). */
    rows: z.coerce.number().int().min(0).max(MAX_PAGE_SIZE).catch(20).default(20),
});

export const relatedPageQuerySchema = z.object({
    page: z.coerce.number().int().min(1).catch(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).catch(25).default(25),
    search: z
        .string()
        .trim()
        .transform((s) => s.slice(0, MAX_SEARCH_LENGTH).trim())
        .optional()
        .catch(undefined),
    sortBy: z.string().trim().max(100).optional().catch(undefined),
    sortOrder: z.enum(['asc', 'desc']).catch('desc').default('desc'),
});

export interface RelatedModuleSummary {
    /** False when the role can't view the module (count 0, no rows). */
    allowed: boolean;
    count: number;
    /** The first rows (the module's list rows; products: the catalogue products its line items carry), newest first. */
    rows: unknown[];
}

/**
 * The record (its full row: an opportunity's or quotation's line items feed the Products tab, and list rows leave
 * them out, CRM-159) when it exists and the user may view it; 404 otherwise.
 */
export async function loadRecord(entityType: RelatedEntityType, id: string, user: AuthUser): Promise<Record<string, unknown>> {
    const queries = ENTITY_QUERIES[entityType];
    if (!canDo(user, queries.permissionModule, 'view')) throw HttpError.notFound('Record not found');
    const [row] = await queries.fullRows({ ids: [id] }, user, 'view');
    if (!row) throw HttpError.notFound('Record not found');
    // A sub-opportunity's list row has no lines, contact or details: the record page's own record (CRM-660).
    if (entityType === 'sub-opportunity') return (await subOpportunityService.getForRules(id, user)) as unknown as Record<string, unknown>;
    return row as Record<string, unknown>;
}

/** Contains, case-insensitive, over a row's values (the drawer's table search for the composed product rows). */
const rowMatches = (row: Record<string, unknown>, q: string) => Object.values(row).some((v) => str(v).toLowerCase().includes(q));

export const relatedService = {
    /** Counts (and the first rows) of every related module of the record. */
    async summary(params: unknown, query: unknown, user: AuthUser): Promise<{ entityType: RelatedEntityType; id: string; modules: Partial<Record<RelatedModuleKey, RelatedModuleSummary>> }> {
        const { entityType, id } = relatedParamsSchema.parse(params);
        const { modules, rows } = relatedSummaryQuerySchema.parse(query ?? {});
        const ctx = relatedContextOf(entityType, await loadRecord(entityType, id, user));
        const wanted = RELATED_MODULES_OF[entityType].filter((m) => !modules || modules.includes(m));
        const entries = await Promise.all(
            wanted.map(async (module): Promise<[RelatedModuleKey, RelatedModuleSummary]> => {
                if (module === 'products') {
                    const all = await productRows(ctx, user);
                    return [module, { allowed: true, count: all.length, rows: all.slice(0, rows) }];
                }
                const queries = MODULE_QUERIES[module];
                const where = relatedWhere(module, ctx, user);
                if (!where || !canDo(user, queries.permissionModule, 'view')) return [module, { allowed: false, count: 0, rows: [] }];
                if (rows === 0) return [module, { allowed: true, count: await queries.countWhere(where, user), rows: [] }];
                const page = await queries.pageWhere(where, { page: 1, limit: rows, sortBy: 'createdAt', sortOrder: 'desc' }, user);
                return [module, { allowed: true, count: page.total, rows: page.data }];
            }),
        );
        return { entityType, id, modules: Object.fromEntries(entries) };
    },

    /** One page of one related module (the Related table: its search box, sort and paging). */
    async page(params: unknown, query: unknown, user: AuthUser): Promise<PaginatedResult<unknown>> {
        const { entityType, id } = relatedParamsSchema.parse(params);
        const module = z.enum(RELATED_MODULES).parse((params as { module?: unknown })?.module);
        const input = relatedPageQuerySchema.parse(query ?? {});
        if (!RELATED_MODULES_OF[entityType].includes(module)) throw HttpError.notFound(`No related ${module} for a ${entityType}`);
        const ctx = relatedContextOf(entityType, await loadRecord(entityType, id, user));
        if (module === 'products') {
            const q = input.search?.toLowerCase();
            let all: Record<string, unknown>[] = await productRows(ctx, user);
            if (q) all = all.filter((r) => rowMatches(r, q));
            if (input.sortBy) {
                const key = input.sortBy;
                const dir = input.sortOrder === 'asc' ? 1 : -1;
                all = [...all].sort((a, b) => str(a[key]).toLowerCase().localeCompare(str(b[key]).toLowerCase()) * dir);
            }
            const start = (input.page - 1) * input.limit;
            return { data: all.slice(start, start + input.limit), total: all.length, page: input.page, limit: input.limit };
        }
        const queries = MODULE_QUERIES[module];
        if (!canDo(user, queries.permissionModule, 'view')) return { data: [], total: 0, page: input.page, limit: input.limit };
        const where = relatedWhere(module, ctx, user) ?? NONE;
        return queries.pageWhere(where, input, user);
    },
};
