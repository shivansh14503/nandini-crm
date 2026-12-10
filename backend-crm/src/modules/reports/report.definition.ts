import { z } from 'zod';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import type { ConditionGroup, ConditionRule } from '../conditions/core/conditions.js';
import { CRM_MODULES, type CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import { listCriteriaSchema } from '../shared/listQuery/listQuery.js';
import { addDays, DATE_BUCKETS, MEASURE_FNS } from '../shared/listQuery/reportSql.js';

/**
 * A report's definition (RPT-02, Jira CRM-314), saved as `Report.definitionJson` and sent by the builder to run:
 *
 *   table:   { kind: 'table', columns: [column key…], conditions, sortBy, sortOrder, view, chart, chartBy, chartMeasure }
 *            Column keys are the export column keys (exports/exportColumns.ts): a built-in field's key,
 *            `customFields.<key>` for an admin-created field, `record.number` / `record.createdAt` / ….
 *   summary: { kind: 'summary', groups: [{ fieldKey, bucket? }] (0–2), measures: [{ fn, fieldKey }] (0–6), conditions, view, chart }
 *            Every summary counts records; a measure adds the sum / average / lowest / highest of a number field or a
 *            built-in total (`builtin.grandTotal`). A date field groups by `bucket` (day … year, default month).
 *
 * `view` is how the report opens (RPT-07, Jira CRM-400): its table, its chart, or both; `chart` is the chart's type.
 * A summary's chart plots its groupings; a table report's counts its records per value of `chartBy` (a grouping, as a
 * summary's), or totals `chartMeasure` per value. report.chart.ts works out what is drawn.
 *
 * A column, the sort, a group and a condition may also name a field of a record the module's records link to
 * (RPT-06, Jira CRM-399, report.related.ts): `rel.<link field key>.<the linked module's own key>`, e.g.
 * `rel.organizationName.billingCity`. Totals stay the module's own.
 *
 * `conditions` are the report's condition groups (RPT-05, Jira CRM-398): a condition engine tree (F-02) over the
 * module's filter fields, Match all / any groups nested up to 3 levels; null = every record. A report saved before
 * condition groups holds the Filter dialog's `criteria` instead: it reads as one Match all group with the same tests.
 */

/** Modules a report can read: every module with a form (and a list engine). Documents have no form. */
export const REPORT_MODULES = CRM_MODULES;
export type ReportModule = CrmModuleKey;

export const MAX_REPORT_COLUMNS = 50;
export const MAX_REPORT_GROUPS = 2;
export const MAX_REPORT_MEASURES = 6;
export const REPORT_VIEWS = ['table', 'chart', 'both'] as const;
export type ReportView = (typeof REPORT_VIEWS)[number];
/** Bar lies sideways, Column stands; Stacked column splits each column by a second grouping; Number is one figure. */
export const REPORT_CHARTS = ['bar', 'column', 'stacked', 'line', 'area', 'pie', 'donut', 'funnel', 'number'] as const;
export type ReportChart = (typeof REPORT_CHARTS)[number];

export const reportModuleSchema = z.enum(REPORT_MODULES, {
    error: `Module must be one of: ${REPORT_MODULES.join(', ')}.`,
});

const fieldKey = z.string().trim().min(1).max(200);

const groupSchema = z.object({ fieldKey, bucket: z.enum(DATE_BUCKETS).optional() });
const measureSchema = z.object({ fn: z.enum(MEASURE_FNS), fieldKey });

type FilterCriteria = z.infer<typeof listCriteriaSchema>;

const isDay = (v: string | undefined): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The Filter dialog's criteria as one Match all group (its operators are the engine's, with the same meaning). */
export function criteriaToConditions(criteria: FilterCriteria | null | undefined): ConditionGroup | null {
    const entries = Object.entries(criteria?.conditions ?? {});
    if (entries.length === 0) return null;
    const conditions = entries.map(([field, c]): ConditionRule => {
        // The dialog's Between may have one open end; the engine's needs both, so one end is "after" / "before".
        if (c.op === 'between' && isDay(c.value) && !c.value2) return { field, op: 'after', value: addDays(c.value, -1) };
        if (c.op === 'between' && isDay(c.value2) && !c.value) return { field, op: 'before', value: addDays(c.value2, 1) };
        return { field, ...c };
    });
    return { match: 'all', conditions };
}

