import type { FilterCriteria } from '@/components/common/TableFilter/types';
import type { CrmModuleKey } from './formConfig.types';

/**
 * Reports (admin plan RPT-02, Jira CRM-314). Mirrors backend-crm/src/modules/reports: report.definition.ts (the
 * definition), report.catalog.ts (what a module offers) and report.service.ts (results and saved reports).
 */

export type ReportModule = CrmModuleKey;
export type ReportKind = 'table' | 'summary';
export type DateBucket = 'day' | 'week' | 'month' | 'quarter' | 'year';
export type MeasureFn = 'sum' | 'avg' | 'min' | 'max';
export type ReportChart = 'none' | 'bar' | 'line' | 'pie';

export const DATE_BUCKETS: { value: DateBucket; label: string }[] = [
    { value: 'day', label: 'Day' },
    { value: 'week', label: 'Week' },
    { value: 'month', label: 'Month' },
    { value: 'quarter', label: 'Quarter' },
    { value: 'year', label: 'Year' },
];

export const MEASURE_FNS: { value: MeasureFn; label: string }[] = [
    { value: 'sum', label: 'Sum' },
    { value: 'avg', label: 'Average' },
    { value: 'min', label: 'Lowest' },
    { value: 'max', label: 'Highest' },
];

export const REPORT_CHARTS: { value: ReportChart; label: string }[] = [
    { value: 'bar', label: 'Bar' },
    { value: 'line', label: 'Line' },
    { value: 'pie', label: 'Pie' },
    { value: 'none', label: 'No chart' },
];

/** Backend limits (report.definition.ts). */
export const MAX_REPORT_COLUMNS = 50;
export const MAX_REPORT_GROUPS = 2;
export const MAX_REPORT_MEASURES = 6;

/** The criteria a report keeps: the Filter dialog's conditions (no Order by; a table report has its own sort). */
export type ReportCriteria = Pick<FilterCriteria, 'conditions'>;

export interface TableDefinition {
    kind: 'table';
    /** Export column keys: a built-in field's key, `customFields.<key>` or `record.<name>`. */
    columns: string[];
    criteria?: ReportCriteria | null;
    /** A column key; empty = newest first. */
    sortBy?: string | null;
    sortOrder: 'asc' | 'desc';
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
    criteria?: ReportCriteria | null;
    chart: ReportChart;
}

export type ReportDefinition = TableDefinition | SummaryDefinition;

export interface ReportFieldOption {
    key: string;
    label: string;
    /** Form tab, or `Record` for record number / created / modified. */
    group: string;
    /** Field type (`text`, `select`, `date`, `datetime`, `amount`, …; `user` for created / modified by). */
    type: string;
}

export interface ReportCatalog {
    columns: ReportFieldOption[];
    groupBy: ReportFieldOption[];
    measures: (ReportFieldOption & { money: boolean })[];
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
