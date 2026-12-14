import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { formFieldsOf } from '../form-configs/virtualForms.js';
import type { ExportCellContext } from '../exports/exportColumns.js';
import { periodLabel, type DateBucket, type MeasureFn } from '../shared/listQuery/reportSql.js';
import type { AggregateResult } from '../shared/listQuery/listEngine.js';
import type { ReportCatalog } from './report.catalog.js';
import type { ReportModule, SummaryDefinition } from './report.definition.js';

/**
 * How a summary report reads (RPT-02, Jira CRM-314): its groups and totals as the builder offers them, each group
 * value's label (dropdown labels, user names, periods), and the row order (dates in time order, dropdowns in option
 * order, anything else largest first). Pure; unit tested in report.run.test.ts.
 */

/** Rows a summary returns at most (largest groups first; the totals still count the rest). */
export const MAX_SUMMARY_ROWS = 1000;

export const EMPTY_GROUP_LABEL = '(Empty)';

export const MEASURE_FN_LABELS: Record<MeasureFn, string> = { sum: 'Sum', avg: 'Average', min: 'Lowest', max: 'Highest' };

const DATE_TYPES = new Set(['date', 'datetime']);
/** Fields that hold usernames (several, comma-separated, on a quotation's Assigned To). */
const USER_FIELD_KEYS = new Set(['assignedTo', 'leadGivenBy', 'createdBy', 'updatedBy']);
const TRUTHY = new Set(['1', 'true', 'yes']);

export interface SummaryGroupColumn {
    fieldKey: string;
    label: string;
    type: string;
    bucket?: DateBucket;
}

export interface SummaryMeasureColumn {
    /** `<fn>:<fieldKey>`, unique within the report. */
    key: string;
    fn: MeasureFn;
    fieldKey: string;
    label: string;
    /** A rupee amount. */
    money: boolean;
}

/** The groups and totals of a definition the module still has (unknown ones are dropped, as missing columns are). */
export function summaryColumns(
    definition: { groups: readonly SummaryDefinition['groups'][number][]; measures: readonly SummaryDefinition['measures'][number][] },
    catalog: Pick<ReportCatalog, 'groupBy' | 'measures'>,
): { groups: SummaryGroupColumn[]; measures: SummaryMeasureColumn[] } {
    const groupOptions = new Map(catalog.groupBy.map((o) => [o.key, o]));
    const measureOptions = new Map(catalog.measures.map((o) => [o.key, o]));
    const groups: SummaryGroupColumn[] = [];
    for (const g of definition.groups) {
        const option = groupOptions.get(g.fieldKey);
        if (!option || groups.some((x) => x.fieldKey === g.fieldKey)) continue;
        groups.push({ fieldKey: option.key, label: option.label, type: option.type, ...(DATE_TYPES.has(option.type) ? { bucket: g.bucket ?? 'month' } : {}) });
    }
    const measures: SummaryMeasureColumn[] = [];
    for (const m of definition.measures) {
        const option = measureOptions.get(m.fieldKey);
        const key = `${m.fn}:${m.fieldKey}`;
        if (!option || measures.some((x) => x.key === key)) continue;
        measures.push({ key, fn: m.fn, fieldKey: option.key, label: `${MEASURE_FN_LABELS[m.fn]} of ${option.label}`, money: option.money });
    }
    return { groups, measures };
}

/**
 * The marks of a chart a run drills into (RPT-07), as the list engine matches them: each a grouping the reader's catalog
 * offers (a date by the period a summary would key it by) and the value its records have. Null when a grouping isn't
 * offered (any more), or is named twice.
 */
export function drillMarks(
    drill: readonly { fieldKey: string; bucket?: DateBucket; value: string }[],
    catalog: Pick<ReportCatalog, 'groupBy' | 'measures'>,
): { group: { fieldKey: string; bucket?: DateBucket }; value: string }[] | null {
    const { groups } = summaryColumns({ groups: drill, measures: [] }, catalog);
    if (groups.length !== drill.length) return null;
    return groups.map((g, i) => ({ group: { fieldKey: g.fieldKey, ...(g.bucket ? { bucket: g.bucket } : {}) }, value: drill[i].value }));
}

