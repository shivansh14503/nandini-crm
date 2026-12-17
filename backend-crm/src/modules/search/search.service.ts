import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import { assertPermission, canDo } from '../shared/accessControl.js';
import type { AuthUser } from '../../types/user.types.js';
import type { SeriesModule } from '../document-series/documentSeries.format.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { likeContains } from '../shared/listQuery/criteriaSql.js';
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
import {
    GLOBAL_SEARCH_CATEGORIES,
    SEARCH_MODULES,
    type FieldContext,
    type GlobalSearchCategory,
    type LabelOf,
    type SearchEntity,
    type SearchFieldSpec,
    type SearchModuleSpec,
} from './search.catalog.js';
import {
    builtInLabelOf,
    customFieldIdOf,
    loadGlobalSearchSettings,
    loadSearchFormConfigs,
    searchableCustomFields,
    searchFieldsOnForm,
    type GlobalSearchModuleSettings,
    type GlobalSearchSettings,
} from './search.settings.js';
import { analyze, customFieldText, findMatch, joinParts, type Candidate, type GlobalSearchMatch, type Terms } from './search.terms.js';

export { GLOBAL_SEARCH_CATEGORIES, type GlobalSearchCategory } from './search.catalog.js';
export { searchGrams, type GlobalSearchMatch } from './search.terms.js';

/**
 * Global search: one query across the modules, matched on the fields Admin › Global Search switches on (Jira CRM-574,
 * search.settings.ts): record numbers (Document Series), names, emails, phone numbers, GST Number, PAN, bank account
 * numbers… (search.catalog.ts) and custom fields of the Form Builder. Shapes mirror
 * frontend-crm/src/services/globalSearch.service.ts.
 *
 * The matches (titles, counts, ids) are not limited by row-level access: every user finds every (non-deleted) record,
 * whoever owns it. The records themselves (`records`, the results page's rows) are: only those the user may open.
 */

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
    /**
     * The modules searched (switched on in Admin › Global Search, and viewable by the user), in the admin's order: the
     * UI shows their groups and tabs in it. A module left out has no results.
     */
    modules: GlobalSearchCategory[];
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

/** GET /api/search/settings: what the search box searches for this user (the results page's empty state lists it). */
export interface GlobalSearchSummary {
    /** The modules searched, in the admin's order, with the labels of the fields searched in each. */
    modules: { module: GlobalSearchCategory; fields: string[] }[];
}

/**
 * Cap on the ids returned, and on the matches counted, per module with `ids=true` / `totals=true`. One query reads
 * at most one id past it (`TOP 1001`), which gives the ids, the capped total and `more` together.
 */
export const MAX_IDS_PER_MODULE = 1000;

/**
 * Most records the custom fields of one module add to a search (the most recently updated ones): a custom field match
 * is read as a list of ids, so it is capped like the index's candidates.
 */
export const CUSTOM_MATCH_CAP = 500;

const flag = z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean()).default(false);

/**
 * Typed digits needed before numbers (phones, bank accounts, HSN, running numbers) are matched by any part of them.
 * The navbar suggestions wait for 3; the results page (Enter) passes `minDigits=1` to match even a single digit.
 */
export const DEFAULT_MIN_NUMBER_DIGITS = 3;

