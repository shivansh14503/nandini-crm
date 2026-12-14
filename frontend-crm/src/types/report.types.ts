import type { ConditionGroup } from '@/lib/conditions/conditions';
import type { ModuleKey } from '@/theme/moduleColors';
import { CRM_MODULE_KEYS, moduleNavLabel, type CrmModuleKey, type FormModuleKey } from './formConfig.types';

/**
 * Reports (admin plan RPT-02, Jira CRM-314). Mirrors backend-crm/src/modules/reports: report.definition.ts (the
 * definition), report.catalog.ts (what a module offers) and report.service.ts (results and saved reports).
 */

export type ReportModule = FormModuleKey;
/** Every module a report can be built on, in the order the New report picker lists them. */
export const REPORT_MODULE_KEYS: readonly ReportModule[] = [...CRM_MODULE_KEYS.flatMap((m) => (m === 'opportunities' ? [m, 'sub-opportunities' as const] : [m]))];
export const isReportModule = (module: string): module is ReportModule => (REPORT_MODULE_KEYS as readonly string[]).includes(module);
/** A report module's name as menus show it ("Product Catalog", "Sub-opportunities"). */
export const reportModuleLabel = (module: ReportModule): string => (module === 'sub-opportunities' ? 'Sub-opportunities' : moduleNavLabel(module));
/** The identity colour a report module borrows (a sub-opportunity shows its opportunity's). */
export const reportModuleColorKey = (module: ReportModule): ModuleKey => (module === 'sub-opportunities' ? 'opportunities' : module);
/** The module whose permissions cover a report module's records (a sub-opportunity's are its opportunity's). */
export const reportPermissionModule = (module: ReportModule): CrmModuleKey => (module === 'sub-opportunities' ? 'opportunities' : module);
export type ReportKind = 'table' | 'summary';
export type DateBucket = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'due';
export type MeasureFn = 'sum' | 'avg' | 'min' | 'max';
/** How a report opens (RPT-07, Jira CRM-400): its table, its chart, or the chart above the table. */
export type ReportView = 'table' | 'chart' | 'both';
export type ReportChart = 'bar' | 'column' | 'stacked' | 'line' | 'area' | 'pie' | 'donut' | 'funnel' | 'number';

export const REPORT_VIEWS: { value: ReportView; label: string }[] = [
    { value: 'table', label: 'Table' },
    { value: 'chart', label: 'Chart' },
    { value: 'both', label: 'Both' },
];

export const DATE_BUCKETS: { value: DateBucket; label: string }[] = [
    { value: 'day', label: 'Day' },
    { value: 'week', label: 'Week' },
    { value: 'month', label: 'Month' },
    { value: 'quarter', label: 'Quarter' },
    { value: 'year', label: 'Year' },
    { value: 'due', label: 'Due (overdue, today, next 7 days, later)' },
];

/** How a summary column names a date grouping: `Start (by month)`, `Start (due)`. */
export const bucketSuffix = (bucket: DateBucket): string => (bucket === 'due' ? 'due' : `by ${bucket}`);

export const MEASURE_FNS: { value: MeasureFn; label: string }[] = [
    { value: 'sum', label: 'Sum' },
    { value: 'avg', label: 'Average' },
    { value: 'min', label: 'Lowest' },
    { value: 'max', label: 'Highest' },
];

/** The chart types, in the picker's order (backend REPORT_CHARTS / CHART_LABELS). */
export const REPORT_CHARTS: { value: ReportChart; label: string }[] = [
    { value: 'bar', label: 'Bar' },
    { value: 'column', label: 'Column' },
    { value: 'stacked', label: 'Stacked column' },
    { value: 'line', label: 'Line' },
    { value: 'area', label: 'Area' },
    { value: 'pie', label: 'Pie' },
    { value: 'donut', label: 'Donut' },
    { value: 'funnel', label: 'Funnel' },
    { value: 'number', label: 'Number' },
];

/** Backend limits (report.definition.ts). */
export const MAX_REPORT_COLUMNS = 50;
export const MAX_REPORT_GROUPS = 2;
export const MAX_REPORT_MEASURES = 6;

/**
 * A report's condition groups (RPT-05, Jira CRM-398): a condition engine tree over the module's filter fields, Match
 * all / any groups nested up to `MAX_REPORT_CONDITION_DEPTH`; null = every record. The server reads a report saved
 * with the Filter dialog's criteria as one Match all group.
 */
export type ReportConditions = ConditionGroup | null;
export const MAX_REPORT_CONDITION_DEPTH = 3;