/** How a group's stored values read. */
export function groupLabeler(
    group: Pick<SummaryGroupColumn, 'fieldKey' | 'type' | 'bucket'>,
    field: FormFieldDefinitionDto | undefined,
    ctx: Pick<ExportCellContext, 'optionLabels' | 'userNames' | 'countryNames'>,
): (value: string) => string {
    const options = field?.dropdownCategoryKey ? ctx.optionLabels.get(field.dropdownCategoryKey) : undefined;
    const isUser = group.type === 'user' || USER_FIELD_KEYS.has(group.fieldKey);
    const isCountry = Boolean(field?.isSystem && !field.dropdownCategoryKey && /Country$/.test(field.fieldKey));
    return (value) => {
        if (value === '') return EMPTY_GROUP_LABEL;
        if (group.bucket) return periodLabel(value, group.bucket);
        if (group.type === 'checkbox') return TRUTHY.has(value.trim().toLowerCase()) ? 'Yes' : 'No';
        if (isUser) {
            return value
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean)
                .map((v) => ctx.userNames.get(v.toLowerCase()) ?? v)
                .join(', ');
        }
        if (options) return options.get(value) ?? value;
        if (isCountry) return ctx.countryNames.get(value.toUpperCase()) ?? value;
        return value;
    };
}

export interface SummaryRow {
    keys: { value: string; label: string }[];
    count: number;
    values: (number | null)[];
}

/**
 * Labels the rows and puts them in reading order, level by level: dates in time order (empty last), dropdown values in
 * their option order (removed options after them), anything else by its total count, largest first, then by label.
 */
export function orderSummaryRows(
    result: AggregateResult,
    groups: SummaryGroupColumn[],
    fields: (FormFieldDefinitionDto | undefined)[],
    labelers: ((value: string) => string)[],
    configs: Pick<FormConfigsPayload, 'categories'>,
): SummaryRow[] {
    const ranks = groups.map((group, level) => {
        if (group.bucket) return (value: string) => (value === '' ? '￿' : value);
        const field = fields[level];
        const category = field?.dropdownCategoryKey ? configs.categories.find((c) => c.key === field.dropdownCategoryKey) : undefined;
        if (category) {
            const order = new Map([...category.options].sort((a, b) => a.sortOrder - b.sortOrder).map((o, i) => [o.value, i]));
            return (value: string) => String(value === '' ? 999_999 : (order.get(value) ?? 99_999)).padStart(6, '0');
        }
        const counts = new Map<string, number>();
        for (const row of result.rows) counts.set(row.keys[level], (counts.get(row.keys[level]) ?? 0) + row.count);
        return (value: string) => String(999_999_999 - (counts.get(value) ?? 0)).padStart(9, '0');
    });
    const rows: SummaryRow[] = result.rows.map((row) => ({
        keys: row.keys.map((value, level) => ({ value, label: labelers[level](value) })),
        count: row.count,
        values: row.values.map((v) => (v === null ? null : Math.round(v * 10_000) / 10_000)),
    }));
    return rows.sort((a, b) => {
        for (let level = 0; level < groups.length; level += 1) {
            const ra = ranks[level](a.keys[level].value);
            const rb = ranks[level](b.keys[level].value);
            if (ra !== rb) return ra < rb ? -1 : 1;
            const la = a.keys[level].label.toLowerCase();
            const lb = b.keys[level].label.toLowerCase();
            if (la !== lb) return la < lb ? -1 : 1;
        }
        return 0;
    });
}

/**
 * A summary's rows as the file lists them: with two groups, each first-level value's rows followed by its subtotal
 * line (`<value> total`, second group blank).
 */
export function summaryFileRows(summary: { rows: SummaryRow[]; subtotals: SummaryRow[] }): { labels: string[]; count: number; values: (number | null)[]; subtotal?: true }[] {
    const subtotals = new Map(summary.subtotals.map((s) => [s.keys[0].value, s]));
    const out: { labels: string[]; count: number; values: (number | null)[]; subtotal?: true }[] = [];
    summary.rows.forEach((row, i) => {
        out.push({ labels: row.keys.map((k) => k.label), count: row.count, values: row.values });
        const next = summary.rows[i + 1];
        const subtotal = subtotals.get(row.keys[0].value);
        if (subtotal && (!next || next.keys[0].value !== row.keys[0].value)) {
            out.push({ labels: [`${subtotal.keys[0].label} total`, ...row.keys.slice(1).map(() => '')], count: subtotal.count, values: subtotal.values, subtotal: true });
        }
    });
    return out;
}

/** A total as a file cell: rupee amounts with two decimals, other numbers as they are (at most four decimals). */
export function measureCell(value: number | null, money: boolean): string {
    if (value === null || !Number.isFinite(value)) return '';
    return money ? value.toFixed(2) : String(Math.round(value * 10_000) / 10_000);
}

/** Module key → its Form Builder field of `fieldKey` (live or not). */
export const fieldOf = (configs: Pick<FormConfigsPayload, 'fieldsByModule'>, module: ReportModule, fieldKey: string) =>
    formFieldsOf(configs, module).find((f) => f.fieldKey === fieldKey && !f.isDeleted);
