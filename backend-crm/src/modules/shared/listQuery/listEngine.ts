import { createHash } from 'node:crypto';
import { APPROVAL_STATUS_FIELD, isApprovalModule } from '../../approvals/approval.constants.js';
import { approvalStatusSql, withApprovalStatus } from '../../approvals/approval.status.js';
import { CLOSED_WON_AT_FIELD } from '../../opportunities/opportunity.closedWon.js';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { requirePermission } from '../../../middlewares/authMiddleware.js';
import type { AuthUser } from '../../../types/user.types.js';
import { sendPaginated, sendSuccess, type PaginatedResult } from '../../../utils/apiResponse.js';
import { HttpError } from '../../../utils/httpError.js';
import { requireUser } from '../../../utils/requestContext.js';
import { isRecentViewModule, MAX_RECENT_VIEWS, recentViewsService } from '../../../services/recentViews.service.js';
import { CACHE_KEYS, cacheService, isCachedEntity } from '../../../services/cache.service.js';
import { loadRecordPickerSettings } from '../../record-pickers/recordPickers.setting.js';
import { formFieldsOf, type FormModuleKey } from '../../form-configs/virtualForms.js';
import { formConfigService, type FormConfigsPayload } from '../../form-configs/formConfig.service.js';
import { BUILT_IN_AMOUNT_PREFIX } from '../../scorecards/scorecard.validator.js';
import { noteListExport } from '../../security-alerts/securityAlert.signals.js';
import { exportFieldSetsService } from '../../exports/exportFieldSets.service.js';
import { exportFileOptionsSchema, MAX_FILE_EXPORT_ROWS, sendListExportFile, type PreparedListExport } from '../../exports/listExportFile.js';
import type { AccessAction, PermissionModule } from '../accessControl.js';
import { exportRowLimitOf } from '../accessControl.js';
import { distinctFieldLabels, type ConditionGroup, type ConditionProblem, type ConditionRule } from '../../conditions/core/conditions.js';
import { childKey, childTotalSql, splitChildKey, type ChildTotal } from './childSql.js';
import { compileConditionTree, conditionTreeProblems } from './conditionSql.js';
import { andAll, col, compileCriteria, criteriaProblems, escapeLike, inJsonList, numberField, numberOf, type CriteriaProblem, type SqlFilterField } from './criteriaSql.js';
import { LINKED_IDS, linkIdSql, linkPlan, relatedFilterField, relatedKey, splitRelatedKey, type LinkedIds, type LinkPlan, type RelatedLink, type RelatedSource } from './relatedSql.js';
import { dayTextSql, measureSql, periodSql, utcOffsetMinutes, type DateBucket, type MeasureFn } from './reportSql.js';
import {
    accessScopeSql,
    fieldScalar,
    listCardSchema,
    listCriteriaSchema,
    listQueryBaseSchema,
    loadListQueryContext,
    MAX_EXPORT_ROWS,
    moduleFilterFields,
    orderBySql,
    sortScalar,
    type ListQueryContext,
    type ModuleTableShape,
} from './listQuery.js';

/**
 * The server-side list engine (performance point 1, CRM-152). A module describes its table, quick view pills,
 * built-in cards and search box; the engine turns that into the four list endpoints, so every list screen runs
 * its filters, pills, cards, search, sort, paging, counts and exports in SQL and never downloads the whole table.
 *
 *   POST /api/<module>/query    ListBody     → { data, total, page, limit }
 *   POST /api/<module>/summary  SummaryBody  → ListSummary (pill counts + card counts)
 *   POST /api/<module>/export   ExportBody   → { data, total, truncated }   (Export permission; audited as EXPORT on
 *                                                                           ListExport, SEC-12)
 *   POST /api/<module>/ids      ListBody     → { ids, total, truncated }    ("Select all matching")
 *   POST /api/<module>/count    { criteria } → { total }                    (the Filter dialog's live count)
 *   POST /api/<module>/rows     { ids }      → Dto[]                        (list rows by id, CRM-153)
 *   POST /api/<module>/resolve  ResolveBody  → Dto[]                        (exact label → record, CRM-153; modules
 *                                                                           with a `resolver`)
 *   POST /api/<module>/lookup/recent { criteria?, pill? } → { data, total } (a record picker's recently viewed
 *                                                                           records, CRM-496; modules with recent views)
 *   POST /api/<module>/lookup/picked { id } → { recorded }                  (a record picked in a picker, CRM-496)
 *
 * ListBody = { page, limit, search, sortBy, sortOrder, criteria, pill, bucket, card }.
 * ResolveBody = { value, criteria?, prefer?, limit? }.
 */

export type ListCriteria = z.infer<typeof listQueryBaseSchema>['criteria'];

/** What a module's predicates get: its form configs, the business clock, its filter fields, and its own extras. */
export interface ListParts<X = unknown> {
    /** The signed-in user the list is for. */
    user: AuthUser;
    configs: FormConfigsPayload;
    ctx: ListQueryContext;
    fields: Map<string, SqlFilterField>;
    extra: X;
    /** How a report reads its related records (RPT-06, CRM-406): the fields of its paths are in `fields` as `rel.<token>.<key>`. */
    plan?: LinkPlan;
    /** The totals of child records a report works out (RPT-08), by total id, each as one value per record: they are in `fields` as `child.<id>`. */
    totals?: ReadonlyMap<string, Prisma.Sql>;
}

export interface ListModuleDef<Dto, X = unknown, ExportDto = Dto> {
    /** Form-config module (its fields become filters, sort keys and card fields). Omit for a module without a form. */
    formModule?: FormModuleKey;
    /** Permission module (access scope and route guards). */
    permissionModule: PermissionModule;
    /** `[dbo].[Table]` (the alias is the shape's). */
    table: string;
    shape: ModuleTableShape;
    /**
     * Quick view pills, without `'all'`. A function when they follow the admin's dropdown options (one pill per
     * active option, e.g. `type:<value>`): the request then accepts any pill key and an unknown one means "All".
     */
    pills: readonly string[] | ((parts: ListParts<X>) => readonly string[]);
    pillSql?: (pill: string, user: AuthUser, parts: ListParts<X>) => Prisma.Sql | null;
    /** Built-in cards (used until an admin saves a scorecard), without `'all'`. */
    buckets?: readonly string[];
    bucketSql?: (bucket: string, parts: ListParts<X>) => Prisma.Sql | null;
    /** Field the built-in cards count by. */
    defaultGroupBy: string;
    /**
     * Sort expression for a sort key that isn't a plain column or form field, or that sorts by something else than
     * its column (a user's full name, a country name, a value from another table). Null = the default rules.
     */
    sortExprFor?: (sortBy: string, parts: ListParts<X>) => Prisma.Sql | null;
    /** Sort column when none is asked for. */
    defaultSort?: string;
    /** The search box (null = no search condition). */
    searchSql: (search: string, parts: ListParts<X>, user: AuthUser) => Prisma.Sql | null;
    /** List rows for `ids`, in that order (missing ids dropped): what the table and the drawer's first paint use. */
    rowsByIds: (ids: string[], user: AuthUser) => Promise<Dto[]>;
    /**
     * Full rows when the list rows are lean (CRM-159: e.g. no line items on a page): the CSV export and `fullRows`
     * (the related records endpoint's record). Default: `rowsByIds`.
     */
    fullRowsByIds?: (ids: string[], user: AuthUser) => Promise<ExportDto[]>;
    /** Module data the predicates need (loaded once per request). */
    loadExtra?: (user: AuthUser) => Promise<X>;
    /** Module filter fields on top of the form fields (column filters, pseudo fields). */
    extendFields?: (fields: Map<string, SqlFilterField>, parts: ListParts<X>) => void;
    /** Rows that exist at all (default: `isDeleted = 0`). */
    liveSql?: Prisma.Sql;
    /** Row-level access (default: `accessScopeSql`, owner `assignedTo` / `createdBy`); `list` for the list, reports and exports. */
    accessSql?: (user: AuthUser, action: AccessAction) => Prisma.Sql;
    /**
     * Amount expression for a `sumBy` key the form doesn't know. Default: `builtInAmountExpr` (the scorecard's
     * built-in totals, `builtin.grandTotal` → the column of that name, or a plain column).
     */
    amountExprFor?: (key: string, parts: ListParts<X>) => Prisma.Sql | null;
    /**
     * What a field groups by when its value isn't a column of its own: a form field kept elsewhere (a ticket's Helpdesk
     * Team), or a card field the form doesn't know (default: a column of the same name).
     */
    groupExprFor?: (fieldKey: string, parts: ListParts<X>) => Prisma.Sql | null;
    /**
     * How a typed field value finds its record (`POST /resolve`, CRM-153): the exact (trimmed, case-insensitive) label
     * the pickers write into a field. Modules without one don't get the route.
     */
    resolver?: ListResolver<Dto, X>;
    /**
     * How well a record matches a record picker's search (CRM-496), best first (0 = the label is the text, 1 = it
     * starts with it, 2 = any other match): a picker's search shows its top N, so the best ones must come first. See
     * `labelRankSql`. Without it a search keeps the list's order.
     */
    searchRankSql?: (search: string, parts: ListParts<X>) => Prisma.Sql;
}