/** What every definition filters with: `conditions`, or the `criteria` of a report saved before RPT-05. */
const filterShape = { conditions: conditionGroupSchema.nullish(), criteria: listCriteriaSchema.nullish() };

/** A parsed definition keeps only `conditions` (an empty tree is "no conditions"). */
function withConditions<T extends { conditions?: ConditionGroup | null; criteria?: FilterCriteria | null }>({ criteria, conditions, ...rest }: T) {
    const tree = conditions ?? criteriaToConditions(criteria);
    return { ...rest, conditions: tree && tree.conditions.length > 0 ? tree : null };
}

/**
 * A summary saved before chart views (RPT-07) has no `view`: its `chart: 'none'` was "table only", its Bar stood
 * upright for a date grouping and its Pie was a ring. It opens looking as it did.
 */
function withView<T extends { view?: ReportView; chart: ReportChart | 'none'; groups: { bucket?: unknown }[] }>({
    view,
    chart,
    ...rest
}: T): Omit<T, 'view' | 'chart'> & { view: ReportView; chart: ReportChart } {
    if (view) return { ...rest, view, chart: chart === 'none' ? 'bar' : chart };
    if (chart === 'none') return { ...rest, view: 'table', chart: 'bar' };
    return { ...rest, view: 'both', chart: chart === 'pie' ? 'donut' : chart === 'bar' && rest.groups[0]?.bucket ? 'column' : chart };
}

export const tableDefinitionSchema = z
    .object({
        kind: z.literal('table'),
        columns: z
            .array(fieldKey)
            .min(1, { message: 'Pick at least one column.' })
            .max(MAX_REPORT_COLUMNS, { message: `A report can show at most ${MAX_REPORT_COLUMNS} columns.` })
            .transform((keys) => [...new Set(keys)]),
        ...filterShape,
        /** A column key; empty = newest first. */
        sortBy: fieldKey.nullish(),
        sortOrder: z.enum(['asc', 'desc']).default('desc'),
        view: z.enum(REPORT_VIEWS).default('table'),
        chart: z.enum(REPORT_CHARTS).default('bar'),
        /** What the chart counts the records by; none = no chart (but a Number). */
        chartBy: groupSchema.nullish().transform((v) => v ?? null),
        /** What the chart totals per value; none = the number of records. */
        chartMeasure: measureSchema.nullish().transform((v) => v ?? null),
    })
    .transform(withConditions);

export const summaryDefinitionSchema = z
    .object({
        kind: z.literal('summary'),
        groups: z.array(groupSchema).max(MAX_REPORT_GROUPS, { message: `Group by at most ${MAX_REPORT_GROUPS} fields.` }).default([]),
        measures: z.array(measureSchema).max(MAX_REPORT_MEASURES, { message: `A report can show at most ${MAX_REPORT_MEASURES} totals.` }).default([]),
        ...filterShape,
        view: z.enum(REPORT_VIEWS).optional(),
        chart: z.enum([...REPORT_CHARTS, 'none']).default('bar'),
    })
    .transform(withConditions)
    .transform(withView);

export const reportDefinitionSchema = z.discriminatedUnion('kind', [tableDefinitionSchema, summaryDefinitionSchema]);
export type ReportDefinition = z.infer<typeof reportDefinitionSchema>;
export type TableDefinition = z.infer<typeof tableDefinitionSchema>;
export type SummaryDefinition = z.infer<typeof summaryDefinitionSchema>;

/** A saved definition, or null when the JSON no longer reads as one. */
export function parseDefinition(json: string): ReportDefinition | null {
    try {
        const result = reportDefinitionSchema.safeParse(JSON.parse(json));
        return result.success ? result.data : null;
    } catch {
        return null;
    }
}
