import { z } from 'zod';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import type { ConditionGroup, ConditionRule } from '../conditions/core/conditions.js';
import { CRM_MODULES } from '../form-configs/formConfig.defaults.js';
import type { FormModuleKey } from '../form-configs/virtualForms.js';
import { CHILD_FNS } from '../shared/listQuery/childSql.js';
import { listCriteriaSchema } from '../shared/listQuery/listQuery.js';
import { addDays, DATE_BUCKETS, MEASURE_FNS } from '../shared/listQuery/reportSql.js';

/**
 * A report's definition (RPT-02, Jira CRM-314), saved as `Report.definitionJson` and sent by the builder to run:
 *
 *   table:   { kind: 'table', columns: [column key…], conditions, childTotals, sortBy, sortOrder, view, chart, chartBy, chartMeasure }
 *            Column keys are the export column keys (exports/exportColumns.ts): a built-in field's key,
 *            `customFields.<key>` for an admin-created field, `record.number` / `record.createdAt` / ….
 *   summary: { kind: 'summary', groups: [{ fieldKey, bucket? }] (0–2), measures: [{ fn, fieldKey }] (0–6), conditions, childTotals, view, chart }
 *            Every summary counts records; a measure adds the sum / average / lowest / highest of a number field or a
 *            built-in total (`builtin.grandTotal`). A date field groups by `bucket` (day … year, default month).
 *
 * `view` is how the report opens (RPT-07, Jira CRM-400): its table, its chart, or both; `chart` is the chart's type.
 * A summary's chart plots its groupings; a table report's counts its records per value of `chartBy` (a grouping, as a
 * summary's), or totals `chartMeasure` per value. report.chart.ts works out what is drawn.
 *
 * A column, the sort, a group, a total and a condition may also name a field of a related record (RPT-06, Jira
 * CRM-399; any number of links away, either way, since CRM-406, report.paths.ts): `rel.<path token>.<the far module's
 * own key>`, e.g. `rel.organizationName.billingCity` or `rel.quotations:opportunityId.grandTotal`. The paths the
 * columns, sort, groupings and totals name are listed one row per related record.
 *
 * `conditions` are the report's condition groups (RPT-05, Jira CRM-398): a condition engine tree (F-02) over the
 * module's filter fields, Match all / any groups nested up to 3 levels; null = every record. A report saved before
 * condition groups holds the Filter dialog's `criteria` instead: it reads as one Match all group with the same tests.
 *
 * `childTotals` are the report's totals of child records (RPT-08, Jira CRM-401, report.children.ts): for each record,
 * the number of records of another module that link to it, or the sum / average / lowest / highest of a number field
 * of theirs, optionally only of those its own `conditions` keep:
 *   { id, module (the child module), link (its field that points here), fn: count | sum | avg | min | max, fieldKey?, conditions?, label? }
 * A total is named `child.<id>` as a table column, the sort, a summary's total and in the report's conditions.
 */

/**
 * Modules a report can read: every module with a form (and a list engine), and sub-opportunities, whose fields are a
 * fixed list (CRM-476, form-configs/virtualForms.ts). Documents have no form.
 */
export const REPORT_MODULES = [...CRM_MODULES, 'sub-opportunities'] as const satisfies readonly FormModuleKey[];
export type ReportModule = FormModuleKey;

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

/** "Development Projects" from `development-projects`. */
/** Module titles that the key's words don't spell (`Sub Opportunities`). */
const MODULE_TITLES: Partial<Record<ReportModule, string>> = { 'sub-opportunities': 'Sub-opportunities' };

export const moduleTitle = (module: ReportModule) => MODULE_TITLES[module] ?? module.replace(/(^|-)(\w)/g, (_m, dash: string, c: string) => `${dash ? ' ' : ''}${c.toUpperCase()}`);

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

export const MAX_CHILD_TOTALS = 6;
export const MAX_CHILD_TOTAL_LABEL = 80;

const childTotalSchema = z
    .object({
        /** Its name inside the report (`child.<id>`): short, so it never clashes with a field key. */
        id: z.string().regex(/^[a-z0-9]{1,12}$/, { message: 'A total’s id is 1 to 12 lowercase letters and digits.' }),
        /** The child module, and its field that links to the report's module. */
        module: reportModuleSchema,
        link: fieldKey,
        fn: z.enum(CHILD_FNS),
        /** The child's number field or built-in total (`builtin.grandTotal`); not for a count. */
        fieldKey: fieldKey.nullish().transform((v) => v ?? null),
        /** Which child records count (a tree over the child's own filter fields); none = all the reader may view. */
        conditions: conditionGroupSchema.nullish().transform((tree) => (tree && tree.conditions.length > 0 ? tree : null)),
        /** The reader's own name for it; none = "Number of Opportunities". */
        label: z
            .string()
            .trim()
            .max(MAX_CHILD_TOTAL_LABEL, { message: `A total’s label cannot exceed ${MAX_CHILD_TOTAL_LABEL} characters.` })
            .nullish()
            .transform((v) => v || null),
    })
    .refine((t) => t.fn === 'count' || Boolean(t.fieldKey), { message: 'Pick the field to total.', path: ['fieldKey'] })
    .transform((t) => (t.fn === 'count' ? { ...t, fieldKey: null } : t));
export type ChildTotalDefinition = z.infer<typeof childTotalSchema>;

/**
 * What every definition filters with: `conditions`, or the `criteria` of a report saved before RPT-05; and its totals
 * of child records, which the conditions may test.
 */
const filterShape = {
    conditions: conditionGroupSchema.nullish(),
    criteria: listCriteriaSchema.nullish(),
    childTotals: z
        .array(childTotalSchema)
        .max(MAX_CHILD_TOTALS, { message: `A report can have at most ${MAX_CHILD_TOTALS} totals of related records.` })
        .refine((totals) => new Set(totals.map((t) => t.id)).size === totals.length, { message: 'Two totals share an id.' })
        .default([]),
    /**
     * Paths of related modules whose records the rows list besides those the columns, groupings and totals name
     * (CRM-406): a table report's chart counts the rows its table lists, and a chart's mark opens them. Not saved.
     */
    rowPaths: z.array(fieldKey).max(MAX_REPORT_COLUMNS).optional(),
};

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