/**
 * A record picker's search relevance on one label column (CRM-496): 0 when the label is the text, 1 when it starts
 * with it, 2 otherwise (case-insensitive under the database collation).
 */
export function labelRankSql(label: Prisma.Sql, search: string): Prisma.Sql {
    const text = search.trim();
    return Prisma.sql`(CASE WHEN ${label} = ${text} THEN 0 WHEN ${label} LIKE ${`${escapeLike(text)}%`} THEN 1 ELSE 2 END)`;
}

/** `POST /<module>/lookup/recent` body: the picker's locked filters and fixed pill, as `/lookup` gets them. */
export const recentLookupBodySchema = z.object({
    criteria: listCriteriaSchema.nullish(),
    pill: z.string().trim().min(1).max(250).nullish(),
});

/** `POST /<module>/lookup/picked` body. */
export const pickedBodySchema = z.object({ id: z.string().trim().min(1).max(64) });

/** A module's exact-label lookup (see `ListModuleDef.resolver`). */
export interface ListResolver<Dto, X = unknown> {
    /**
     * Rows that may carry the label `value` (already trimmed). A superset is fine: `labelOf` confirms each candidate,
     * so a label SQL can't express exactly (an opportunity's computed label) still matches the way the browser does.
     */
    candidateSql: (value: string, parts: ListParts<X>) => Prisma.Sql;
    /** The label as the pickers show it (the browser's `LOOKUP_DISPLAY_VALUE`). */
    labelOf: (row: Dto) => string;
    /** Tie-break between same-label records before the newest-first default (e.g. current contacts first). */
    orderSql?: (parts: ListParts<X>) => Prisma.Sql;
    /**
     * When no label matches exactly: another way to the record (organizations: the same legal name written
     * differently). Gets the visible-records predicate (live, access, criteria) and returns ids, best first.
     */
    fallback?: (value: string, scope: { where: Prisma.Sql; user: AuthUser; parts: ListParts<X> }, limit: number) => Promise<string[]>;
}

/** Most ids one `POST /rows` request takes. */
export const MAX_ROWS_BY_IDS = 1000;
/** Most records `POST /resolve` returns. */
export const MAX_RESOLVE_LIMIT = 5;
/** Candidates `POST /resolve` reads before confirming labels in code. */
const RESOLVE_CANDIDATES = 50;

/** How long a list page's match count is reused while nothing in the module is saved (code review N3). */
export const LIST_COUNT_TTL_SECONDS = 60;

/** `POST /<module>/rows` body. */
export const rowsBodySchema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).max(MAX_ROWS_BY_IDS) });

/** `POST /<module>/resolve` body. */
export const resolveBodySchema = z.object({
    /** The typed / picked field text (trimmed; compared case-insensitively). */
    value: z.string().trim().min(1).max(200),
    /** Only records the Filter dialog criteria keep (e.g. a locked picker filter). */
    criteria: listCriteriaSchema.nullish(),
    /** Records these criteria keep come first (e.g. the form's organization). */
    prefer: listCriteriaSchema.nullish(),
    limit: z.coerce.number().int().min(1).max(MAX_RESOLVE_LIMIT).catch(1).default(1),
});