/**
 * A field of a related record (RPT-06, Jira CRM-399; any number of links away, either way, since CRM-406):
 * `rel.<path>.<key>`, where `path` is the token of a path of links from the report's module and `key` the far module's
 * own key. Usable as a column, a grouping, a total, the sort and in conditions; the catalog lists them only for paths
 * through modules the reader's role can view.
 *
 * A path's token is its links joined by `>`: a field followed to the record it points to is its key
 * (`organizationName`), a field followed back to the records that point here is `<module>:<field key>`
 * (`quotations:opportunityId`). Same rules as the server's shared/listQuery/relatedSql.ts.
 */
export const relatedKey = (link: string, key: string): string => `rel.${link}.${key}`;
export const PATH_SEPARATOR = '>';
/** The most links one path follows. */
export const MAX_PATH_LINKS = 4;

/** The path token of a related key; null for any other key. */
export function pathOfKey(key: string | null | undefined): string | null {
    if (!key?.startsWith('rel.')) return null;
    const dot = key.indexOf('.', 4);
    return dot > 4 && dot < key.length - 1 ? key.slice(4, dot) : null;
}

/** A path and every path it hangs from, the shortest first. */
export function pathAndAncestors(path: string): string[] {
    const links = path.split(PATH_SEPARATOR);
    return links.map((_link, i) => links.slice(0, i + 1).join(PATH_SEPARATOR));
}

/** What a total of child records works out: how many there are, or a total of a number field of theirs. */
export type ChildFn = 'count' | MeasureFn;

export const CHILD_FNS: { value: ChildFn; label: string }[] = [{ value: 'count', label: 'Number of records' }, ...MEASURE_FNS.map((f) => ({ value: f.value, label: `${f.label} of` }))];

/**
 * A total of the records that link to each record of the report's module (RPT-08, Jira CRM-401): each organization's
 * number of opportunities, or the sum of their Grand Total, optionally only of those its own `conditions` keep. It is
 * named `child.<id>` as a table column, the sort, a summary's total and in the report's conditions.
 */
export interface ChildTotal {
    /** 1 to 12 lowercase letters and digits, unique in the report. */
    id: string;
    /** The child module and its field that links to the report's module (`ReportCatalog.children`). */
    module: ReportModule;
    link: string;
    fn: ChildFn;
    /** The child's number field or built-in total; null for a count. */
    fieldKey: string | null;
    /** Which child records count, over the child module's own fields; null = all the reader may view. */
    conditions: ReportConditions;
    /** The reader's own name for it; null = "Number of Opportunities". */
    label: string | null;
}

export const childKey = (id: string): string => `child.${id}`;

/** Backend limits (report.definition.ts). */
export const MAX_CHILD_TOTALS = 6;
export const MAX_CHILD_TOTAL_LABEL = 80;

export interface TableDefinition {
    kind: 'table';
    /** Export column keys: a built-in field's key, `customFields.<key>` or `record.<name>`; `rel.<link>.<key>` for a linked record's. */
    columns: string[];
    conditions: ReportConditions;
    childTotals: ChildTotal[];
    /** A column key; empty = newest first. */
    sortBy?: string | null;
    sortOrder: 'asc' | 'desc';
    view: ReportView;
    chart: ReportChart;
    /** What the chart counts the records by (a grouping, as a summary's); null = no chart, but a Number. */
    chartBy: SummaryGroup | null;
    /** What the chart totals per value; null = the number of records. */
    chartMeasure: SummaryMeasure | null;
    /** Paths whose records the rows list besides those the columns name (a chart's mark opening its rows). Not saved. */
    rowPaths?: string[];
}

export interface SummaryGroup {
    fieldKey: string;
    /** Date fields only. */
    bucket?: DateBucket;
}

export interface SummaryMeasure {
    fn: MeasureFn;
    fieldKey: string;
}

export interface SummaryDefinition {
    kind: 'summary';
    groups: SummaryGroup[];
    measures: SummaryMeasure[];
    conditions: ReportConditions;
    childTotals: ChildTotal[];
    view: ReportView;
    chart: ReportChart;
    /** Paths whose records the rows list besides those the groupings and totals name (a table report's chart). Not saved. */
    rowPaths?: string[];
}

/**
 * One mark of a chart to list the records of (RPT-07): a grouping and the value its records have, as a summary's row
 * keys it ('' = the empty group). A table run takes one per grouping of the chart.
 */
export interface ReportDrillMark extends SummaryGroup {
    value: string;
}

export type ReportDefinition = TableDefinition | SummaryDefinition;

