import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import { assertPermission, canDo } from '../shared/accessControl.js';
import type { AuthUser } from '../../types/user.types.js';
import type { EntityCodePrefix } from '../../utils/codeGenerator.js';
import type { SeriesModule } from '../document-series/documentSeries.format.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { detectEntityCode, gstSearchPrefix, panSearch, phoneSearch, phoneWhere, type PhoneSearch } from '../shared/searchTerms.js';
import { contactListQueries, contactRowsByIds } from '../contacts/contact.listQuery.js';
import { leadListQueries } from '../leads/lead.listQuery.js';
import { leadService } from '../leads/lead.service.js';
import { opportunityFullRowsByIds, opportunityListQueries } from '../opportunities/opportunity.listQuery.js';
import { organizationListQueries } from '../organizations/organization.listQuery.js';
import { organizationService } from '../organizations/organization.service.js';
import { productListQueries } from '../products/product.listQuery.js';
import { productService } from '../products/product.service.js';
import { quotationListQueries } from '../quotations/quotation.listQuery.js';
import { quotationService } from '../quotations/quotation.service.js';
import { ticketListQueries } from '../tickets/ticket.listQuery.js';
import { ticketService } from '../tickets/ticket.service.js';
import { contractListQueries } from '../contracts/contract.listQuery.js';
import { contractService } from '../contracts/contract.service.js';

/**
 * Global search: one query across every module, matched on record numbers (Document Series), names, emails,
 * phone numbers, GST Number, PAN and bank account numbers. Shapes mirror frontend-crm/src/services/globalSearch.service.ts.
 *
 * The matches (titles, counts, ids) are not limited by row-level access: every user finds every (non-deleted) record,
 * whoever owns it. The records themselves (`records`, the results page's rows) are: only those the user may open.
 */

/** Result groups in Sales navbar order (leads → opportunities → quotations → organizations → contacts), then the rest. */
export const GLOBAL_SEARCH_CATEGORIES = [
    'leads',
    'opportunities',
    'quotations',
    'organizations',
    'contacts',
    'tickets',
    'contracts',
    'products',
] as const;
export type GlobalSearchCategory = (typeof GLOBAL_SEARCH_CATEGORIES)[number];

/** The field that matched, when it is not already visible in the title / subtitle (e.g. `PAN · AAACR1234A`). */
export interface GlobalSearchMatch {
    label: string;
    value: string;
}

export interface GlobalSearchResult {
    id: string;
    category: GlobalSearchCategory;
    title: string;
    subtitle: string;
    /** Right-aligned tag (stage / status). */
    meta?: string;
    match?: GlobalSearchMatch;
    href: string;
}

export interface GlobalSearchResponse {
    results: Record<GlobalSearchCategory, GlobalSearchResult[]>;
    /**
     * Matches per category, counted up to `MAX_IDS_PER_MODULE` (no exact COUNT: past the cap `more` is true and the
     * UI shows "1,000+"); only when requested (`totals=true`).
     */
    totals?: Record<GlobalSearchCategory, number>;
    /** True for a category with more than `MAX_IDS_PER_MODULE` matches; sent with `totals`. */
    more?: Record<GlobalSearchCategory, boolean>;
    /**
     * Ids of every match per category, most recently updated first (up to `MAX_IDS_PER_MODULE`); only when requested
     * (`ids=true`). The results page shows these rows in each module's own list table.
     */
    ids?: Record<GlobalSearchCategory, string[]>;
}

/**
 * Cap on the ids returned, and on the matches counted, per module with `ids=true` / `totals=true`. One query reads
 * at most one id past it (`TOP 1001`), which gives the ids, the capped total and `more` together.
 */
export const MAX_IDS_PER_MODULE = 1000;

const flag = z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean()).default(false);

/**
 * Typed digits needed before numbers (phones, bank accounts, HSN, running numbers) are matched by any part of them.
 * The navbar suggestions wait for 3; the results page (Enter) passes `minDigits=1` to match even a single digit.
 */
export const DEFAULT_MIN_NUMBER_DIGITS = 3;

export const searchQuerySchema = z.object({
    q: z.string().trim().max(100, { message: 'Search text cannot exceed 100 characters.' }).default(''),
    limit: z.coerce.number().int().min(1).max(50).catch(5).default(5),
    page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
    /** Search one module only (the results page's module tabs). */
    category: z.enum(GLOBAL_SEARCH_CATEGORIES).optional().catch(undefined),
    totals: flag,
    /** Also return every matching id per module (see `GlobalSearchResponse.ids`). */
    ids: flag,
    /** Digits needed before numbers match by any part (see DEFAULT_MIN_NUMBER_DIGITS). */
    minDigits: z.coerce.number().int().min(1).max(DEFAULT_MIN_NUMBER_DIGITS).catch(DEFAULT_MIN_NUMBER_DIGITS).default(DEFAULT_MIN_NUMBER_DIGITS),
});

const SEARCH_CACHE_TTL_SECONDS = 30;
/**
 * Placeholder lifetime of a guarded search read (the default is 90 s). Search is the slowest cached read: a document
 * series query, then up to 18 queries (9 modules x rows / matching ids) queued on the driver's 10-connection pool,
 * each allowed 15 s, after a cold connect of up to 30 s, so it can outlast 90 s. A read that outlives its placeholder
 * is only left uncached, and a placeholder left behind by a crash only stops that one query being cached, so a
 * generous lifetime costs nothing.
 */