export const searchQuerySchema = z.object({
    q: z.string().trim().max(100, { message: 'Search text cannot exceed 100 characters.' }).default(''),
    /** Results per module; without it each module shows its own number of suggestions (Admin › Global Search). */
    limit: z
        .preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(1).max(50).optional())
        .catch(undefined),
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

const perCategory = <T>(value: () => T): Record<GlobalSearchCategory, T> =>
    Object.fromEntries(GLOBAL_SEARCH_CATEGORIES.map((c) => [c, value()])) as Record<GlobalSearchCategory, T>;

// ── One module's search, as the settings have it ────────────────────────────

interface CustomSearchField {
    /** The key its values are stored under (customDataJson, CustomFieldValue.fieldKey). */
    fieldKey: string;
    label: string;
}

/** A field searched, in the admin's order: a built-in one, or a custom field of the Form Builder. */
type PlannedField = { builtIn: SearchFieldSpec; custom?: undefined } | { builtIn?: undefined; custom: CustomSearchField };

interface ModulePlan {
    spec: SearchModuleSpec;
    fields: PlannedField[];
    /** The admin's title / subtitle fields (null: the module's built-in ones). */
    title: SearchFieldSpec | null;
    subtitle: SearchFieldSpec[] | null;
    labelOf: LabelOf;
}

/**
 * The fields a module's settings search, made concrete: built-in fields by key (as the form has them now: one whose
 * form field was deleted is skipped), custom fields by their Form Builder definition (one deleted or changed to a type search can't match since the save is skipped, as is every custom field
 * when the form configs can't be read).
 */
function planModule(module: GlobalSearchCategory, entry: GlobalSearchModuleSettings, configs: FormConfigsPayload | null): ModulePlan {
    const custom = new Map(configs ? searchableCustomFields(configs, module).map((f) => [f.id, f]) : []);
    // Built-in fields whose form field was deleted aren't searched (CRM-597).
    const builtIns = new Map(searchFieldsOnForm(configs, module).map((f) => [f.key, f]));
    const fields = entry.fields.flatMap((field): PlannedField[] => {
        if (!field.enabled) return [];
        const id = customFieldIdOf(field.key);
        if (id === null) {
            const builtIn = builtIns.get(field.key);
            return builtIn ? [{ builtIn }] : [];
        }
        const definition = custom.get(id);
        return definition ? [{ custom: { fieldKey: definition.fieldKey, label: definition.label } }] : [];
    });
    const display = (key: string): SearchFieldSpec[] => {
        const field = builtIns.get(key);
        return field?.display ? [field] : [];
    };
    return {
        spec: SEARCH_MODULES[module],
        fields,
        title: entry.title ? (display(entry.title)[0] ?? null) : null,
        subtitle: entry.subtitle ? entry.subtitle.flatMap(display) : null,
        labelOf: builtInLabelOf(configs, module),
    };
}

const hasEnabledCustomField = (entry: GlobalSearchModuleSettings) => entry.fields.some((f) => f.enabled && customFieldIdOf(f.key) !== null);

interface Context {
    t: Terms;
    shown: Set<SeriesModule>;
    page: number;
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

const NOTHING_FOUND: Found = { rows: [], total: 0, more: false, ids: [] };

/** The ids of a TOP MAX_IDS_PER_MODULE + 1 read: at most MAX_IDS_PER_MODULE of them, their count and whether more matched. */
export function capMatches(matches: { id: string }[]): { ids: string[]; total: number; more: boolean } {
    const more = matches.length > MAX_IDS_PER_MODULE;
    const ids = (more ? matches.slice(0, MAX_IDS_PER_MODULE) : matches).map((r) => r.id);
    return { ids, total: ids.length, more };
}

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
 * Live records of `entity` with `text` in one of the custom fields (`fieldKeys`), most recently updated first, at most
 * CUSTOM_MATCH_CAP. Read from CustomFieldValue, the trigger-kept copy of every record's custom data (code review P2):
 * text and number values, each element of a multi-select, by their first 400 characters (valueKey), seeking the
 * (entity, fieldKey) index instead of parsing every record's JSON.
 */
export async function customFieldMatches(entity: SearchEntity, fieldKeys: readonly string[], text: string): Promise<string[]> {
    if (!fieldKeys.length || !text) return [];
    const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT TOP (${CUSTOM_MATCH_CAP}) [r].[id] FROM [dbo].${Prisma.raw(`[${entity}]`)} AS [r]
        WHERE [r].[isDeleted] = 0 AND [r].[id] IN (
            SELECT [v].[recordId] FROM [dbo].[CustomFieldValue] AS [v]
            WHERE [v].[entity] = ${entity} AND [v].[fieldKey] IN (${Prisma.join(fieldKeys)}) AND [v].[jsonType] IN (1, 2)
                AND [v].[valueKey] LIKE ${likeContains(text)}
        )
        ORDER BY [r].[updatedAt] DESC`);
    return rows.map((r) => r.id);
}

type Where = Record<string, unknown>;

/**
 * A module's `where`: its built-in clauses (narrowed to the index's candidates when the index served the text) or one of
 * the records a custom field matched. Without custom field matches it is the search's plain shape
 * `{ isDeleted, OR: clauses[, id: { in: candidates }] }`.
 */
export function matchWhere(clauses: Where[], candidates: string[] | null, customIds: string[]): Where | null {
    if (!customIds.length) {
        if (!clauses.length || candidates?.length === 0) return null;
        return candidates ? { isDeleted: false, OR: clauses, id: { in: candidates } } : { isDeleted: false, OR: clauses };
    }
    const builtIn = !clauses.length || candidates?.length === 0 ? [] : candidates ? [{ id: { in: candidates }, OR: clauses }] : clauses;
    return { isDeleted: false, OR: [...builtIn, { id: { in: customIds } }] };
}

/** A record's custom data (customDataJson), or an empty object. */
function customData(row: Record<string, unknown>): Record<string, unknown> {
    if (typeof row.customDataJson !== 'string' || !row.customDataJson) return {};
    try {
        const parsed: unknown = JSON.parse(row.customDataJson);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

/** A custom field's values a result may show as its match: its text or number, or each value of a multi-select. */
function customCandidates(data: Record<string, unknown>, field: CustomSearchField): Candidate[] {
    const raw = data[field.fieldKey];
    const values: unknown[] = Array.isArray(raw) ? raw : [raw];
    return values.flatMap((value): Candidate[] =>
        typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) ? [[field.label, String(value)]] : [],
    );
}

/** A result's title and subtitle: the admin's fields when set (an empty title falls back to the built-in one). */
function resultLabels(plan: ModulePlan, row: Record<string, unknown>, ctx: FieldContext): { title: string; subtitle: string } {
    const builtIn = plan.spec.labels(row, ctx.shown);
    if (!plan.title && !plan.subtitle) return builtIn;
    return {
        title: plan.title?.display?.(row, ctx) || builtIn.title,
        subtitle: plan.subtitle ? joinParts(...plan.subtitle.map((field) => field.display?.(row, ctx))) : builtIn.subtitle,
    };
}

/**
 * One module's display rows (`take`: its suggestions, for the navbar) and, for the results page, its matching ids. The
 * ids query (`findIds`: TOP MAX_IDS_PER_MODULE + 1, most recently updated first) also gives the capped total and
 * `more`, so no COUNT over every match is run. Text the search index serves is first narrowed to its candidates
 * (`indexCandidates`); the module's own clauses still decide which of them match, so the results don't change. Custom
 * fields add the records they match (`customFieldMatches`).
 */
async function collect(ctx: Context, plan: ModulePlan, take: number): Promise<Found> {
    const { spec } = plan;
    const fieldCtx: FieldContext = { t: ctx.t, shown: ctx.shown.has(spec.series) };
    /** A field holding another series' numbers (a sub-opportunity's) searches and shows them per that series. */
    const ctxOf = (field: SearchFieldSpec): FieldContext => (field.series ? { ...fieldCtx, shown: ctx.shown.has(field.series) } : fieldCtx);
    const clauses = plan.fields.flatMap((field) => (field.builtIn ? field.builtIn.where(ctxOf(field.builtIn)) : []));
    const customFields = plan.fields.flatMap((field) => (field.custom ? [field.custom] : []));
    const [candidates, customIds] = await Promise.all([
        clauses.length && ctx.t.grams ? indexCandidates(spec.entity, ctx.t.grams) : Promise.resolve(null),
        customFields.length ? customFieldMatches(spec.entity, customFields.map((f) => f.fieldKey), customFieldText(ctx.t)) : Promise.resolve([]),
    ]);
    const where = matchWhere(clauses, candidates, customIds);
    if (!where) return NOTHING_FOUND;
    const [rows, matches] = await Promise.all([
        take > 0 ? spec.find(where, { skip: (ctx.page - 1) * take, take }, customFields.length > 0) : Promise.resolve([]),
        ctx.withTotal || ctx.withIds ? spec.findIds(where, MAX_IDS_PER_MODULE + 1) : Promise.resolve([]),
    ]);
    const { ids, total, more } = capMatches(matches);
    return {
        rows: rows.map((row): GlobalSearchResult => {
            const id = String(row.id);
            const { title, subtitle } = resultLabels(plan, row, fieldCtx);
            const data = customFields.length ? customData(row) : {};
            const matchable = plan.fields.flatMap((field) =>
                field.builtIn ? field.builtIn.values(row, plan.labelOf, ctxOf(field.builtIn)) : customCandidates(data, field.custom),
            );
            return {
                id,
                category: spec.category,
                title,
                subtitle,
                meta: spec.meta(row),
                match: findMatch(ctx.t, [title, subtitle], matchable),
                href: spec.href(id),
            };
        }),
        total,
        more,
        ids: ctx.withIds ? ids : [],
    };
}

/**
 * Empties the categories of modules the user's role can't view (Admin › Roles: View None), after the shared cache, and
 * leaves them out of `modules`. A module at View Own still lists every match, as search always has: opening a record
 * checks access.
 */
export function hideUnviewable(response: GlobalSearchResponse, user: AuthUser): GlobalSearchResponse {
    const hidden = GLOBAL_SEARCH_CATEGORIES.filter((c) => !canDo(user, c, 'view'));
    if (!hidden.length) return response;
    const out: GlobalSearchResponse = {
        modules: response.modules.filter((c) => !hidden.includes(c)),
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

/** The modules switched on, in the admin's order. */
const searchedModules = (settings: GlobalSearchSettings) => settings.order.filter((c) => settings[c].enabled);

function emptyResponse(modules: GlobalSearchCategory[], options: { totals: boolean; ids: boolean }): GlobalSearchResponse {
    return {
        modules,
        results: perCategory(() => []),
        ...(options.totals ? { totals: perCategory(() => 0), more: perCategory(() => false) } : {}),
        ...(options.ids ? { ids: perCategory((): string[] => []) } : {}),
    };
}

async function runSearch(
    q: string,
    options: { limit: number | null; page: number; category?: GlobalSearchCategory; totals: boolean; ids: boolean; minDigits: number },
): Promise<GlobalSearchResponse> {
    const settings = await loadGlobalSearchSettings();
    const modules = searchedModules(settings);
    const searched = options.category ? modules.filter((c) => c === options.category) : modules;
    // Display rows need the Form Builder's labels (the match shown), custom fields their keys.
    const needsConfigs = !options.ids || searched.some((c) => hasEnabledCustomField(settings[c]));
    const [shown, configs] = await Promise.all([shownNumberModules(), needsConfigs ? loadSearchFormConfigs() : Promise.resolve(null)]);
    const ctx: Context = { t: analyze(q, options.minDigits), shown, page: options.page, withTotal: options.totals, withIds: options.ids };
    // Id requests (the results page) need no display rows.
    const takeOf = (c: GlobalSearchCategory) => (options.ids ? 0 : (options.limit ?? settings[c].suggestions));
    const found = await Promise.all(searched.map((c) => collect(ctx, planModule(c, settings[c], configs), takeOf(c))));

    const response = emptyResponse(modules, options);
    searched.forEach((c, i) => {
        response.results[c] = found[i].rows;
        if (response.totals) response.totals[c] = found[i].total;
        if (response.more) response.more[c] = found[i].more;
        if (response.ids) response.ids[c] = found[i].ids;
    });
    return response;
}

export const searchService = {
    /**
     * Each module's suggestions (Admin › Global Search) or up to `limit` matches per module (one module and a page of it
     * with `category` / `page`), plus match counts capped at MAX_IDS_PER_MODULE (`more` past it) with `totals=true` and
     * the matching ids with `ids=true`. Cached briefly; a blank query returns nothing.
     */
    async search(query: unknown, user: AuthUser): Promise<GlobalSearchResponse> {
        return hideUnviewable(await this.searchAll(query), user);
    },

    /** The search as every role with View on every module sees it (the cached part). */
    async searchAll(query: unknown): Promise<GlobalSearchResponse> {
        const { q, limit, page, category, totals, ids, minDigits } = searchQuerySchema.parse(query ?? {});
        if (!q) return emptyResponse(searchedModules(await loadGlobalSearchSettings()), { totals, ids });
        // Everyone sees the same results, so one cache entry per query. Hashed so arbitrary user text never becomes
        // part of a Redis key (or a SCAN pattern). Saving the settings drops every entry (their `afterChange`).
        const digest = createHash('sha256').update(q.toLowerCase()).digest('hex').slice(0, 32);
        const key = CACHE_KEYS.search(`${category ?? 'all'}:${page}:${limit ?? 's'}:${totals ? 't' : '-'}:${ids ? 'i' : '-'}:d${minDigits}:${digest}`);
        // Guarded: every entity write drops `cache:search:*`, so results read while a write commits are not cached.
        return cacheService.getOrSetGuarded(
            key,
            SEARCH_CACHE_TTL_SECONDS,
            () => runSearch(q, { limit: limit ?? null, page, category, totals, ids, minDigits }),
            { placeholderTtlSeconds: SEARCH_PLACEHOLDER_TTL_SECONDS },
        );
    },

    /**
     * What the search box searches for this user: the modules switched on that their role can view, in the admin's
     * order, each with the labels of its fields searched (record numbers only while Document Series shows them).
     */
    async summary(user: AuthUser): Promise<GlobalSearchSummary> {
        const [settings, shown, configs] = await Promise.all([loadGlobalSearchSettings(), shownNumberModules(), loadSearchFormConfigs()]);
        return {
            modules: searchedModules(settings)
                .filter((module) => canDo(user, module, 'view'))
                .map((module) => {
                    const plan = planModule(module, settings[module], configs);
                    const numbersShown = (field: SearchFieldSpec) => shown.has(field.series ?? plan.spec.series);
                    const fields = plan.fields.flatMap((field) => {
                        if (field.custom) return [field.custom.label];
                        if (field.builtIn.kind === 'recordNumber' && !numbersShown(field.builtIn)) return [];
                        return [plan.labelOf(field.builtIn.formKey, field.builtIn.label)];
                    });
                    return { module, fields: [...new Set(fields)] };
                }),
        };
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

    /**
     * Given records as the search box shows a result (the admin's title and subtitle, the state, the link), in the
     * order of `ids`: for lists of records that are not a search (the dashboard's "Recently opened"). Only live
     * records the user may open; nothing for a module their role can't view.
     */
    async cards(module: GlobalSearchCategory, ids: string[], user: AuthUser): Promise<GlobalSearchResult[]> {
        if (ids.length === 0 || !canDo(user, module, 'view')) return [];
        const visible = await RECORD_SCOPES[module].visibleIds(ids, user, 'view');
        if (visible.length === 0) return [];
        const [settings, shown, configs] = await Promise.all([loadGlobalSearchSettings(), shownNumberModules(), loadSearchFormConfigs()]);
        const plan = planModule(module, settings[module], configs);
        const { spec } = plan;
        const fieldCtx: FieldContext = { t: analyze('', DEFAULT_MIN_NUMBER_DIGITS), shown: shown.has(spec.series) };
        const rows = await spec.find({ id: { in: visible } }, { skip: 0, take: visible.length }, false);
        const byId = new Map(
            rows.map((row): [string, GlobalSearchResult] => {
                const id = String(row.id);
                return [id.toLowerCase(), { id, category: module, ...resultLabels(plan, row, fieldCtx), meta: spec.meta(row), href: spec.href(id) }];
            }),
        );
        return ids.flatMap((id) => byId.get(id.toLowerCase()) ?? []);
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