export interface ReportFieldOption {
    key: string;
    label: string;
    /** Form tab, or `Record` for record number / created / modified. */
    group: string;
    /** Field type (`text`, `select`, `date`, `datetime`, `amount`, …; `user` for created / modified by). */
    type: string;
    /** A linked record's field: the link's key (`ReportCatalog.related[].key`). */
    link?: string;
}

/** A path of related modules whose fields a report can use. */
export interface ReportRelatedLink {
    /** The path's token. */
    key: string;
    /** The path it hangs from; null when it starts at the report's module. */
    parent: string | null;
    /** "Organization › Contacts". */
    label: string;
    /** The module at its end. */
    module: ReportModule;
    /** Its last link leads to many records: a report that shows them lists one row for each. */
    many: boolean;
}

/** One link out of a module, as the builder's module tree offers it. */
export interface ReportHop {
    /** Its part of a path token. */
    hop: string;
    /** "Organization" (the linking field), or "Quotations" (the module whose records point here). */
    label: string;
    module: ReportModule;
    many: boolean;
}

/** Every module's links to other modules the reader can view. */
export type ReportLinkGraph = Partial<Record<ReportModule, ReportHop[]>>;

export type ReportMeasureOption = ReportFieldOption & { money: boolean };

/** A module whose records link to the report's module, through one field of theirs: what a total of child records can count. */
export interface ReportChildModule {
    module: ReportModule;
    /** The child's linking field's key. */
    link: string;
    /** "Opportunities"; with several links from one module, "Activities (Related To)". */
    label: string;
    /** The child's values a total can add up, keyed as the child's own. */
    measures: ReportMeasureOption[];
}

export interface ReportCatalog {
    related: ReportRelatedLink[];
    children: ReportChildModule[];
    columns: ReportFieldOption[];
    groupBy: ReportFieldOption[];
    measures: ReportMeasureOption[];
}

export interface TableReportResult {
    kind: 'table';
    columns: { key: string; label: string; type: string }[];
    /** Cells are formatted as in an export file. */
    rows: { id: string; cells: string[] }[];
    total: number;
    page: number;
    limit: number;
}

export interface SummaryGroupColumn {
    fieldKey: string;
    label: string;
    type: string;
    bucket?: DateBucket;
}

export interface SummaryMeasureColumn {
    key: string;
    fn: MeasureFn;
    fieldKey: string;
    label: string;
    money: boolean;
}

export interface SummaryRow {
    keys: { value: string; label: string }[];
    count: number;
    values: (number | null)[];
}

export interface SummaryReportResult {
    kind: 'summary';
    groups: SummaryGroupColumn[];
    measures: SummaryMeasureColumn[];
    rows: SummaryRow[];
    /** With two groups: each first-level value's own totals, in the rows' order; else empty. */
    subtotals: SummaryRow[];
    total: { count: number; values: (number | null)[] };
    /** More groups than the server returns (1,000): the smallest were left out; the totals still count them. */
    truncated: boolean;
}

export type ReportResult = TableReportResult | SummaryReportResult;

export interface ReportDto {
    id: string;
    /** A standard report (RPT-03) opened in the builder: read only, "Save a copy" to change it. Never sent by the API. */
    standard?: boolean;
    name: string;
    description: string | null;
    module: ReportModule;
    /** Null when the saved definition no longer reads (the report can only be deleted). */
    definition: ReportDefinition | null;
    sharedRoleIds: number[];
    owner: string;
    ownerName: string;
    isOwner: boolean;
    createdAt: string;
    updatedAt: string;
}

/** A standard report (RPT-03): a ready-made report defined by the CRM. */
export interface StandardReportDto {
    id: string;
    name: string;
    description: string;
    module: ReportModule;
    definition: ReportDefinition;
}

/** The id of the standard "Sign-ins by user" report, built by the page from the sign-in history (Monitoring admins). */
export const SIGN_INS_REPORT_ID = 'sign-ins';

/** A standard report as the builder opens it (owned by no one, so read only). */
export function standardAsReport(report: StandardReportDto): ReportDto {
    return {
        ...report,
        standard: true,
        sharedRoleIds: [],
        owner: '',
        ownerName: 'Nandini CRM',
        isOwner: false,
        createdAt: '',
        updatedAt: '',
    };
}

export interface ReportCreateInput {
    name: string;
    description?: string | null;
    module: ReportModule;
    definition: ReportDefinition;
    sharedRoleIds: number[];
}

export interface ReportUpdateInput {
    name?: string;
    description?: string | null;
    definition?: ReportDefinition;
    sharedRoleIds?: number[];
    updatedAt: string;
}

/** Most summary groups the server returns (backend MAX_SUMMARY_ROWS). */
export const MAX_SUMMARY_ROWS = 1000;