const SEARCH_PLACEHOLDER_TTL_SECONDS = 180;

const joinParts = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' • ');

const perCategory = <T>(value: () => T): Record<GlobalSearchCategory, T> =>
    Object.fromEntries(GLOBAL_SEARCH_CATEGORIES.map((c) => [c, value()])) as Record<GlobalSearchCategory, T>;

// ── What the search text is ─────────────────────────────────────────────────

const NUMERIC = /^\+?[\d\s().-]+$/;
/** Identifier columns (GST Number, PAN, CIN) are only searched with a long enough single token, to keep noise down. */
const MIN_IDENTIFIER_TOKEN = 5;

interface Terms {
    q: string;
    lower: string;
    /** A legacy entity code (`OPP-0042`): only that entity's number column is searched. */
    code: { prefix: EntityCodePrefix; code: string } | null;
    /** A phone number (complete or 7+ digits). */
    phone: PhoneSearch | null;
    /** The start of a GST Number (`27AAACR…`). */
    gst: string | null;
    /** A complete PAN (`AAACR1234A`). */
    pan: string | null;
    /** The bare digits (`minDigits`+) when the text is a number or part of one: phone, bank account, HSN, running number. */
    digits: string | null;
    /** Single alphanumeric token, uppercased, for identifier columns. */
    token: string | null;
    /** Free text: names, emails, record numbers and the rest. */
    text: boolean;
    /** The search index's three-letter pieces of the text, when the index can narrow this search (see `indexCandidates`). */
    grams: string[] | null;
}

function analyze(q: string, minDigits: number): Terms {
    const code = detectEntityCode(q);
    const phone = code ? null : phoneSearch(q);
    const gst = code || phone ? null : gstSearchPrefix(q);
    const pan = code || phone || gst ? null : panSearch(q);
    const numeric = NUMERIC.test(q) ? q.replace(/\D/g, '') : '';
    const token = /^[a-z0-9]+$/i.test(q) && q.length >= MIN_IDENTIFIER_TOKEN ? q.toUpperCase() : null;
    const text = !code && !phone && !gst && !pan;
    const digits = !code && numeric.length >= minDigits ? numeric : null;
    return {
        q,
        lower: q.toLowerCase(),
        code,
        phone,
        gst,
        pan,
        digits,
        token,
        text,
        grams: text && !digits ? searchGrams(q) : null,
    };
}

/**
 * Text the search index serves: printable ASCII without LIKE's wildcard characters (`%`, `_`, `[`), at least 3
 * characters. For such text a LIKE match is plain case-insensitive containment in every collation the CRM runs on, so
 * a record can match only if it has each three-letter piece of it.
 */