/** Case-insensitive, trimmed label equality (the browser's `sameText`). */
export const sameLabel = (a: string | null | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

export interface ListSummary {
    /** The field the groups are by (echoed, so the screen never reads one grouping as another). */
    groupBy: string;
    /** The total asked for (echoed, so the screen never shows one total's amounts as another's). */
    sumBy: string | null;
    /** Records left by the Filter dialog (what the pills count). */
    total: number;
    pills: Record<string, number>;
    /** Records in the active pill, by their `groupBy` value ('' = empty), with the `sumBy` total. */
    groups: { value: string; count: number; amount: number }[];
    /** Records in the active pill (what the "All" card counts). */
    groupTotal: number;
    groupTotalAmount: number;
}

/**
 * A scorecard's built-in total (`builtin.grandTotal`, …; scorecard.validator.ts) as SQL: the header column of the
 * same name, or Taxable + GST. Also accepts a plain column name. Null when the table has no such total.
 */
export function builtInAmountExpr(shape: ModuleTableShape, key: string): Prisma.Sql | null {
    const name = key.startsWith(BUILT_IN_AMOUNT_PREFIX) ? key.slice(BUILT_IN_AMOUNT_PREFIX.length) : key;
    const A = shape.alias;
    if (name === 'subtotalPlusTax' && shape.columns.has('subtotal') && shape.columns.has('totalTax')) {
        return Prisma.sql`(ISNULL(${col(A, 'subtotal')}, 0) + ISNULL(${col(A, 'totalTax')}, 0))`;
    }
    return shape.columns.has(name) ? col(A, name) : null;
}

const toNumber = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const toNumberOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** A summary report's grouping (RPT-02): a field, and for a date field the period. */
export interface AggregateGroup {
    fieldKey: string;
    bucket?: DateBucket;
}

/** A summary report's total of a number field or a built-in total (`builtin.grandTotal`). */
export interface AggregateMeasure {
    fn: MeasureFn;
    fieldKey: string;
}

/** A report's condition groups (RPT-05): a condition engine tree over the module's filter fields; null = every record. */
export type ListConditions = ConditionGroup | null | undefined;

/**
 * Which records a report reads: its condition groups, the paths of related records whose fields it names
 * (`rel.<token>.<key>`, RPT-06; parents first) and its totals of child records (`child.<id>`, RPT-08). `shown` are the
 * paths its rows list: one row per record of each (relatedSql.ts). `drill` narrows the rows to one mark of the
 * report's chart (RPT-07): those whose grouping has that value, as `aggregate` keys it ('' = the empty group).
 * `narrow` are tests the reader adds on top of the report's own conditions, every one of which must hold (a
 * dashboard's people and period, CRM-595); like a condition, one that can't be tested holds for no record. `ids` are the
 * only records it reads, of those the user may view (the rows of a list that already found them).
 */
export interface ReportScope {
    conditions: ListConditions;
    narrow?: readonly ConditionRule[];
    ids?: readonly string[];
    links?: readonly RelatedLink[];
    shown?: readonly string[];
    totals?: readonly ChildTotal[];
    drill?: readonly { group: AggregateGroup; value: string }[];
}

export interface AggregateInput extends ReportScope {
    groups: readonly AggregateGroup[];
    measures: readonly AggregateMeasure[];
    /** Most group rows returned (the largest groups first). */
    maxRows: number;
}

/** What `aggregate` answers: one row per group (keys in `groups` order, '' = empty), plus the totals of every record. */
export interface AggregateResult {
    rows: { keys: string[]; count: number; values: (number | null)[] }[];
    total: { count: number; values: (number | null)[] };
    /** More groups than `maxRows`: the smallest were left out (the totals still count them). */
    truncated: boolean;
}

/** One row of a report: a record's id, and the id of its record (or null) of each path the report shows. */
interface ReportRowKey {
    id: string;
    linked: LinkedIds;
}

/** Record date columns a report can group by, besides the module's form fields (Closed Won On: opportunities only). */
const RECORD_DATE_COLUMNS = new Set(['createdAt', 'updatedAt', CLOSED_WON_AT_FIELD]);
const DATE_TYPES = new Set(['date', 'datetime']);

const asEnum = (values: readonly string[]) => z.enum(['all', ...values] as [string, ...string[]]);

/** Load full rows by id in chunks under SQL Server's parameter limit, keeping the order of `ids`. */
export async function loadRowsByIds<Row extends { id: string }, Dto>(
    ids: string[],
    find: (chunk: string[]) => Promise<Row[]>,
    toDto: (row: Row) => Dto,
): Promise<Dto[]> {
    const byId = new Map<string, Dto>();
    for (let i = 0; i < ids.length; i += 1000) {
        for (const row of await find(ids.slice(i, i + 1000))) byId.set(row.id, toDto(row));
    }
    return ids.map((id) => byId.get(id)).filter((r): r is Awaited<Dto> => r !== undefined) as Dto[];
}

/** What a list export answers (`POST /<module>/export`). */
export interface ListExportResult<T> {
    data: T[];
    total: number;
    truncated: boolean;
    /** The most rows this export could hold: the role's export limit or MAX_EXPORT_ROWS, whichever is lower. */
    limit: number;
    /** Which limit cut the export: the role's (Admin › Roles, DAT-05) or the system's; null when everything fit. */
    limitedBy: 'role' | 'system' | null;
}

/** The export cap of `user`: their role's export limit when below MAX_EXPORT_ROWS. Pure over the role snapshot. */
export function exportLimitFor(user: Pick<AuthUser, 'role'>, systemLimit: number = MAX_EXPORT_ROWS): { limit: number; roleLimited: boolean } {
    const roleLimit = exportRowLimitOf(user);
    return roleLimit !== null && roleLimit < systemLimit ? { limit: roleLimit, roleLimited: true } : { limit: systemLimit, roleLimited: false };
}

export function createListQueries<Dto, X = unknown, ExportDto = Dto>(def: ListModuleDef<Dto, X, ExportDto>) {
    const { shape } = def;
    const A = shape.alias;
    // Records of an approval module carry their Approval Status (CRM-652) in lists, exports and reports.
    const statusModule = def.formModule && isApprovalModule(def.formModule) ? def.formModule : null;
    const withStatus = async <T,>(rows: T[]): Promise<T[]> => (statusModule ? withApprovalStatus(statusModule, rows) : rows);
    const rowsByIds = async (ids: string[], user: AuthUser): Promise<Dto[]> => withStatus(await def.rowsByIds(ids, user));
    const fullRowsOf = def.fullRowsByIds ?? (def.rowsByIds as unknown as (ids: string[], user: AuthUser) => Promise<ExportDto[]>);
    const fullRowsByIds = async (ids: string[], user: AuthUser): Promise<ExportDto[]> => withStatus(await fullRowsOf(ids, user));
    const FROM = Prisma.raw(`${def.table} AS [${A}]`);
    const dynamicPills = typeof def.pills === 'function';
    const pillSchema = (dynamicPills ? z.string().trim().min(1).max(250) : asEnum(def.pills as readonly string[])).catch('all').default('all');
    const pillsOf = (parts: ListParts<X>) => (typeof def.pills === 'function' ? def.pills(parts) : def.pills);

    const viewSchema = z.object({
        pill: pillSchema,
        /** Built-in card. Ignored when `card` is given. */
        bucket: asEnum(def.buckets ?? []).catch('all').default('all'),
        /** A scorecard card: records whose field holds this value. */
        card: listCardSchema.nullish(),
    });
    const listBodySchema = listQueryBaseSchema.merge(viewSchema);
    const exportBodySchema = listBodySchema.extend({
        /** Export only these records (the selection), in the list's order. */
        ids: z.array(z.string().min(1).max(64)).max(MAX_EXPORT_ROWS).optional(),
    });
    const summaryBodySchema = listQueryBaseSchema.pick({ criteria: true }).extend({
        pill: pillSchema,
        /** Field the cards count by (the built-in cards' field, else the scorecard's dropdown field). */
        groupBy: z.string().min(1).max(100).default(def.defaultGroupBy),
        /** Amount / number field the cards total (scorecard currency field). */
        sumBy: z.string().min(1).max(100).nullish(),
    });
    const countBodySchema = listQueryBaseSchema.pick({ criteria: true });
    type ListBody = z.infer<typeof listBodySchema>;

    const formFields = (configs: FormConfigsPayload) => (def.formModule ? formFieldsOf(configs, def.formModule) : []);
    /** Form field key → label (repeated labels with their section), for messages. */
    const fieldLabels = (parts: ListParts<X>) => distinctFieldLabels(formFields(parts.configs).filter((f) => !f.isDeleted));

    async function loadParts(user: AuthUser, { links = [], shown = [], totals: childTotals = [] }: Pick<ReportScope, 'links' | 'shown' | 'totals'> = {}): Promise<ListParts<X>> {
        const [configs, ctx, extra] = await Promise.all([
            formConfigService.getAllConfigs(true),
            loadListQueryContext(),
            def.loadExtra ? def.loadExtra(user) : Promise.resolve(undefined as X),
        ]);
        const fields = def.formModule ? moduleFilterFields(def.formModule, shape, configs, ctx) : new Map<string, SqlFilterField>();
        const plan = linkPlan(shape, links, shown);
        const totals = new Map<string, Prisma.Sql>();
        const parts: ListParts<X> = { user, configs, ctx, fields, extra, plan, totals };
        def.extendFields?.(fields, parts);
        // A related module's filter fields, as fields of this one (RPT-06).
        for (const link of plan.links.values()) {
            for (const [key, field] of link.source.fields) fields.set(relatedKey(link.key, key), relatedFilterField(relatedKey(link.key, key), plan, link.key, field));
        }
        // A total of child records, as a number field of this module (RPT-08).
        for (const total of childTotals) {
            const value = childTotalSql(total, col(A, 'id'), ctx);
            if (!value) continue;
            totals.set(total.id, value);
            fields.set(childKey(total.id), numberField(childKey(total.id), value));
        }
        return parts;
    }

    const live = def.liveSql ?? Prisma.sql`${col(A, 'isDeleted')} = 0`;
    /** `repeated`: the predicate is written once per condition of another module's query, so its owner list stays one parameter. */
    const access = (user: AuthUser, action: AccessAction = 'list', repeated = false) =>
        def.accessSql ? def.accessSql(user, action) : accessScopeSql(user, def.permissionModule, A, action, repeated ? 0 : undefined);

    /**
     * Live, visible to the user, and kept by the Filter dialog: what the pills count. Visible by the list's scope
     * (`list`, View) or, for a form's record pickers, the scope records open at (`view`, `openLevel`, CRM-494).
     */
    const baseWhere = (user: AuthUser, parts: ListParts<X>, criteria: ListCriteria, action: AccessAction = 'list') =>
        andAll([live, access(user, action), ...compileCriteria(criteria, parts.fields, parts.ctx)]);

    /** Live, visible to the user, and kept by a report's condition groups (and its chart mark, when drilled into). */
    const conditionsWhere = (user: AuthUser, parts: ListParts<X>, { conditions, narrow = [], drill = [], ids }: Pick<ReportScope, 'conditions' | 'narrow' | 'drill' | 'ids'>) => {
        const tree = compileConditionTree(conditions, parts.fields, parts.ctx);
        const narrowed = narrow.length ? compileConditionTree({ match: 'all', conditions: [...narrow] }, parts.fields, parts.ctx) : null;
        const offset = utcOffsetMinutes(parts.ctx.timeZone);
        const marks = drill.map(({ group, value }) => {
            const expr = reportGroupExpr(parts, group, offset);
            // An unknown grouping matches nothing rather than everything.
            return expr ? Prisma.sql`${expr} = ${value}` : Prisma.sql`1 = 0`;
        });
        const listed = ids ? [inJsonList(col(A, 'id'), ids)] : [];
        return andAll([live, access(user), ...listed, ...[tree, narrowed].flatMap((sql) => (sql ? [Prisma.sql`(${sql})`] : [])), ...marks]);
    };

    const pillWhere = (pill: string, user: AuthUser, parts: ListParts<X>) =>
        pill === 'all' || !def.pillSql || !pillsOf(parts).includes(pill) ? null : def.pillSql(pill, user, parts);

    /** A field's value as text for grouping / card matching (null when the field has no single value). */
    function groupExpr(parts: ListParts<X>, fieldKey: string): Prisma.Sql | null {
        const field = formFields(parts.configs).find((f) => f.fieldKey === fieldKey && !f.isDeleted);
        let expr = (field ? fieldScalar(shape, field) : null) ?? def.groupExprFor?.(fieldKey, parts) ?? null;
        if (!field) expr ??= (statusModule && fieldKey === APPROVAL_STATUS_FIELD ? approvalStatusSql(statusModule, col(A, 'id')) : shape.columns.has(fieldKey) ? col(A, fieldKey) : null);
        return expr ? Prisma.sql`ISNULL(CAST(${expr} AS NVARCHAR(400)), '')` : null;
    }

    /** A number field's value, or a built-in total (`builtin.grandTotal`, the module's `amountExprFor`); null when unknown. */
    function amountExpr(parts: ListParts<X>, key: string): Prisma.Sql | null {
        const total = splitChildKey(key);
        if (total) return parts.totals?.get(total) ?? null;
        const rel = splitRelatedKey(key);
        if (rel) {
            // A related record's number: NULL in a row without one.
            const expr = parts.plan?.links.get(rel.link)?.source.amountExpr(rel.key);
            return expr ? (parts.plan?.value(rel.link, expr) ?? null) : null;
        }
        const field = formFields(parts.configs).find((f) => f.fieldKey === key && !f.isDeleted);
        if (field) return fieldScalar(shape, field);
        return def.amountExprFor?.(key, parts) ?? builtInAmountExpr(shape, key);
    }

    /** A report group as SQL text: a date field's period key, else the field's value (as `groupExpr`). */
    function reportGroupExpr(parts: ListParts<X>, group: AggregateGroup, offsetMinutes: number): Prisma.Sql | null {
        const rel = splitRelatedKey(group.fieldKey);
        if (rel) {
            // A related record's field: grouped as its own module groups it; no related record = the empty group.
            const expr = parts.plan?.links.get(rel.link)?.source.groupExpr({ ...group, fieldKey: rel.key }, offsetMinutes);
            const value = expr ? parts.plan?.value(rel.link, expr) : null;
            return value ? Prisma.sql`ISNULL(${value}, '')` : null;
        }
        const field = formFields(parts.configs).find((f) => f.fieldKey === group.fieldKey && !f.isDeleted);
        let day: Prisma.Sql | null = null;
        if (field && DATE_TYPES.has(field.fieldType)) {
            const scalar = fieldScalar(shape, field);
            const storage = !field.isSystem ? 'text' : shape.dayColumns.has(field.fieldKey) || shape.wallClockColumns?.has(field.fieldKey) ? 'day' : 'timestamp';
            day = scalar ? dayTextSql(scalar, storage, offsetMinutes) : null;
        } else if (!field && RECORD_DATE_COLUMNS.has(group.fieldKey)) {
            day = dayTextSql(col(A, group.fieldKey), 'timestamp', offsetMinutes);
        }
        if (day) return Prisma.sql`ISNULL(${periodSql(day, group.bucket ?? 'day', parts.ctx.today)}, '')`;
        return groupExpr(parts, group.fieldKey);
    }

    function cardWhere(view: Pick<ListBody, 'card' | 'bucket'>, parts: ListParts<X>): Prisma.Sql | null {
        if (view.card) {
            const expr = groupExpr(parts, view.card.fieldKey);
            // An unknown card field matches nothing rather than everything.
            return expr ? Prisma.sql`${expr} = ${view.card.value}` : Prisma.sql`1 = 0`;
        }
        return view.bucket === 'all' || !def.bucketSql ? null : def.bucketSql(view.bucket, parts);
    }

    function rowsWhere(user: AuthUser, parts: ListParts<X>, body: ListBody, action: AccessAction = 'list'): Prisma.Sql {
        return andAll(
            [
                baseWhere(user, parts, body.criteria, action),
                pillWhere(body.pill, user, parts),
                cardWhere(body, parts),
                body.search ? def.searchSql(body.search, parts, user) : null,
            ].filter((p): p is Prisma.Sql => Boolean(p)),
        );
    }

    /** What a sort key sorts by: the module's own expression, a form field or a column; null for an unknown key. */
    const sortExpr = (parts: ListParts<X>, sortBy: string): Prisma.Sql | null => def.sortExprFor?.(sortBy, parts) ?? sortScalar(shape, parts.configs, def.formModule, sortBy);

    function order(parts: ListParts<X>, body: Pick<ListBody, 'sortBy' | 'sortOrder'>): Prisma.Sql {
        const rel = body.sortBy ? splitRelatedKey(body.sortBy) : null;
        const linked = rel ? parts.plan?.links.get(rel.link)?.source.sortExpr(rel.key) : null;
        const total = body.sortBy ? splitChildKey(body.sortBy) : null;
        const custom = total ? parts.totals?.get(total) : rel && linked ? parts.plan?.value(rel.link, linked) : body.sortBy ? def.sortExprFor?.(body.sortBy, parts) : null;
        if (custom) return Prisma.sql`${custom} ${Prisma.raw(body.sortOrder === 'asc' ? 'ASC' : 'DESC')}, ${col(A, 'id')} ASC`;
        return orderBySql(shape, parts.configs, def.formModule, body.sortBy, body.sortOrder, def.defaultSort);
    }

    /**
     * A record picker's search order (CRM-496): the best matches (`searchRankSql`), then the records the user viewed
     * lately, then the list's order. A column sort asked for wins.
     */
    async function lookupOrder(user: AuthUser, parts: ListParts<X>, body: ListBody): Promise<Prisma.Sql> {
        const base = order(parts, body);
        if (!body.search || body.sortBy) return base;
        const rank = def.searchRankSql?.(body.search, parts);
        const recent = isRecentViewModule(def.permissionModule) ? await recentViewsService.list(user.id, def.permissionModule) : [];
        const viewed = recent.length ? Prisma.sql`CASE WHEN ${inJsonList(col(A, 'id'), recent)} THEN 0 ELSE 1 END` : null;
        const first = [rank, viewed].filter((x): x is Prisma.Sql => x !== null && x !== undefined);
        return first.length ? Prisma.sql`${Prisma.join(first, ', ')}, ${base}` : base;
    }

    /** A report's order: its sort, then the related records its rows list, so a record's rows stay together and pages don't overlap. */
    function reportOrder(parts: ListParts<X>, body: Pick<ListBody, 'sortBy' | 'sortOrder'>): Prisma.Sql {
        const ids = parts.plan?.ids() ?? [];
        return ids.length ? Prisma.sql`${order(parts, body)}, ${Prisma.join(ids, ', ')}` : order(parts, body);
    }

    /**
     * Live records the user may see whose id is one of `ids`, in the order of `ids` (unknown / hidden ones dropped):
     * by the list's scope (`list`, View) or the scope records open at (`view`, `openLevel`).
     */
    async function visibleIds(user: AuthUser, ids: string[], action: AccessAction = 'list'): Promise<string[]> {
        if (ids.length === 0) return [];
        const unique = [...new Set(ids)];
        const scoped = andAll([live, access(user, action), inJsonList(col(A, 'id'), unique)]);
        const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${col(A, 'id')} AS [id] FROM ${FROM} WHERE ${scoped}`);
        const found = new Set(rows.map((r) => r.id.toLowerCase()));
        return unique.filter((id) => found.has(id.toLowerCase()));
    }

    /**
     * COUNT of the matches plus the ids of one window of them, in the list's order. With `cacheCount` (list pages) the
     * COUNT is cached briefly (`cachedCount`), so paging and sorting don't count every match again.
     */
    async function idWindow(where: Prisma.Sql, orderBy: Prisma.Sql, skip: number, take: number, { cacheCount = false } = {}) {
        const countSql = Prisma.sql`SELECT COUNT(*) AS [total] FROM ${FROM} WHERE ${where}`;
        const countAll = async () => toNumber((await prisma.$queryRaw<{ total: number }[]>(countSql))[0]?.total);
        const [total, idRows] = await Promise.all([
            cacheCount ? cachedCount(countSql, countAll) : countAll(),
            prisma.$queryRaw<{ id: string }[]>(
                Prisma.sql`SELECT ${col(A, 'id')} AS [id] FROM ${FROM} WHERE ${where} ORDER BY ${orderBy} OFFSET ${skip} ROWS FETCH NEXT ${take} ROWS ONLY`,
            ),
        ]);
        return { total, ids: idRows.map((r) => r.id) };
    }

    /**
     * A list page's COUNT through Redis (code review N3): keyed by a hash of the COUNT's SQL and values (the filters,
     * search, pill and the user's access scope), so moving to another page or sorting reuses it. Every write of the
     * module drops it (`invalidateEntityCaches`, the `counts:<module>` area); a change elsewhere that moves a related
     * filter's result (an organization field on the contacts list) shows within LIST_COUNT_TTL_SECONDS.
     */
    function cachedCount(countSql: Prisma.Sql, countAll: () => Promise<number>): Promise<number> {
        const module = def.permissionModule;
        if (!isCachedEntity(module)) return countAll();
        const hash = createHash('sha256').update(countSql.sql).update('\u0000').update(JSON.stringify(countSql.values)).digest('hex').slice(0, 32);
        return cacheService.getOrSetGuarded(CACHE_KEYS.listCount(module, hash), LIST_COUNT_TTL_SECONDS, countAll);
    }

    /**
     * COUNT of a report's rows plus one window of them, in its order: each row is a record with the id of its record
     * (or null) of every path the report shows. `where` and `orderBy` were written with `parts`.
     */
    async function rowWindow(parts: ListParts<X>, where: Prisma.Sql, orderBy: Prisma.Sql, skip: number, take: number): Promise<{ total: number; rows: ReportRowKey[] }> {
        const shown = parts.plan?.shown ?? [];
        const ids = (parts.plan?.ids() ?? []).map((id, i) => Prisma.sql`, ${id} AS ${Prisma.raw(`[r${i}]`)}`);
        const idsSql = ids.length ? Prisma.join(ids, '') : Prisma.empty;
        const from = Prisma.sql`${FROM}${parts.plan?.joins() ?? Prisma.empty}`;
        const [countRows, idRows] = await Promise.all([
            prisma.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT COUNT(*) AS [total] FROM ${from} WHERE ${where}`),
            prisma.$queryRaw<Record<string, string | null>[]>(
                Prisma.sql`SELECT ${col(A, 'id')} AS [id]${idsSql} FROM ${from} WHERE ${where} ORDER BY ${orderBy} OFFSET ${skip} ROWS FETCH NEXT ${take} ROWS ONLY`,
            ),
        ]);
        return {
            total: toNumber(countRows[0]?.total),
            rows: idRows.map((r) => ({ id: String(r.id), linked: Object.fromEntries(shown.map((key, i) => [key, r[`r${i}`] ?? null])) })),
        };
    }

    /** The full rows of a report's rows, in that order, each carrying its related records' ids (`LINKED_IDS`). */
    async function reportRows(keys: readonly ReportRowKey[], user: AuthUser): Promise<ExportDto[]> {
        const records = await fullRowsByIds([...new Set(keys.map((k) => k.id))], user);
        const byId = new Map(records.map((r) => [String((r as { id?: unknown }).id ?? '').toLowerCase(), r]));
        return keys.flatMap((key) => {
            const record = byId.get(key.id.toLowerCase());
            return record ? [{ ...record, [LINKED_IDS]: key.linked }] : [];
        });
    }

    /**
     * The ids an export writes, in the list's order: every matching record, or just the selected `ids`, at most the
     * user's role export limit (Admin › Roles, DAT-05) and `systemLimit`. `limitedBy` says which cap cut it (null when
     * everything fit).
     */
    async function exportIdList(input: ListBody & { ids?: string[] }, user: AuthUser, systemLimit: number, report?: ReportScope) {
        const parts = await loadParts(user, report);
        const { limit, roleLimited } = exportLimitFor(user, systemLimit);
        const done = (ids: string[], total: number, rows?: ReportRowKey[]) => ({
            ids,
            total,
            limit,
            limitedBy: total > ids.length ? (roleLimited ? ('role' as const) : ('system' as const)) : null,
            rows,
        });
        if (input.ids) {
            // The selection may span pages and views: only the access scope (and the export limit) limits it. One
            // query (the ids as one JSON parameter), in the list's order.
            if (input.ids.length === 0) return done([], 0);
            const scoped = andAll([live, access(user), inJsonList(col(A, 'id'), input.ids)]);
            const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${col(A, 'id')} AS [id] FROM ${FROM} WHERE ${scoped} ORDER BY ${order(parts, input)}`);
            return done(
                rows.slice(0, limit).map((r) => r.id),
                rows.length,
            );
        }
        if (report) {
            const { total, rows } = await rowWindow(parts, conditionsWhere(user, parts, report), reportOrder(parts, input), 0, limit);
            // A row is named by its place: a record with three quotations is three rows of the file.
            return done(
                rows.map((_row, i) => String(i)),
                total,
                rows,
            );
        }
        const { total, ids } = await idWindow(rowsWhere(user, parts, input), order(parts, input), 0, limit);
        return done(ids, total);
    }

    const queries = {
        listBodySchema,
        exportBodySchema,
        summaryBodySchema,
        /** The module table's alias in every query (for predicates other modules write against it). */
        alias: A,
        permissionModule: def.permissionModule,
        /** Whether `resolve` is available (the module has a `resolver`). */
        canResolve: Boolean(def.resolver),

        /** One page of the list. */
        async query(body: unknown, user: AuthUser, action: AccessAction = 'list'): Promise<PaginatedResult<Dto>> {
            const input = listBodySchema.parse(body ?? {});
            const parts = await loadParts(user);
            const orderBy = action === 'view' ? await lookupOrder(user, parts, input) : order(parts, input);
            const { total, ids } = await idWindow(rowsWhere(user, parts, input, action), orderBy, (input.page - 1) * input.limit, input.limit, { cacheCount: true });
            return { data: await rowsByIds(ids, user), total, page: input.page, limit: input.limit };
        },

        /**
         * The ids of `ids` the user may see, in the order asked (unknown, deleted and hidden ones dropped): by the scope
         * records open at (`view`, the default) or the list's (`list`). For callers that load rows another way, such as
         * global search's results page.
         */
        visibleIds: (ids: string[], user: AuthUser, action: AccessAction = 'view'): Promise<string[]> => visibleIds(user, ids, action),

        /** Whether the module keeps recent views (a picker's `lookupRecent` / `picked`). */
        hasRecentViews: isRecentViewModule(def.permissionModule),

        /**
         * A record picker opened with nothing typed (CRM-496): the user's recently viewed records of the module, most
         * recent first, at most the admin's Records shown (`customization.recordPickers`), none while Recently viewed
         * is off. Only live records the user may open (`view`) that the picker's own filters and pill keep, so a
         * deleted, hidden or filtered-out record never shows. `total` = how many such records were found.
         */
        async lookupRecent(body: unknown, user: AuthUser): Promise<{ data: Dto[]; total: number }> {
            const input = recentLookupBodySchema.parse(body ?? {});
            const module = def.permissionModule;
            if (!isRecentViewModule(module)) return { data: [], total: 0 };
            const settings = await loadRecordPickerSettings();
            if (!settings.showRecent) return { data: [], total: 0 };
            const recent = await recentViewsService.list(user.id, module, MAX_RECENT_VIEWS);
            if (recent.length === 0) return { data: [], total: 0 };
            const parts = await loadParts(user);
            const view = listBodySchema.parse({ criteria: input.criteria ?? undefined, pill: input.pill ?? undefined });
            const where = andAll([rowsWhere(user, parts, view, 'view'), inJsonList(col(A, 'id'), recent)]);
            const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${col(A, 'id')} AS [id] FROM ${FROM} WHERE ${where}`);
            const found = new Set(rows.map((r) => r.id.toLowerCase()));
            const ids = recent.filter((id) => found.has(id.toLowerCase()));
            return { data: await rowsByIds(ids.slice(0, settings.resultLimit), user), total: ids.length };
        },

        /** A record picked in a picker (CRM-496): a view, when the user may open it. */
        async picked(body: unknown, user: AuthUser): Promise<{ recorded: boolean }> {
            const { id } = pickedBodySchema.parse(body ?? {});
            const module = def.permissionModule;
            if (!isRecentViewModule(module)) return { recorded: false };
            const [visible] = await visibleIds(user, [id], 'view');
            if (!visible) return { recorded: false };
            await recentViewsService.record(user.id, module, visible);
            return { recorded: true };
        },

        /** Pill counts (over the filtered records) and card counts (over the active pill). */
        async summary(body: unknown, user: AuthUser, action: AccessAction = 'list'): Promise<ListSummary> {
            const input = summaryBodySchema.parse(body ?? {});
            const parts = await loadParts(user);
            const base = baseWhere(user, parts, input.criteria, action);
            // Each record's pill flags are worked out in a derived table and summed outside it: SQL Server allows no
            // subquery inside SUM, and a pill's condition may be one (Tickets' SLA breached, CRM-692).
            // Pill columns are aliased by position: pill keys never reach the SQL text.
            const pills = pillsOf(parts);
            const alias = (i: number) => Prisma.raw(`[p${i}]`);
            const flags = pills.map((p, i) => Prisma.sql`, CASE WHEN ${pillWhere(p, user, parts) ?? Prisma.sql`1 = 0`} THEN 1 ELSE 0 END AS ${alias(i)}`);
            const sums = pills.map((_, i) => Prisma.sql`, SUM([f].${alias(i)}) AS ${alias(i)}`);
            const pillsQuery = prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
                SELECT COUNT(*) AS [total]${pills.length ? Prisma.join(sums, '') : Prisma.empty}
                FROM (SELECT 1 AS [live]${pills.length ? Prisma.join(flags, '') : Prisma.empty} FROM ${FROM} WHERE ${base}) AS [f]`);

            const known = groupExpr(parts, input.groupBy);
            const groupBy = known ?? groupExpr(parts, def.defaultGroupBy) ?? Prisma.sql`''`;
            const sumScalar = input.sumBy ? amountExpr(parts, input.sumBy) : null;
            const amount = sumScalar ? numberOf(sumScalar) : Prisma.sql`CAST(0 AS DECIMAL(19, 4))`;
            const pill = pillWhere(input.pill, user, parts);
            const inPill = pill ? Prisma.sql`${base} AND ${pill}` : base;
            // Grouped through a derived table: SQL Server won't match a parameterized GROUP BY expression to the SELECT's.
            const groupsQuery = prisma.$queryRaw<{ value: string; count: number; amount: unknown }[]>(Prisma.sql`
                SELECT [t].[value], COUNT(*) AS [count], SUM(ISNULL([t].[amount], 0)) AS [amount]
                FROM (SELECT ${groupBy} AS [value], ${amount} AS [amount] FROM ${FROM} WHERE ${inPill}) AS [t]
                GROUP BY [t].[value]`);

            const [[pillRow], groups] = await Promise.all([pillsQuery, groupsQuery]);
            const rows = groups.map((g) => ({ value: g.value ?? '', count: toNumber(g.count), amount: toNumber(g.amount) }));
            return {
                groupBy: known ? input.groupBy : def.defaultGroupBy,
                sumBy: input.sumBy ?? null,
                total: toNumber(pillRow?.total),
                pills: Object.fromEntries(pills.map((p, i) => [p, toNumber(pillRow?.[`p${i}`])])),
                groups: rows,
                groupTotal: rows.reduce((n, g) => n + g.count, 0),
                groupTotalAmount: rows.reduce((n, g) => n + g.amount, 0),
            };
        },

        /**
         * Every matching record, or just `ids`, in the list's order, for the CSV export: at most the user's role export
         * limit (Admin › Roles, DAT-05) and MAX_EXPORT_ROWS. `limit` is the cap that applied, `limitedBy` which one
         * cut the export (null when everything fit).
         */
        async exportRows(body: unknown, user: AuthUser): Promise<ListExportResult<ExportDto>> {
            const input = exportBodySchema.parse(body ?? {});
            const { ids, total, limit, limitedBy } = await exportIdList(input, user, MAX_EXPORT_ROWS);
            return { data: await fullRowsByIds(ids, user), total, truncated: total > ids.length, limit, limitedBy };
        },

        /**
         * A server-built export file (DAT-05 PR B): the ids to write (at most the role's export limit and
         * MAX_FILE_EXPORT_ROWS), and how to read their full rows in batches. Null for a module without a form.
         * With `report`, the rows are the ones a report lists (its condition groups, one row per related record it
         * shows) instead of the list view's: `ids` then name the rows by their place, and each row carries `LINKED_IDS`.
         */
        async prepareExportFile(body: unknown, user: AuthUser, report?: ReportScope): Promise<PreparedListExport | null> {
            if (!def.formModule) return null;
            const input = exportBodySchema.merge(exportFileOptionsSchema).parse(body ?? {});
            const { ids, total, limitedBy, rows } = await exportIdList(input, user, MAX_FILE_EXPORT_ROWS, report);
            return {
                formModule: def.formModule,
                ids,
                total,
                limitedBy,
                selection: input.ids ? 'ids' : 'view',
                options: { format: input.format, fieldSetId: input.fieldSetId, allFields: input.allFields },
                rowsFor: (chunk) => (rows ? reportRows(chunk.map((place) => rows[Number(place)]), user) : fullRowsByIds(chunk, user)),
            };
        },

        /** The form module (null for lists without a form): what its export files and field sets are built from. */
        formModule: def.formModule ?? null,

        /** How many records a Filter dialog draft keeps (its live "N matching records" line). */
        async count(body: unknown, user: AuthUser): Promise<{ total: number }> {
            const input = countBodySchema.parse(body ?? {});
            const parts = await loadParts(user);
            const rows = await prisma.$queryRaw<{ total: number }[]>(
                Prisma.sql`SELECT COUNT(*) AS [total] FROM ${FROM} WHERE ${baseWhere(user, parts, input.criteria)}`,
            );
            return { total: toNumber(rows[0]?.total) };
        },

        /**
         * List rows for `ids` (at most 1,000): live records the user may open (`view`: a form shows the record its
         * field holds even when the module's list is hidden, CRM-494), in the order asked, with the list's derived
         * fields (`rowsByIds`). Unknown, deleted and hidden ids are left out.
         */
        async rows(body: unknown, user: AuthUser): Promise<Dto[]> {
            const input = rowsBodySchema.parse(body ?? {});
            return rowsByIds(await visibleIds(user, input.ids, 'view'), user);
        },

        /**
         * `rows`, but full (`fullRowsByIds`: e.g. with line items, CRM-159). Server-side callers only: reports (the
         * list's scope, the default) and the related records endpoint, which reads one record the user opens and its
         * lines (`view`, the scope records open at, CRM-493).
         */
        async fullRows(body: unknown, user: AuthUser, action: AccessAction = 'list'): Promise<ExportDto[]> {
            const input = rowsBodySchema.parse(body ?? {});
            return fullRowsByIds(await visibleIds(user, input.ids, action), user);
        },

        /**
         * The records whose label is exactly `value` (trimmed, case-insensitive), at most `limit`, best first: those
         * `prefer` keeps, then the module's tie-break, then newest. Only live records the user may open (`view`, as the
         * form pickers, CRM-494), kept by `criteria`. Falls back to the module's `fallback` when nothing matches exactly.
         */
        async resolve(body: unknown, user: AuthUser): Promise<Dto[]> {
            const resolver = def.resolver;
            if (!resolver) return [];
            const input = resolveBodySchema.parse(body ?? {});
            const parts = await loadParts(user);
            const scope = baseWhere(user, parts, input.criteria, 'view');
            const preferParts = compileCriteria(input.prefer, parts.fields, parts.ctx);
            const orderBy = [
                preferParts.length ? Prisma.sql`CASE WHEN ${andAll(preferParts)} THEN 0 ELSE 1 END` : null,
                resolver.orderSql ? resolver.orderSql(parts) : null,
                Prisma.sql`${col(A, 'createdAt')} DESC`,
                Prisma.sql`${col(A, 'id')} ASC`,
            ].filter((p): p is Prisma.Sql => Boolean(p));
            const candidates = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
                SELECT TOP (${RESOLVE_CANDIDATES}) ${col(A, 'id')} AS [id] FROM ${FROM}
                WHERE ${scope} AND (${resolver.candidateSql(input.value, parts)})
                ORDER BY ${Prisma.join(orderBy, ', ')}`);
            const rows = await def.rowsByIds(
                candidates.map((r) => r.id),
                user,
            );
            const exact = rows.filter((row) => sameLabel(resolver.labelOf(row), input.value)).slice(0, input.limit);
            if (exact.length || !resolver.fallback) return exact;
            const ids = await resolver.fallback(input.value, { where: scope, user, parts }, input.limit);
            return def.rowsByIds(ids.slice(0, input.limit), user);
        },

        /**
         * One page of the records `where` keeps (written against `alias`) among the live records the user may open,
         * with the list's search box and sort: the Related tab of another record (related.service.ts). Related lists
         * follow the scope records open at (`view`, `openLevel`), not the module's list (View): a role with View None
         * or Own still sees the related records it may open (CRM-493).
         */
        async pageWhere(where: Prisma.Sql, body: unknown, user: AuthUser): Promise<PaginatedResult<Dto>> {
            const input = listBodySchema.parse(body ?? {});
            const parts = await loadParts(user);
            const filtered = andAll(
                [live, access(user, 'view'), where, input.search ? def.searchSql(input.search, parts, user) : null].filter((p): p is Prisma.Sql => Boolean(p)),
            );
            const { total, ids } = await idWindow(filtered, order(parts, input), (input.page - 1) * input.limit, input.limit);
            return { data: await rowsByIds(ids, user), total, page: input.page, limit: input.limit };
        },

        /** How many live records the user may open `where` keeps (the Related tab's badge counts; scope as `pageWhere`). */
        async countWhere(where: Prisma.Sql, user: AuthUser): Promise<number> {
            const rows = await prisma.$queryRaw<{ total: number }[]>(
                Prisma.sql`SELECT COUNT(*) AS [total] FROM ${FROM} WHERE ${andAll([live, access(user, 'view'), where])}`,
            );
            return toNumber(rows[0]?.total);
        },

        /**
         * Mass update (DAT-03): the records the Filter dialog `criteria` keep (live, visible to the user), counted, with
         * the first `take` ids by id. Conditions the list would skip (unknown fields, incomplete) are returned as
         * `problems` instead, with no count, since skipping them would widen the selection.
         */
        async massSelection(criteria: ListCriteria, user: AuthUser, take: number): Promise<{ problems: CriteriaProblem[]; total: number; ids: string[] }> {
            const parts = await loadParts(user);
            const problems = criteriaProblems(criteria, parts.fields, parts.ctx);
            if (problems.length > 0) return { problems, total: 0, ids: [] };
            const { total, ids } = await idWindow(baseWhere(user, parts, criteria), Prisma.sql`${col(A, 'id')} ASC`, 0, take);
            return { problems, total, ids };
        },

        /**
         * Scheduled workflow rules (CRM-630): the first `take` ids, by id, of the live records the user may view that
         * meet a condition tree (a test that can't run holds for no record; `conditionProblems` names those).
         */
        async conditionSelection(conditions: ListConditions, user: AuthUser, take: number): Promise<string[]> {
            const parts = await loadParts(user);
            const { ids } = await idWindow(conditionsWhere(user, parts, { conditions }), Prisma.sql`${col(A, 'id')} ASC`, 0, take);
            return ids;
        },

        /** The ids of every record a report with these conditions reads, in no order: what the numbers of a dashboard are narrowed to. */
        async conditionIds(scope: Pick<ReportScope, 'conditions' | 'narrow' | 'ids'>, user: AuthUser): Promise<string[]> {
            const parts = await loadParts(user);
            const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${col(A, 'id')} AS [id] FROM ${FROM} WHERE ${conditionsWhere(user, parts, scope)}`);
            return rows.map((row) => row.id);
        },

        /**
         * One page of full rows (`fullRowsByIds`) of the records the condition groups keep, sorted: the report
         * builder's table reports (RPT-02). With paths shown, one row per related record, each carrying the ids of
         * its related records (`LINKED_IDS`).
         */
        async fullPage(input: ReportScope & { sortBy?: string; sortOrder: 'asc' | 'desc'; page: number; limit: number }, user: AuthUser): Promise<PaginatedResult<ExportDto>> {
            const parts = await loadParts(user, input);
            const { total, rows } = await rowWindow(parts, conditionsWhere(user, parts, input), reportOrder(parts, input), (input.page - 1) * input.limit, input.limit);
            return { data: await reportRows(rows, user), total, page: input.page, limit: input.limit };
        },

        /**
         * What keeps a report's condition groups from running as written (unknown fields, missing values, operators a
         * field can't test in SQL), with the form's field labels; empty = fine. A report save refuses them (RPT-05).
         */
        async conditionProblems({ conditions, links = [], totals = [] }: ReportScope, user: AuthUser): Promise<ConditionProblem[]> {
            const parts = await loadParts(user, { links, totals });
            const labels = fieldLabels(parts);
            for (const link of links) for (const [key, label] of link.source.labels) labels.set(relatedKey(link.key, key), `${link.label} › ${label}`);
            for (const total of totals) labels.set(childKey(total.id), total.label);
            return conditionTreeProblems(conditions, parts.fields, parts.ctx, labels);
        },

        /**
         * This module as the far side of a link (RPT-06): its table, its live records the user may view, its filter
         * fields, and how its fields group and sort, for a report on a module that links to it.
         */
        async relatedSource(user: AuthUser): Promise<RelatedSource> {
            const parts = await loadParts(user);
            return {
                from: FROM,
                alias: A,
                scope: andAll([live, access(user, 'list', true)]),
                fields: parts.fields,
                labels: fieldLabels(parts),
                groupExpr: (group, offsetMinutes) => reportGroupExpr(parts, group, offsetMinutes),
                sortExpr: (sortBy) => sortExpr(parts, sortBy),
                amountExpr: (key) => amountExpr(parts, key),
                linkId: (link) => linkIdSql(shape, link),
                column: (name) => (shape.columns.has(name) ? col(A, name) : null),
            };
        },

        /**
         * A report's totals of child records (RPT-08) for the records `ids`, by record id (lower-cased) then total id:
         * what a table report's total columns show. A total that can't be worked out (its link or number field is
         * gone) is left out.
         */
        async childTotalValues({ ids, totals }: { ids: readonly string[]; totals: readonly ChildTotal[] }, user: AuthUser): Promise<Map<string, Record<string, number | null>>> {
            const out = new Map<string, Record<string, number | null>>();
            if (ids.length === 0 || totals.length === 0) return out;
            const parts = await loadParts(user, { totals });
            const known = [...(parts.totals ?? [])];
            if (known.length === 0) return out;
            // Columns are aliased by position, so total ids never reach the SQL text.
            const columns = known.map(([, value], i) => Prisma.sql`, ${value} AS ${Prisma.raw(`[c${i}]`)}`);
            const where = andAll([live, access(user), inJsonList(col(A, 'id'), [...new Set(ids)])]);
            const rows = await prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`SELECT ${col(A, 'id')} AS [id]${Prisma.join(columns, '')} FROM ${FROM} WHERE ${where}`);
            for (const row of rows) out.set(String(row.id).toLowerCase(), Object.fromEntries(known.map(([id], i) => [id, toNumberOrNull(row[`c${i}`])])));
            return out;
        },

        /**
         * Summary reports (RPT-02): the rows of the live records the user may view that the condition groups keep (one
         * row per related record of the paths shown), counted and totalled per
         * group (at most two groups; a date field by period), the largest groups first, plus the totals of them all.
         * An unknown group or measure field is a 400.
         */
        async aggregate(input: AggregateInput, user: AuthUser): Promise<AggregateResult> {
            const parts = await loadParts(user, input);
            const where = conditionsWhere(user, parts, input);
            const offset = utcOffsetMinutes(parts.ctx.timeZone);
            const groups = input.groups.map((g) => {
                const expr = reportGroupExpr(parts, g, offset);
                if (!expr) throw HttpError.badRequest(`The report can't group by "${g.fieldKey}".`);
                return expr;
            });
            const measures = input.measures.map((m) => {
                const expr = amountExpr(parts, m.fieldKey);
                if (!expr) throw HttpError.badRequest(`The report can't total "${m.fieldKey}".`);
                return numberOf(expr);
            });
            // Through a derived table: SQL Server won't match a parameterized GROUP BY expression to the SELECT's.
            // Columns are aliased by position, so field keys never reach the SQL text.
            const inner = [
                ...groups.map((g, i) => Prisma.sql`${g} AS ${Prisma.raw(`[g${i}]`)}`),
                ...measures.map((m, i) => Prisma.sql`${m} AS ${Prisma.raw(`[m${i}]`)}`),
                Prisma.sql`1 AS [one]`,
            ];
            const derived = Prisma.sql`(SELECT ${Prisma.join(inner, ', ')} FROM ${FROM}${parts.plan?.joins() ?? Prisma.empty} WHERE ${where}) AS [t]`;
            const totals = input.measures.map((m, i) => Prisma.sql`, ${measureSql(m.fn, Prisma.raw(`[t].[m${i}]`))} AS ${Prisma.raw(`[v${i}]`)}`);
            const totalsSql = totals.length ? Prisma.join(totals, '') : Prisma.empty;
            const totalQuery = prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`SELECT COUNT(*) AS [n]${totalsSql} FROM ${derived}`);
            let rowsQuery: Promise<Record<string, unknown>[]> = Promise.resolve([]);
            if (groups.length > 0) {
                const keys = Prisma.raw(groups.map((_, i) => `[t].[g${i}]`).join(', '));
                rowsQuery = prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
                    SELECT TOP (${input.maxRows + 1}) ${keys}, COUNT(*) AS [n]${totalsSql}
                    FROM ${derived}
                    GROUP BY ${keys}
                    ORDER BY COUNT(*) DESC, ${keys}`);
            }
            const [[totalRow], rawRows] = await Promise.all([totalQuery, rowsQuery]);
            const valuesOf = (row: Record<string, unknown> | undefined) => input.measures.map((_, i) => toNumberOrNull(row?.[`v${i}`]));
            const rows = rawRows.slice(0, input.maxRows).map((row) => ({
                keys: groups.map((_, i) => String(row[`g${i}`] ?? '')),
                count: toNumber(row.n),
                values: valuesOf(row),
            }));
            return { rows, total: { count: toNumber(totalRow?.n), values: valuesOf(totalRow) }, truncated: rawRows.length > input.maxRows };
        },

        /** Ids of every matching record (up to MAX_EXPORT_ROWS), for "Select all matching". */
        async ids(body: unknown, user: AuthUser): Promise<{ ids: string[]; total: number; truncated: boolean }> {
            const input = listBodySchema.parse(body ?? {});
            const parts = await loadParts(user);
            const { total, ids } = await idWindow(rowsWhere(user, parts, input), order(parts, input), 0, MAX_EXPORT_ROWS);
            return { ids, total, truncated: total > ids.length };
        },
    };
    return queries;
}

export type ListQueries = ReturnType<typeof createListQueries>;

/**
 * Mount the list endpoints on a module router (before its CRUD routes, so `/:id` doesn't capture them).
 * View permission (the list) for paging, summary, counts and ids; Export permission for the export. A form's record
 * pickers ask for opening records instead (`view`: any of View / Edit / Delete, `openLevel`), so they still offer the
 * module's records when the role hides its list (CRM-494): `/lookup` and `/lookup/summary` (the lookup popups' pages
 * and filter counts), `/lookup/recent` and `/lookup/picked` (recently viewed records, CRM-496; modules that keep
 * them), `/rows` (the records a form's fields hold) and `/resolve` (only for a module whose definition has a
 * `resolver`).
 */
export function registerListQueryRoutes(
    router: Router,
    module: PermissionModule,
    queries: Pick<ListQueries, 'query' | 'summary' | 'exportRows' | 'ids' | 'count'> &
        Partial<Pick<ListQueries, 'rows' | 'resolve' | 'canResolve' | 'prepareExportFile' | 'formModule' | 'hasRecentViews' | 'lookupRecent' | 'picked'>>,
): void {
    router.post('/query', requirePermission(module, 'list'), async (req: Request, res: Response) => {
        sendPaginated(res, await queries.query(req.body, requireUser(req)));
    });
    router.post('/summary', requirePermission(module, 'list'), async (req: Request, res: Response) => {
        sendSuccess(res, await queries.summary(req.body, requireUser(req)));
    });
    router.post('/lookup', requirePermission(module, 'view'), async (req: Request, res: Response) => {
        sendPaginated(res, await queries.query(req.body, requireUser(req), 'view'));
    });
    router.post('/lookup/summary', requirePermission(module, 'view'), async (req: Request, res: Response) => {
        sendSuccess(res, await queries.summary(req.body, requireUser(req), 'view'));
    });
    const { lookupRecent, picked } = queries;
    if (queries.hasRecentViews && lookupRecent && picked) {
        router.post('/lookup/recent', requirePermission(module, 'view'), async (req: Request, res: Response) => {
            res.setHeader('Cache-Control', 'no-store');
            sendSuccess(res, await lookupRecent(req.body, requireUser(req)));
        });
        router.post('/lookup/picked', requirePermission(module, 'view'), async (req: Request, res: Response) => {
            sendSuccess(res, await picked(req.body, requireUser(req)));
        });
    }
    router.post('/export', requirePermission(module, 'export'), async (req: Request, res: Response) => {
        const user = requireUser(req);
        const result = await queries.exportRows(req.body, user);
        // Every list export is in the Audit Log (EXPORT on ListExport) and checked against the large export alert (SEC-12);
        // best effort, so the answer doesn't wait for the alert's bell and emails.
        const selection = Array.isArray((req.body as { ids?: unknown } | undefined)?.ids) ? 'ids' : 'view';
        void noteListExport({ username: user.username, module, rows: result.data.length, total: result.total, truncated: result.truncated, selection, limitedBy: result.limitedBy });
        sendSuccess(res, result);
    });
    const { prepareExportFile, formModule } = queries;
    if (prepareExportFile && formModule) {
        // The admin's export field sets of this module (Admin › Data › Export fields), for the Export dialog.
        router.get('/export/field-sets', requirePermission(module, 'export'), async (_req: Request, res: Response) => {
            const sets = await exportFieldSetsService.list(formModule);
            sendSuccess(res, sets.map(({ id, name, isDefault }) => ({ id, name, isDefault })));
        });
        // A server-built CSV / Excel file (DAT-05 PR B), audited like the JSON export.
        router.post('/export/file', requirePermission(module, 'export'), async (req: Request, res: Response) => {
            const user = requireUser(req);
            const prepared = await prepareExportFile(req.body, user);
            if (!prepared) {
                sendSuccess(res, null);
                return;
            }
            const sent = await sendListExportFile(res, prepared);
            void noteListExport({
                username: user.username,
                module,
                rows: sent.rows,
                total: prepared.total,
                truncated: prepared.total > sent.rows,
                selection: prepared.selection,
                limitedBy: prepared.limitedBy,
                format: sent.format,
                fieldSet: sent.fieldSet,
            });
        });
    }
    router.post('/ids', requirePermission(module, 'list'), async (req: Request, res: Response) => {
        sendSuccess(res, await queries.ids(req.body, requireUser(req)));
    });
    router.post('/count', requirePermission(module, 'list'), async (req: Request, res: Response) => {
        sendSuccess(res, await queries.count(req.body, requireUser(req)));
    });
    const { rows, resolve } = queries;
    if (rows) {
        router.post('/rows', requirePermission(module, 'view'), async (req: Request, res: Response) => {
            sendSuccess(res, await rows(req.body, requireUser(req)));
        });
    }
    if (resolve && queries.canResolve) {
        router.post('/resolve', requirePermission(module, 'view'), async (req: Request, res: Response) => {
            sendSuccess(res, await resolve(req.body, requireUser(req)));
        });
    }
}