const INDEXED_TEXT = /^[A-Za-z0-9 !"#$&'()*+,./:;<=>?@\\^`{|}~-]{3,}$/;

/** The distinct lowercased three-letter pieces of `q` (as dbo.searchGrams cuts stored text), or null when the index can't serve it. */
export function searchGrams(q: string): string[] | null {
    if (!INDEXED_TEXT.test(q)) return null;
    const lower = q.toLowerCase();
    const grams = new Set<string>();
    for (let i = 0; i + 3 <= lower.length; i++) grams.add(lower.slice(i, i + 3));
    return [...grams];
}

/** Clauses on phone columns: exact / partial for phone-shaped text, `contains` for shorter numbers. */
function phoneClauses<F extends string>(t: Terms, fields: readonly F[]) {
    if (t.phone) return phoneWhere(t.phone, fields);
    if (t.digits) return fields.map((field) => ({ [field]: { contains: t.digits } }) as Partial<Record<F, { contains: string }>>);
    return [];
}

/** True when `value` contains the search text (for numbers: its digits, with or without the country code). */
function hits(t: Terms, value: string | null | undefined): boolean {
    if (!value) return false;
    if (t.code) return value.toUpperCase().startsWith(t.code.code);
    if (value.toLowerCase().includes(t.lower)) return true;
    if (t.digits) {
        const digits = value.replace(/\D/g, '');
        if (!digits) return false;
        return digits.includes(t.digits) || (t.digits.length > 10 && digits.endsWith(t.digits.slice(-10)));
    }
    return false;
}

type Candidate = [label: string, value: string | null | undefined, display?: (value: string) => string];

/** The first candidate field that matched, unless the match is already visible in the result's title or subtitle. */
function findMatch(t: Terms, visible: (string | null | undefined)[], candidates: Candidate[]): GlobalSearchMatch | undefined {
    if (visible.some((v) => hits(t, v))) return undefined;
    for (const [label, value, display] of candidates) {
        if (value && hits(t, value)) return { label, value: display ? display(value) : value };
    }
    return undefined;
}

/** Bank account numbers are shown by their last 4 digits only. */
const maskAccount = (value: string) => (value.length > 4 ? `•••• ${value.slice(-4)}` : value);

const emailCandidates = (emails: { email: string }[]): Candidate[] => emails.map((e) => ['Email', e.email] as Candidate);

function parseEmails(json: string | null): string[] {
    if (!json) return [];
    try {
        const parsed: unknown = JSON.parse(json);
        if (!Array.isArray(parsed)) return [];
        return parsed.map((e) => (e && typeof e === 'object' && 'email' in e ? String(e.email ?? '') : '')).filter(Boolean);
    } catch {
        return [];
    }
}

// ── Per-module queries ──────────────────────────────────────────────────────

interface Context {
    t: Terms;
    shown: Set<SeriesModule>;
    skip: number;
    take: number;
    withTotal: boolean;
    withIds: boolean;
}

interface Found {
    rows: GlobalSearchResult[];
    /** Matches up to MAX_IDS_PER_MODULE. */
    total: number;
    /** More than MAX_IDS_PER_MODULE matches. */
    more: boolean;
    ids: string[];
}

const nonEmpty = <T>(clauses: T[]): T[] | null => (clauses.length > 0 ? clauses : null);

/**
 * Number-column clause: only for free text or numbers, and only when the module's numbers are shown (an
 * admin-added Document Series); hidden numbers are not searchable either.
 */
const numbered = <T>(ctx: Context, module: SeriesModule, clause: T): T[] =>
    (ctx.t.text || ctx.t.digits) && ctx.shown.has(module) ? [clause] : [];

/** For a legacy-code search: the clause when the code is this module's (and its numbers are shown), else null. */
const ownCode = <T>(ctx: Context, prefix: EntityCodePrefix, module: SeriesModule, clause: T): T[] | null =>
    ctx.t.code?.prefix === prefix && ctx.shown.has(module) ? [clause] : null;

/** The ids of a TOP MAX_IDS_PER_MODULE + 1 read: at most MAX_IDS_PER_MODULE of them, their count and whether more matched. */
export function capMatches(matches: { id: string }[]): { ids: string[]; total: number; more: boolean } {
    const more = matches.length > MAX_IDS_PER_MODULE;
    const ids = (more ? matches.slice(0, MAX_IDS_PER_MODULE) : matches).map((r) => r.id);
    return { ids, total: ids.length, more };
}

/** Tables with a search index (SearchGram `entity`, migration 20270319090000). */
type SearchEntity = 'Lead' | 'Opportunity' | 'Quotation' | 'Organization' | 'Contact' | 'Ticket' | 'Contract' | 'Product';

/** Most records the index may hand to the LIKE test; past it the text is common and the plain read finds it quickly. */
export const INDEX_CANDIDATE_CAP = 1000;

/**
 * Most records the rarest piece of the text may be in for the index to be used: each of them is checked for the other
 * pieces (an index seek each), so past this the plain read is as quick.
 */
export const INDEX_DRIVER_LIMIT = 5000;

/** Pieces checked per search: any subset still finds every record holding the text, so a long text checks a few. */
const MAX_GRAMS_CHECKED = 12;

/** dbo.searchGrams' marker for stored text it can't cut into pieces (outside printable ASCII). */
const UNINDEXED_MARK = '\u0001\u0001\u0001';

/**
 * Records of `entity` that may contain the search text (code review P1): those with every one of its three-letter
 * pieces in SearchGram, plus those holding text the index can't cut (the marker). Null when the index wouldn't make
 * the search faster (the text's rarest piece is in more than INDEX_DRIVER_LIMIT records, or more than
 * INDEX_CANDIDATE_CAP records have them all): the search then reads as before.
 *
 * Two reads: how many records hold each piece (counted up to the limit), then the records holding the rarest piece
 * that also hold the others, each an index seek, where LIKE '%text%' read every row of the table.
 */
export async function indexCandidates(entity: SearchEntity, grams: readonly string[]): Promise<string[] | null> {
    const counts = await prisma.$queryRaw<{ gram: string; n: number }[]>(Prisma.sql`
        SELECT [q].[gram], (SELECT COUNT(*) FROM (
            SELECT TOP (${INDEX_DRIVER_LIMIT + 1}) 1 AS [x] FROM [dbo].[SearchGram] AS [g] WHERE [g].[entity] = ${entity} AND [g].[gram] = [q].[gram]
        ) AS [t]) AS [n]
        FROM OPENJSON(${JSON.stringify(grams)}) WITH ([gram] NVARCHAR(3) '$') AS [q]`);
    const byRarity = [...counts].sort((a, b) => Number(a.n) - Number(b.n));
    const rarest = byRarity[0];
    if (!rarest || Number(rarest.n) > INDEX_DRIVER_LIMIT) return null;
    const others = byRarity.slice(1, MAX_GRAMS_CHECKED).map((c) => c.gram);
    const holds = others.map(
        (gram) => Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[SearchGram] AS [o] WHERE [o].[entity] = ${entity} AND [o].[recordId] = [d].[recordId] AND [o].[gram] = ${gram})`,
    );
    const rows = await prisma.$queryRaw<{ recordId: string }[]>(Prisma.sql`
        SELECT TOP (${INDEX_CANDIDATE_CAP + 1}) [c].[recordId] FROM (
            SELECT [d].[recordId] FROM [dbo].[SearchGram] AS [d]
            WHERE [d].[entity] = ${entity} AND [d].[gram] = ${rarest.gram}${holds.length ? Prisma.sql` AND ${Prisma.join(holds, ' AND ')}` : Prisma.empty}
            UNION
            SELECT [m].[recordId] FROM [dbo].[SearchGram] AS [m] WHERE [m].[entity] = ${entity} AND [m].[gram] = ${UNINDEXED_MARK}
        ) AS [c]`);
    return rows.length > INDEX_CANDIDATE_CAP ? null : rows.map((r) => r.recordId);
}

/**
 * One module's display rows (`take`, for the navbar suggestions) and, for the results page, its matching ids. The
 * ids query (`findIds`: TOP MAX_IDS_PER_MODULE + 1, most recently updated first) also gives the capped total and
 * `more`, so no COUNT over every match is run. Text the search index serves is first narrowed to its candidates
 * (`indexCandidates`); the module's own clauses still decide which of them match, so the results don't change.
 */
async function collect<W extends object, R>(
    ctx: Context,
    entity: SearchEntity,
    found: W | null,
    find: (where: W) => Promise<R[]>,
    findIds: (where: W) => Promise<{ id: string }[]>,
    map: (row: R) => GlobalSearchResult,
): Promise<Found> {
    let where = found;
    if (where && ctx.t.grams) {
        const candidates = await indexCandidates(entity, ctx.t.grams);
        if (candidates) where = candidates.length ? ({ ...where, id: { in: candidates } } as W) : null;
    }
    if (!where) return { rows: [], total: 0, more: false, ids: [] };
    const [rows, matches] = await Promise.all([
        ctx.take > 0 ? find(where) : Promise.resolve([]),
        ctx.withTotal || ctx.withIds ? findIds(where) : Promise.resolve([]),
    ]);
    const { ids, total, more } = capMatches(matches);
    return { rows: rows.map(map), total, more, ids: ctx.withIds ? ids : [] };
}

const recent = { updatedAt: 'desc' } as const;

const MODULES: Record<GlobalSearchCategory, (ctx: Context) => Promise<Found>> = {
    leads: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('lead');
        const clauses: Prisma.LeadWhereInput[] | null = t.code
            ? ownCode(ctx, 'LD', 'lead', { leadCode: { startsWith: t.code.code } })
            : t.gst
              ? [{ gstNumber: { startsWith: t.gst } }]
              : t.pan
                ? [{ gstNumber: { contains: t.pan } }]
                : nonEmpty<Prisma.LeadWhereInput>([
                      ...(t.text
                          ? [
                                { name: { contains: t.q } },
                                { organizationName: { contains: t.q } },
                                { tradeName: { contains: t.q } },
                                { mailingName: { contains: t.q } },
                                { emailAddress: { some: { email: { contains: t.q } } } },
                            ]
                          : []),
                      ...(t.text && t.token ? [{ gstNumber: { contains: t.token } }] : []),
                      ...numbered(ctx, 'lead', { leadCode: { contains: t.q } }),
                      ...phoneClauses(t, ['mobile', 'otherPhone'] as const),
                  ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Lead',
            where,
            (w) =>
                prisma.lead.findMany({
                    where: w,
                    select: {
                        id: true,
                        name: true,
                        organizationName: true,
                        tradeName: true,
                        mailingName: true,
                        leadCode: true,
                        status: true,
                        mobile: true,
                        otherPhone: true,
                        gstNumber: true,
                        emailAddress: { select: { email: true }, orderBy: { sortOrder: 'asc' } },
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.lead.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (l) => {
                const subtitle = joinParts(l.organizationName, shown ? l.leadCode : '');
                return {
                    id: l.id,
                    category: 'leads',
                    title: l.name,
                    subtitle,
                    meta: l.status,
                    match: findMatch(t, [l.name, subtitle], [
                        ['Trade name', l.tradeName],
                        ['Mailing name', l.mailingName],
                        ...emailCandidates(l.emailAddress),
                        ['Mobile', l.mobile],
                        ['Other phone', l.otherPhone],
                        ['GST Number', l.gstNumber],
                    ]),
                    href: `/leads/${l.id}`,
                };
            },
        );
    },

    opportunities: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('opportunity');
        const clauses: Prisma.OpportunityWhereInput[] | null = t.code
            ? ownCode(ctx, 'OPP', 'opportunity', { opportunityCode: { startsWith: t.code.code } })
            : t.gst || t.pan
              ? null
              : nonEmpty<Prisma.OpportunityWhereInput>([
                    ...(t.text
                        ? [
                              { opportunityName: { contains: t.q } },
                              { organizationName: { contains: t.q } },
                              { contact: { contains: t.q } },
                              { contactEmail: { contains: t.q } },
                              { invoiceNo: { contains: t.q } },
                              // Its sub-opportunities' Invoice Nos (CRM-474): the opportunity is found, with the match.
                              { subOpportunities: { some: { isDeleted: false, invoiceNo: { contains: t.q } } } },
                          ]
                        : []),
                    ...numbered(ctx, 'opportunity', { opportunityCode: { contains: t.q } }),
                    // A sub-opportunity's number (`OPP-0042-S1`) finds its opportunity.
                    ...numbered(ctx, 'opportunity', { subOpportunities: { some: { isDeleted: false, subOpportunityCode: { contains: t.q } } } }),
                    // Invoice numbers are often all digits, which read as a phone number rather than text.
                    ...(!t.text && t.digits
                        ? [{ invoiceNo: { contains: t.digits } }, { subOpportunities: { some: { isDeleted: false, invoiceNo: { contains: t.digits } } } }]
                        : []),
                    ...phoneClauses(t, ['contactNumber'] as const),
                ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Opportunity',
            where,
            (w) =>
                prisma.opportunity.findMany({
                    where: w,
                    select: {
                        id: true,
                        opportunityCode: true,
                        opportunityName: true,
                        organizationName: true,
                        contact: true,
                        contactNumber: true,
                        contactEmail: true,
                        salesStage: true,
                        invoiceNo: true,
                        subOpportunities: { where: { isDeleted: false }, select: { subOpportunityCode: true, invoiceNo: true }, orderBy: { sequence: 'asc' } },
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.opportunity.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (o) => {
                const { title, subtitle } = shown
                    ? { title: o.opportunityCode, subtitle: joinParts(o.opportunityName, o.organizationName) }
                    : { title: o.opportunityName || o.organizationName, subtitle: o.opportunityName ? o.organizationName : '' };
                return {
                    id: o.id,
                    category: 'opportunities',
                    title,
                    subtitle,
                    meta: o.salesStage,
                    match: findMatch(t, [title, subtitle], [
                        ['Contact', o.contact],
                        ['Phone', o.contactNumber],
                        ['Email', o.contactEmail],
                        ['Invoice No', o.invoiceNo],
                        ...o.subOpportunities.flatMap((sub): Candidate[] => [
                            ['Sub-opportunity', sub.subOpportunityCode],
                            ['Invoice No', sub.invoiceNo ?? '', (value) => `${value} (${sub.subOpportunityCode})`],
                        ]),
                    ]),
                    href: `/opportunities/${o.id}`,
                };
            },
        );
    },

    quotations: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('quotation');
        const clauses: Prisma.QuotationWhereInput[] | null = t.code
            ? ownCode(ctx, 'QT', 'quotation', { quotationCode: { startsWith: t.code.code } })
            : t.gst
              ? [{ gstNumber: { startsWith: t.gst } }]
              : t.pan
                ? [{ gstNumber: { contains: t.pan } }]
                : nonEmpty<Prisma.QuotationWhereInput>([
                      ...(t.text
                          ? [
                                { organizationName: { contains: t.q } },
                                { contact: { contains: t.q } },
                                { preparedFor: { contains: t.q } },
                                { contactEmail: { contains: t.q } },
                            ]
                          : []),
                      ...(t.text && t.token ? [{ gstNumber: { contains: t.token } }] : []),
                      ...numbered(ctx, 'quotation', { quotationCode: { contains: t.q } }),
                      ...phoneClauses(t, ['contactNumber'] as const),
                  ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Quotation',
            where,
            (w) =>
                prisma.quotation.findMany({
                    where: w,
                    select: {
                        id: true,
                        quotationCode: true,
                        organizationName: true,
                        contact: true,
                        preparedFor: true,
                        contactEmail: true,
                        contactNumber: true,
                        gstNumber: true,
                        quoteStage: true,
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.quotation.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (q) => {
                const { title, subtitle } = shown
                    ? { title: q.quotationCode, subtitle: joinParts(q.organizationName, q.contact) }
                    : { title: q.organizationName || q.contact, subtitle: q.organizationName ? q.contact : '' };
                return {
                    id: q.id,
                    category: 'quotations',
                    title,
                    subtitle,
                    meta: q.quoteStage,
                    match: findMatch(t, [title, subtitle], [
                        ['Contact', q.contact],
                        ['Prepared for', q.preparedFor],
                        ['Email', q.contactEmail],
                        ['Mobile', q.contactNumber],
                        ['GST Number', q.gstNumber],
                    ]),
                    href: `/quotations/${q.id}`,
                };
            },
        );
    },

    organizations: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('organization');
        const clauses: Prisma.OrganizationWhereInput[] | null = t.code
            ? ownCode(ctx, 'ORG', 'organization', { accountCode: { startsWith: t.code.code } })
            : t.gst
              ? [{ gstNumber: { startsWith: t.gst } }]
              : t.pan
                ? [{ panNumber: t.pan }, { gstNumber: { contains: t.pan } }]
                : nonEmpty<Prisma.OrganizationWhereInput>([
                      ...(t.text
                          ? [
                                { organizationName: { contains: t.q } },
                                { tradeName: { contains: t.q } },
                                { mailingName: { contains: t.q } },
                                { sapCodeTallyId: { contains: t.q } },
                                { billingCity: { contains: t.q } },
                                { corporateEmails: { some: { email: { contains: t.q } } } },
                            ]
                          : []),
                      ...(t.text && t.token
                          ? [{ gstNumber: { contains: t.token } }, { panNumber: { contains: t.token } }, { cinNo: { contains: t.token } }]
                          : []),
                      ...numbered(ctx, 'organization', { accountCode: { contains: t.q } }),
                      ...(t.digits ? [{ accountNo: { contains: t.digits } }] : []),
                  ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Organization',
            where,
            (w) =>
                prisma.organization.findMany({
                    where: w,
                    select: {
                        id: true,
                        accountCode: true,
                        organizationName: true,
                        tradeName: true,
                        mailingName: true,
                        billingCity: true,
                        accountStatus: true,
                        sapCodeTallyId: true,
                        gstNumber: true,
                        panNumber: true,
                        cinNo: true,
                        accountNo: true,
                        corporateEmails: { select: { email: true }, orderBy: { sortOrder: 'asc' } },
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.organization.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (o) => {
                const subtitle = joinParts(
                    o.tradeName && o.tradeName !== o.organizationName ? o.tradeName : '',
                    o.billingCity,
                    shown ? o.accountCode : '',
                );
                return {
                    id: o.id,
                    category: 'organizations',
                    title: o.organizationName,
                    subtitle,
                    meta: o.accountStatus,
                    match: findMatch(t, [o.organizationName, subtitle], [
                        ['PAN', o.panNumber],
                        ['GST Number', o.gstNumber],
                        ['Bank A/c', o.accountNo, maskAccount],
                        ['CIN', o.cinNo],
                        ...emailCandidates(o.corporateEmails),
                        ['Mailing name', o.mailingName],
                        ['SAP / Tally ID', o.sapCodeTallyId],
                    ]),
                    href: `/organizations/${o.id}`,
                };
            },
        );
    },

    contacts: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('contact');
        const phones = ['mobile', 'officePhone', 'phone3', 'phone4', 'phone5'] as const;
        const clauses: Prisma.ContactWhereInput[] | null = t.code
            ? ownCode(ctx, 'CON', 'contact', { contactCode: { startsWith: t.code.code } })
            : t.gst || t.pan
              ? null
              : nonEmpty<Prisma.ContactWhereInput>([
                    ...(t.text
                        ? [
                              { name: { contains: t.q } },
                              { organizationName: { contains: t.q } },
                              { emailAddress: { some: { email: { contains: t.q } } } },
                          ]
                        : []),
                    ...numbered(ctx, 'contact', { contactCode: { contains: t.q } }),
                    ...phoneClauses(t, phones),
                ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Contact',
            where,
            (w) =>
                prisma.contact.findMany({
                    where: w,
                    select: {
                        id: true,
                        contactCode: true,
                        name: true,
                        organizationName: true,
                        designation: true,
                        mobile: true,
                        officePhone: true,
                        phone3: true,
                        phone4: true,
                        phone5: true,
                        emailAddress: { select: { email: true, isPrimary: true }, orderBy: { sortOrder: 'asc' } },
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.contact.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (c) => {
                const email = c.emailAddress.find((e) => e.isPrimary)?.email ?? c.emailAddress[0]?.email;
                const subtitle = joinParts(email, c.organizationName, shown ? c.contactCode : '');
                return {
                    id: c.id,
                    category: 'contacts',
                    title: c.name,
                    subtitle,
                    meta: c.designation ?? undefined,
                    match: findMatch(t, [c.name, subtitle], [
                        ['Mobile', c.mobile],
                        ['Office phone', c.officePhone],
                        ['Phone', c.phone3],
                        ['Phone', c.phone4],
                        ['Phone', c.phone5],
                        ...emailCandidates(c.emailAddress),
                    ]),
                    href: `/contacts/${c.id}`,
                };
            },
        );
    },

    tickets: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('ticket');
        const clauses: Prisma.TicketWhereInput[] | null = t.code
            ? ownCode(ctx, 'TKT', 'ticket', { ticketNumber: { startsWith: t.code.code } })
            : t.gst || t.pan
              ? null
              : nonEmpty<Prisma.TicketWhereInput>([
                    ...(t.text
                        ? [
                              { ticketSubject: { contains: t.q } },
                              { organizationName: { contains: t.q } },
                              { contact: { contains: t.q } },
                              { contactEmail: { contains: t.q } },
                          ]
                        : []),
                    ...numbered(ctx, 'ticket', { ticketNumber: { contains: t.q } }),
                    ...phoneClauses(t, ['contactNumber'] as const),
                ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Ticket',
            where,
            (w) =>
                prisma.ticket.findMany({
                    where: w,
                    select: {
                        id: true,
                        ticketNumber: true,
                        ticketSubject: true,
                        organizationName: true,
                        contact: true,
                        contactNumber: true,
                        contactEmail: true,
                        ticketStatus: true,
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.ticket.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (k) => {
                const { title, subtitle } = shown
                    ? { title: k.ticketNumber, subtitle: joinParts(k.ticketSubject, k.organizationName) }
                    : { title: k.ticketSubject || k.organizationName, subtitle: k.ticketSubject ? k.organizationName : '' };
                return {
                    id: k.id,
                    category: 'tickets',
                    title,
                    subtitle,
                    meta: k.ticketStatus,
                    match: findMatch(t, [title, subtitle], [
                        ['Contact', k.contact],
                        ['Phone', k.contactNumber],
                        ['Email', k.contactEmail],
                    ]),
                    href: `/tickets/${k.id}`,
                };
            },
        );
    },

    contracts: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('contract');
        const clauses: Prisma.ContractWhereInput[] | null = t.code
            ? ownCode(ctx, 'CTR', 'contract', { contractNumber: { startsWith: t.code.code } })
            : t.gst || t.pan
              ? null
              : nonEmpty<Prisma.ContractWhereInput>([
                    ...(t.text
                        ? [
                              { contractTitle: { contains: t.q } },
                              { organizationName: { contains: t.q } },
                              { contact: { contains: t.q } },
                              { opportunity: { contains: t.q } },
                              { tallySerialNo: { contains: t.q } },
                              { invoiceNo: { contains: t.q } },
                          ]
                        : []),
                    ...numbered(ctx, 'contract', { contractNumber: { contains: t.q } }),
                    // Tally serial and bill numbers are often all digits, which read as a phone number rather than text.
                    ...(!t.text && t.digits ? [{ tallySerialNo: { contains: t.digits } }, { invoiceNo: { contains: t.digits } }] : []),
                ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Contract',
            where,
            (w) =>
                prisma.contract.findMany({
                    where: w,
                    select: {
                        id: true,
                        contractNumber: true,
                        contractTitle: true,
                        organizationName: true,
                        contact: true,
                        opportunity: true,
                        tallySerialNo: true,
                        invoiceNo: true,
                        status: true,
                    },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.contract.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (c) => {
                const { title, subtitle } = shown
                    ? { title: c.contractNumber, subtitle: joinParts(c.contractTitle, c.organizationName) }
                    : { title: c.contractTitle, subtitle: c.organizationName };
                return {
                    id: c.id,
                    category: 'contracts',
                    title,
                    subtitle,
                    meta: c.status,
                    match: findMatch(t, [title, subtitle], [
                        ['Contact', c.contact],
                        ['Opportunity', c.opportunity],
                        ['Tally Serial No', c.tallySerialNo],
                        ['Invoice No', c.invoiceNo],
                    ]),
                    href: `/contracts/${c.id}`,
                };
            },
        );
    },

    products: (ctx) => {
        const { t } = ctx;
        const shown = ctx.shown.has('product');
        const clauses: Prisma.ProductWhereInput[] | null = t.code
            ? ownCode(ctx, 'PRD', 'product', { productCode: { startsWith: t.code.code } })
            : t.gst || t.pan
              ? null
              : nonEmpty<Prisma.ProductWhereInput>([
                    ...(t.text
                        ? [{ productName: { contains: t.q } }, { manufacturer: { contains: t.q } }, { productCategory: { contains: t.q } }]
                        : []),
                    ...numbered(ctx, 'product', { productCode: { contains: t.q } }),
                    ...(t.digits ? [{ hsnCode: { contains: t.digits } }] : []),
                ]);
        const where = clauses && { isDeleted: false, OR: clauses };
        return collect(
            ctx,
            'Product',
            where,
            (w) =>
                prisma.product.findMany({
                    where: w,
                    select: { id: true, productCode: true, productName: true, productCategory: true, manufacturer: true, hsnCode: true, status: true },
                    orderBy: recent,
                    skip: ctx.skip,
                    take: ctx.take,
                }),
            (w) => prisma.product.findMany({ where: w, select: { id: true }, orderBy: recent, take: MAX_IDS_PER_MODULE + 1 }),
            (p) => {
                const subtitle = joinParts(shown ? p.productCode : '', p.productCategory);
                return {
                    id: p.id,
                    category: 'products',
                    title: p.productName,
                    subtitle,
                    // Products carry a Status (Active / Inactive) instead of an isActive flag.
                    meta: p.status === 'Active' ? undefined : p.status,
                    match: findMatch(t, [p.productName, subtitle], [
                        ['Manufacturer', p.manufacturer],
                        ['HSN', p.hsnCode],
                    ]),
                    href: `/products/${p.id}`,
                };
            },
        );
    },

};

/**
 * Empties the categories of modules the user's role can't view (Admin › Roles: View None), after the shared cache. A
 * module at View Own still lists every match, as search always has: opening a record checks access.
 */
export function hideUnviewable(response: GlobalSearchResponse, user: AuthUser): GlobalSearchResponse {
    const hidden = GLOBAL_SEARCH_CATEGORIES.filter((c) => !canDo(user, c, 'view'));
    if (!hidden.length) return response;
    const out: GlobalSearchResponse = {
        results: { ...response.results },
        ...(response.totals ? { totals: { ...response.totals } } : {}),
        ...(response.more ? { more: { ...response.more } } : {}),
        ...(response.ids ? { ids: { ...response.ids } } : {}),
    };
    for (const c of hidden) {
        out.results[c] = [];
        if (out.totals) out.totals[c] = 0;
        if (out.more) out.more[c] = false;
        if (out.ids) out.ids[c] = [];
    }
    return out;
}

async function runSearch(
    q: string,
    options: { limit: number; page: number; category?: GlobalSearchCategory; totals: boolean; ids: boolean; minDigits: number },
): Promise<GlobalSearchResponse> {
    const ctx: Context = {
        t: analyze(q, options.minDigits),
        shown: await shownNumberModules(),
        skip: (options.page - 1) * options.limit,
        // Id requests (the results page) need no display rows.
        take: options.ids ? 0 : options.limit,
        withTotal: options.totals,
        withIds: options.ids,
    };
    const categories = options.category ? [options.category] : GLOBAL_SEARCH_CATEGORIES;
    const found = await Promise.all(categories.map((c) => MODULES[c](ctx)));

    const response: GlobalSearchResponse = { results: perCategory(() => []) };
    if (options.totals) {
        response.totals = perCategory(() => 0);
        response.more = perCategory(() => false);
    }
    if (options.ids) response.ids = perCategory(() => []);
    categories.forEach((c, i) => {
        response.results[c] = found[i].rows;
        if (response.totals) response.totals[c] = found[i].total;
        if (response.more) response.more[c] = found[i].more;
        if (response.ids) response.ids[c] = found[i].ids;
    });
    return response;
}

export const searchService = {
    /**
     * Up to `limit` matches per category (one category and a page of it with `category` / `page`), plus match counts
     * capped at MAX_IDS_PER_MODULE (`more` past it) with `totals=true` and the matching ids with `ids=true`. Cached briefly; a blank query returns nothing.
     */
    async search(query: unknown, user: AuthUser): Promise<GlobalSearchResponse> {
        return hideUnviewable(await this.searchAll(query), user);
    },

    /** The search as every role with View on every module sees it (the cached part). */
    async searchAll(query: unknown): Promise<GlobalSearchResponse> {
        const { q, limit, page, category, totals, ids, minDigits } = searchQuerySchema.parse(query ?? {});
        if (!q) {
            return {
                results: perCategory(() => []),
                ...(totals ? { totals: perCategory(() => 0), more: perCategory(() => false) } : {}),
                ...(ids ? { ids: perCategory((): string[] => []) } : {}),
            };
        }
        // Everyone sees the same results, so one cache entry per query. Hashed so arbitrary user text never becomes
        // part of a Redis key (or a SCAN pattern).
        const digest = createHash('sha256').update(q.toLowerCase()).digest('hex').slice(0, 32);
        const key = CACHE_KEYS.search(`${category ?? 'all'}:${page}:${limit}:${totals ? 't' : '-'}:${ids ? 'i' : '-'}:d${minDigits}:${digest}`);
        // Guarded: every entity write drops `cache:search:*`, so results read while a write commits are not cached.
        return cacheService.getOrSetGuarded(key, SEARCH_CACHE_TTL_SECONDS, () => runSearch(q, { limit, page, category, totals, ids, minDigits }), {
            placeholderTtlSeconds: SEARCH_PLACEHOLDER_TTL_SECONDS,
        });
    },

    /**
     * The list rows (each module's list API shape) of matched records, in the order of `ids`, so the results page
     * can show them in the module's own table. Only records the user may open (the scope a record page or drawer
     * opens at: View Own, Group, helpdesk teams): an id the user can't open is left out, as an unknown one is.
     */
    async records(body: unknown, user: AuthUser): Promise<{ id: string }[]> {
        const { module, ids } = searchRecordsSchema.parse(body ?? {});
        assertPermission(user, module, 'view');
        const visible = await RECORD_SCOPES[module].visibleIds(ids, user, 'view');
        if (visible.length === 0) return [];
        const rows: { id: string }[] = await RECORD_LOADERS[module](visible, user);
        const byId = new Map(rows.map((row) => [row.id, row]));
        return ids.map((id) => byId.get(id)).filter((row): row is { id: string } => Boolean(row));
    },
};

export const searchRecordsSchema = z.object({
    module: z.enum(GLOBAL_SEARCH_CATEGORIES),
    ids: z.array(z.string().trim().min(1).max(50)).max(MAX_IDS_PER_MODULE),
});

/** Each module's list engine: which of a set of ids the user may open (its row-level access, tickets' team rule included). */
const RECORD_SCOPES: Record<GlobalSearchCategory, { visibleIds(ids: string[], user: AuthUser, action: 'view'): Promise<string[]> }> = {
    leads: leadListQueries,
    opportunities: opportunityListQueries,
    quotations: quotationListQueries,
    organizations: organizationListQueries,
    contacts: contactListQueries,
    tickets: ticketListQueries,
    contracts: contractListQueries,
    products: productListQueries,
};

/** Loads rows by id without an owner filter: call only with ids `RECORD_SCOPES` kept. */
const RECORD_LOADERS: Record<GlobalSearchCategory, (ids: string[], user: AuthUser) => Promise<{ id: string }[]>> = {
    leads: (ids) => leadService.listByIds(ids),
    // Full rows (line items included, CRM-159) with Quote Created / Quote Sent, as POST /api/opportunities/query
    // returns them (CRM-153) plus the lines the drawer shows.
    opportunities: (ids, user) => opportunityFullRowsByIds(ids, user),
    quotations: (ids) => quotationService.listByIds(ids),
    organizations: (ids, user) => organizationService.listByIds(ids, user),
    // The list rows (with Location and the organization's Customer Type), as POST /api/contacts/query (CRM-153).
    contacts: (ids, user) => contactRowsByIds(ids, user),
    tickets: (ids) => ticketService.listByIds(ids),
    contracts: (ids) => contractService.listByIds(ids),
    products: (ids) => productService.listByIds(ids),
};
